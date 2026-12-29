// Experimental private background vision reading. Inputs are rendered page
// images; outputs are unverified review drafts, never the trusted index.
import { RequestError } from "./library-http.mjs";
import { isLectureId } from "./study-plans.mjs";
import { verifyStudent } from "./student-tools-worker.mjs";
import { auditVisionDraft, readBackgroundText, runLectureVision, validatedClassification } from "./lecture-vision.mjs";
import { hasLectureTable, scheduleLectureAlarm } from "./student-lecture-alarm.mjs";

const prefix = "/api/student/ocr/";
const OCR_TABLES = ["student_ocr_pages", "student_ocr_visuals"];
const MAX_IMAGE = 1200000, MAX_ACTIVE = 64, MAX_STORED = 1200, MAX_ATTEMPTS = 3;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const reply = (data,status=200) => Response.json(data,{status,headers});
const failure = error => reply({success:false,...(error.code?{code:error.code}:{}),error:error instanceof RequestError ? error.message :
  "تعذّر الوصول إلى القراءة الخلفية مؤقتًا."},error instanceof RequestError ? error.status : 503);
function info(request) {
  const path = new URL(request.url).pathname;
  let id;
  try {id=decodeURIComponent(path.slice(prefix.length));} catch {}
  if (!path.startsWith(prefix) || !isLectureId(id)) throw new RequestError(404,"المحاضرة غير متاحة.");
  if (!["GET","POST"].includes(request.method)) throw new RequestError(405,"طريقة الطلب غير مدعومة.");
  return id;
}
export async function routeStudentOcr(request, env, remote=fetch) {
  try {
    info(request);
    const uid=await verifyStudent(request,env,remote);
    const forwarded=new Headers();
    for (const key of ["Content-Type","Content-Length"]) if (request.headers.has(key)) forwarded.set(key,request.headers.get(key));
    return await env.MEDSTEP_LIBRARY.getByName("student-pdfs:"+uid).fetch(new Request(request,{headers:forwarded}));
  } catch(error) {return failure(error);}
}
function digest(sql,id) {
  return hasLectureTable(sql,"student_pdfs") && sql.exec("SELECT digest FROM student_pdfs WHERE id = ?",id).toArray()[0]?.digest;
}
function ensure(storage, table) {
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS ${table} (
    id TEXT NOT NULL, page INTEGER NOT NULL, digest TEXT NOT NULL, job TEXT NOT NULL,
    state TEXT NOT NULL, image TEXT NOT NULL, result TEXT NOT NULL, attempts INTEGER NOT NULL,
    next_at INTEGER NOT NULL, message TEXT NOT NULL, PRIMARY KEY(id,page)
  ) STRICT`);
}
export function deleteStudentOcr(storage,id) {
  for (const table of OCR_TABLES) if (hasLectureTable(storage.sql,table)) storage.sql.exec("DELETE FROM " + table + " WHERE id = ?",id);
}
function auditedText(raw,visual,page) {
  const result=JSON.parse(raw);
  if(result.page!==page||result.status!=="complete")return result;
  let classified;
  if(visual)try{classified=validatedClassification(JSON.parse(visual),page);}catch{}
  return auditVisionDraft(result,classified);
}
function visualResults(sql,id,version,table,page) {
  if(table!==OCR_TABLES[0]||!hasLectureTable(sql,OCR_TABLES[1]))return new Map();
  const rows=sql.exec("SELECT page,result FROM student_ocr_visuals WHERE id=? AND digest=? AND state='done'"+
    (page?" AND page=?":""),id,version,...(page?[page]:[])).toArray();
  return new Map(rows.map(r=>[r.page,r.result]));
}
function snapshot(sql,id,version,table) {
  const rows=sql.exec("SELECT page,state,result,message,next_at,CASE WHEN state='error' AND substr(image,3,5)='first' THEN 1 ELSE 0 END AS resume FROM " + table + " WHERE id = ? AND digest = ? ORDER BY page",id,version).toArray();
  const visuals=visualResults(sql,id,version,table);
  return {success:true,pdfDigest:version,pages:rows.map(row=>({page:row.page,state:row.state,
    ...(row.resume?{resumeBottom:true}:{}),result:row.result ? (table===OCR_TABLES[0]?auditedText(row.result,visuals.get(row.page),row.page):JSON.parse(row.result)) : null,message:row.message,
    retryAt:row.state==="queued" ? row.next_at : null}))};
}
export async function studentOcrOperation(request,storage,readBody,now=Date.now) {
  try {
    const id=info(request),sql=storage.sql,version=digest(sql,id);
    if (!version) throw new RequestError(404,"احفظ ملف المحاضرة في حسابك أولًا.");
    const kind=new URL(request.url).searchParams.get("kind");
    if(kind!==null && kind!=="visual") throw new RequestError(400,"نوع القراءة غير صالح.");
    const visual=kind==="visual",table=OCR_TABLES[visual?1:0];
    ensure(storage,table);
    const tables=OCR_TABLES.filter(name=>hasLectureTable(sql,name));
    if (request.method==="GET") {
      const result=snapshot(sql,id,version,table);
      if (result.pages.some(p=>p.state==="queued")) await scheduleLectureAlarm(storage,now());
      return reply(result);
    }
    let data;
    try { data=JSON.parse(new TextDecoder().decode(await readBody(request,"application/json",MAX_IMAGE+12000))); }
    catch(error) {if(error instanceof RequestError) throw error;throw new RequestError(400,"بيانات الصفحة غير صالحة.");}
    if(Array.isArray(data?.discardQueuedPages)){
      const pages=[...new Set(data.discardQueuedPages)];
      if(visual||data.pdfDigest!==version||pages.length>5000||pages.some(page=>!Number.isInteger(page)||page<1||page>5000))
        throw new RequestError(422,"بيانات مطابقة الفهرس غير صالحة.");
      storage.transactionSync(()=>{
        if(digest(sql,id)!==version)throw new RequestError(404,"تغير الملف أو حُذف.");
        for(const page of pages)sql.exec("DELETE FROM "+table+" WHERE id=? AND page=? AND digest=? AND state='queued' AND attempts=0 AND result=''",id,page,version);
      });
      await scheduleLectureAlarm(storage,now());
      return reply(snapshot(sql,id,version,table));
    }
    const {page,image,pdfDigest,retry,retryPartial,context,autoClassify,halves}=data||{};
    if(halves!==undefined&&(visual||retry!==true||image!==undefined||!Array.isArray(halves)||halves.length!==2||
      halves.some(v=>typeof v!=="string"||v.length>MAX_IMAGE/2||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(v))))
      throw new RequestError(422,"جزآ الصفحة غير صالحين.");
    if ((visual||autoClassify===true) && retry!==true && (typeof context!=="string" || context.length>1200)) throw new RequestError(422,"سياق الصورة غير صالح.");
    if ((retry===true&&retryPartial===true)||!Number.isInteger(page)||page<1||page>5000||pdfDigest!==version||
       (retry!==true&&(typeof image!=="string"||image.length>MAX_IMAGE||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(image))))
      throw new RequestError(422,"صورة الصفحة أو نسخة الملف غير صالحة.");
    storage.transactionSync(()=>{
      if (digest(sql,id)!==version) throw new RequestError(404,"تغير الملف أو حُذف.");
      const existing=sql.exec("SELECT state,digest,result FROM " + table + " WHERE id = ? AND page = ?",id,page).toArray()[0];
      const partialRetry=retryPartial===true&&!visual&&existing?.digest===version&&existing.state==="done"&&
        existing.result&&auditedText(existing.result,visualResults(sql,id,version,table,page).get(page),page).status==="partial";
      if(existing?.digest===version && !partialRetry && (existing.state!=="error"||retry!==true)) return;
      if(retry===true&&existing?.state!=="error") throw new RequestError(409,"لا توجد صفحة متوقفة لإعادة قراءتها.");
      const active=tables.reduce((n,name)=>n+sql.exec("SELECT COUNT(*) AS count FROM "+name+" WHERE state = 'queued'").toArray()[0].count,0);
      if(active>=MAX_ACTIVE) {const error=new RequestError(409,"طابور القراءة الخلفية ممتلئ مؤقتًا؛ ستُرسل بقية الصفحات عند توفر مساحة.");error.code="queue_full";throw error;}
      const quotaDue=Math.max(0,...tables.map(name=>Number(sql.exec("SELECT MAX(next_at) AS due FROM "+name+" WHERE state='queued' AND message=?", "بانتظار تجدد الحصة المجانية.").toArray()[0]?.due)||0));
      const startAt=Math.max(now(),Number(quotaDue)||0);
      if(partialRetry) {
        sql.exec("UPDATE " + table + " SET state='queued',image=?,attempts=0,next_at=?,message='',job=? WHERE id=? AND page=?",
          autoClassify===true?JSON.stringify({image,context}):image,startAt,crypto.randomUUID(),id,page);
      } else if(halves) {
        sql.exec("UPDATE "+table+" SET state='queued',image=?,attempts=0,next_at=?,message='',job=? WHERE id=? AND page=?",
          JSON.stringify({image:halves[0],bottom:halves[1]}),startAt,crypto.randomUUID(),id,page);
      } else if(retry===true) {
        sql.exec("UPDATE " + table + " SET state='queued',attempts=0,next_at=?,message='',job=? WHERE id=? AND page=?",startAt,crypto.randomUUID(),id,page);
      } else {
        const count=sql.exec("SELECT COUNT(*) AS count FROM "+table).toArray()[0].count;
        if(count>=MAX_STORED) throw new RequestError(422,"وصلت إلى حد مسودات القراءة التجريبية في الحساب.");
        sql.exec("INSERT INTO " + table + " VALUES (?,?,?,?, 'queued', ?, '', 0, ?, '')",id,page,version,crypto.randomUUID(),visual||autoClassify===true?JSON.stringify({image,context}):image,startAt);
      }
    });
    await scheduleLectureAlarm(storage,now());
    return reply(snapshot(sql,id,version,table),202);
  } catch(error) {return failure(error);}
}
export async function runStudentOcrAlarm(storage,env,{now=Date.now,read,table=OCR_TABLES[0]}={}) {
  const sql=storage.sql;
  if(!OCR_TABLES.includes(table)||!hasLectureTable(sql,table)) return;
  const visual=table===OCR_TABLES[1];
  const row=sql.exec("SELECT * FROM " + table + " WHERE state='queued' AND next_at<=? ORDER BY next_at,id,page LIMIT 1",now()).toArray()[0];
  if(!row) {await scheduleLectureAlarm(storage,now());return;}
  if(digest(sql,row.id)!==row.digest) {deleteStudentOcr(storage,row.id);await scheduleLectureAlarm(storage,now());return;}
  if(row.attempts>=MAX_ATTEMPTS) {
    sql.exec("UPDATE " + table + " SET state='error',message=? WHERE id=? AND page=? AND job=?","توقفت القراءة بعد عدة محاولات.",row.id,row.page,row.job);
    await scheduleLectureAlarm(storage,now());return;
  }
  sql.exec("UPDATE " + table + " SET attempts=attempts+1,next_at=? WHERE id=? AND page=? AND job=?",now()+120000,row.id,row.page,row.job);
  await scheduleLectureAlarm(storage,now());
  let result,classified,quota=false,material;
  try {
    material=row.image.startsWith("{")?JSON.parse(row.image):{image:row.image};
    const alreadyClassified=!visual&&hasLectureTable(sql,OCR_TABLES[1])&&sql.exec("SELECT state FROM "+OCR_TABLES[1]+" WHERE id=? AND page=? AND digest=?",row.id,row.page,row.digest).toArray()[0]?.state==="done";
    // Retry failed combined inference in the smaller text-only mode first.
    const combined=!visual&&row.attempts===0&&!alreadyClassified&&typeof material.context==="string";
    const input=visual?{page:row.page,purpose:"classify",...material}:{page:row.page,image:material.image,...(combined?{autoClassify:true,context:material.context}:{})};
    if(!visual&&(material.bottom||material.first))input.region={index:material.first?2:1,total:2};
    const body=JSON.stringify(input);
    const response=read?await read(body,env):visual?await runLectureVision(body,env):
      await readBackgroundText(body,env,row.attempts===MAX_ATTEMPTS-1);
    quota=response.status===429;
    const value=await response.json();
    if(visual && response.ok&&value.success&&value.page===row.page&&value.purpose==="classify"&&
      ["educational","irrelevant","uncertain"].includes(value.classification)&&Array.isArray(value.regions)&&Array.isArray(value.limitations)) {
      result={page:row.page,classification:value.classification,regions:value.regions,limitations:value.limitations,extractionUncertain:true};
    }
    if(!visual&&(!input.region||value.region?.index===input.region.index&&value.region.total===2)&&response.ok&&value.success&&value.page===row.page&&["complete","partial","image_only"].includes(value.status)&&
       typeof value.text==="string"&&Array.isArray(value.warnings)) {
      result={page:row.page,status:value.status,text:value.text,warnings:value.warnings,extractionUncertain:true,
        ...(!combined||material.context===""?{independentPixels:true}:{})};
      if(result.independentPixels&&result.status==="partial"&&typeof value.cropConfirmation==="string")
        result.cropConfirmation=value.cropConfirmation;
      if(combined)try{classified={...validatedClassification(value.visual,row.page),extractionUncertain:true};}catch{}
    }
  } catch {}
  storage.transactionSync(()=>{
    const latest=sql.exec("SELECT job,attempts FROM " + table + " WHERE id=? AND page=?",row.id,row.page).toArray()[0];
    if(latest?.job!==row.job||latest.attempts!==row.attempts+1||digest(sql,row.id)!==row.digest)return;
    if(result&&material.bottom){
      // Persist the first transcript, remove its image and never resend it.
      sql.exec("UPDATE "+table+" SET image=?,next_at=?,message=?,job=? WHERE id=? AND page=? AND job=?",
        JSON.stringify({first:result,image:material.bottom}),now(),"اكتملت قراءة الجزء الأول.",crypto.randomUUID(),row.id,row.page,row.job);
      return;
    }
    if(result&&material.first){
      const a=material.first,b=result;
      const text=[a.text,b.text].filter(Boolean).join("\n\n");
      const warnings=[...new Set([...a.warnings,...b.warnings])];
      if(!text||a.status!=="complete"||b.status!=="complete")warnings.push("راجع حدود جزأَي الصفحة في الأصل.");
      result=auditVisionDraft({page:row.page,status:!text?"image_only":warnings.length?"partial":"complete",
        text,warnings,extractionUncertain:true,independentPixels:true});
    }
    if(result) {
      sql.exec("UPDATE " + table + " SET state='done',image='',result=?,message='',next_at=0 WHERE id=? AND page=? AND job=?",JSON.stringify(result),row.id,row.page,row.job);
      // Store both results for the same original PDF version atomically. No
      // second inference or upload is needed if classification validated.
      // Preserve an independent existing result or an already running job.
      if(!visual&&typeof material?.context==="string"&&(classified||result.status==="image_only")) {
        const target=OCR_TABLES[1];ensure(storage,target);
        const existing=sql.exec("SELECT page,state,attempts,digest FROM "+target+" WHERE id=? AND page=?",row.id,row.page).toArray()[0];
        const count=sql.exec("SELECT COUNT(*) AS count FROM "+target).toArray()[0].count;
        if(classified) {
          if(!existing&&count<MAX_STORED)
            sql.exec("INSERT INTO "+target+" VALUES (?,?,?,?, 'done', '', ?, 0, 0, '')",row.id,row.page,row.digest,crypto.randomUUID(),JSON.stringify(classified));
          else if(existing?.digest===row.digest&&existing.state==="queued"&&existing.attempts===0)
            sql.exec("UPDATE "+target+" SET state='done',image='',result=?,message='',next_at=0 WHERE id=? AND page=? AND digest=? AND state='queued' AND attempts=0",JSON.stringify(classified),row.id,row.page,row.digest);
        }else if(!existing&&count<MAX_STORED) {
          // Compatible with previous model responses: preserve image-only
          // recovery if the optional result was absent or invalid.
          sql.exec("INSERT INTO "+target+" VALUES (?,?,?,?, 'queued', ?, '', 0, ?, '')",row.id,row.page,row.digest,crypto.randomUUID(),JSON.stringify(material),now()+1000);
        }
      }
    } else {
      const stopped=!quota&&latest.attempts>=MAX_ATTEMPTS;
      const date=new Date(now());date.setUTCHours(24,1,0,0);
      const next=quota?date.getTime():now()+30000*latest.attempts;
      const message=stopped?"تعذّرت القراءة؛ يمكنك إعادة المحاولة.":quota?"بانتظار تجدد الحصة المجانية.":"تعذرت قراءة الصفحة؛ ستتم إعادة المحاولة.";
      sql.exec("UPDATE " + table + " SET state=?,next_at=?,message=? WHERE id=? AND page=? AND job=?",stopped?"error":"queued",next,message,row.id,row.page,row.job);
      // A quota denial is a wait, not a failed recognition attempt. Preserve
      // the retry allowance while respecting the provider reset window.
      if(quota)sql.exec("UPDATE " + table + " SET attempts=? WHERE id=? AND page=? AND job=?",row.attempts,row.id,row.page,row.job);
      // A known exhausted daily quota applies to all pending OCR pages.
      if(quota) for(const name of OCR_TABLES) if(hasLectureTable(sql,name)) sql.exec("UPDATE "+name+" SET next_at=?,message=? WHERE state='queued' AND next_at<?",next,"بانتظار تجدد الحصة المجانية.",next);
    }
  });
  await scheduleLectureAlarm(storage,now());
}
