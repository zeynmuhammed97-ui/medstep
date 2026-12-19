// Experimental private background vision reading. Inputs are rendered page
// images; outputs are unverified review drafts, never the trusted index.
import { RequestError } from "./library-http.mjs";
import { isLectureId } from "./study-plans.mjs";
import { verifyStudent } from "./student-tools-worker.mjs";
import { runLectureVision } from "./lecture-vision.mjs";
import { hasLectureTable, scheduleLectureAlarm } from "./student-lecture-alarm.mjs";

const prefix = "/api/student/ocr/";
const MAX_IMAGE = 1200000, MAX_ACTIVE = 8, MAX_STORED = 80, MAX_ATTEMPTS = 3;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const reply = (data,status=200) => Response.json(data,{status,headers});
const failure = error => reply({success:false,error:error instanceof RequestError ? error.message :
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
function ensure(storage) {
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS student_ocr_pages (
    id TEXT NOT NULL, page INTEGER NOT NULL, digest TEXT NOT NULL, job TEXT NOT NULL,
    state TEXT NOT NULL, image TEXT NOT NULL, result TEXT NOT NULL, attempts INTEGER NOT NULL,
    next_at INTEGER NOT NULL, message TEXT NOT NULL, PRIMARY KEY(id,page)
  ) STRICT`);
}
export function deleteStudentOcr(storage,id) {
  if (hasLectureTable(storage.sql,"student_ocr_pages")) storage.sql.exec("DELETE FROM student_ocr_pages WHERE id = ?",id);
}
function snapshot(sql,id,version) {
  const rows=sql.exec("SELECT page,state,result,message,next_at FROM student_ocr_pages WHERE id = ? AND digest = ? ORDER BY page",id,version).toArray();
  return {success:true,pages:rows.map(row=>({page:row.page,state:row.state,
    result:row.result ? JSON.parse(row.result) : null,message:row.message,
    retryAt:row.state==="queued" ? row.next_at : null}))};
}
export async function studentOcrOperation(request,storage,readBody,now=Date.now) {
  try {
    const id=info(request),sql=storage.sql,version=digest(sql,id);
    if (!version) throw new RequestError(404,"احفظ ملف المحاضرة في حسابك أولًا.");
    ensure(storage);
    if (request.method==="GET") {
      const result=snapshot(sql,id,version);
      if (result.pages.some(p=>p.state==="queued")) await scheduleLectureAlarm(storage,now());
      return reply(result);
    }
    let data;
    try { data=JSON.parse(new TextDecoder().decode(await readBody(request,"application/json",MAX_IMAGE+2000))); }
    catch(error) {if(error instanceof RequestError) throw error;throw new RequestError(400,"بيانات الصفحة غير صالحة.");}
    const {page,image,pdfDigest,retry}=data||{};
    if (!Number.isInteger(page)||page<1||page>5000||pdfDigest!==version||
       (retry!==true&&(typeof image!=="string"||image.length>MAX_IMAGE||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(image))))
      throw new RequestError(422,"صورة الصفحة أو نسخة الملف غير صالحة.");
    storage.transactionSync(()=>{
      if (digest(sql,id)!==version) throw new RequestError(404,"تغير الملف أو حُذف.");
      const existing=sql.exec("SELECT state,digest FROM student_ocr_pages WHERE id = ? AND page = ?",id,page).toArray()[0];
      if(existing?.digest===version && (existing.state!=="error"||retry!==true)) return;
      if(retry===true&&existing?.state!=="error") throw new RequestError(409,"لا توجد صفحة متوقفة لإعادة قراءتها.");
      const active=sql.exec("SELECT COUNT(*) AS count FROM student_ocr_pages WHERE state = 'queued'").toArray()[0].count;
      if(active>=MAX_ACTIVE) throw new RequestError(422,"حد القراءة الخلفية هو 8 صفحات قيد الانتظار؛ انتظر اكتمالها.");
      const quotaDue=sql.exec("SELECT MAX(next_at) AS due FROM student_ocr_pages WHERE state='queued' AND message=?", "بانتظار تجدد الحصة المجانية.").toArray()[0]?.due;
      const startAt=Math.max(now(),Number(quotaDue)||0);
      if(retry===true) {
        sql.exec("UPDATE student_ocr_pages SET state='queued',attempts=0,next_at=?,message='',job=? WHERE id=? AND page=?",startAt,crypto.randomUUID(),id,page);
      } else {
        const count=sql.exec("SELECT COUNT(*) AS count FROM student_ocr_pages").toArray()[0].count;
        if(count>=MAX_STORED) throw new RequestError(422,"وصلت إلى حد مسودات القراءة التجريبية في الحساب.");
        sql.exec("INSERT INTO student_ocr_pages VALUES (?,?,?,?, 'queued', ?, '', 0, ?, '')",id,page,version,crypto.randomUUID(),image,startAt);
      }
    });
    await scheduleLectureAlarm(storage,now());
    return reply(snapshot(sql,id,version),202);
  } catch(error) {return failure(error);}
}
export async function runStudentOcrAlarm(storage,env,{now=Date.now,read=runLectureVision}={}) {
  const sql=storage.sql;
  if(!hasLectureTable(sql,"student_ocr_pages")) return;
  const row=sql.exec("SELECT * FROM student_ocr_pages WHERE state='queued' AND next_at<=? ORDER BY next_at,id,page LIMIT 1",now()).toArray()[0];
  if(!row) {await scheduleLectureAlarm(storage,now());return;}
  if(digest(sql,row.id)!==row.digest) {deleteStudentOcr(storage,row.id);await scheduleLectureAlarm(storage,now());return;}
  if(row.attempts>=MAX_ATTEMPTS) {
    sql.exec("UPDATE student_ocr_pages SET state='error',message=? WHERE id=? AND page=? AND job=?","توقفت القراءة بعد عدة محاولات.",row.id,row.page,row.job);
    await scheduleLectureAlarm(storage,now());return;
  }
  sql.exec("UPDATE student_ocr_pages SET attempts=attempts+1,next_at=? WHERE id=? AND page=? AND job=?",now()+120000,row.id,row.page,row.job);
  await scheduleLectureAlarm(storage,now());
  let result,quota=false;
  try {
    const response=await read(JSON.stringify({page:row.page,image:row.image}),env);
    quota=response.status===429;
    const value=await response.json();
    if(response.ok&&value.success&&value.page===row.page&&["complete","partial","image_only"].includes(value.status)&&
       typeof value.text==="string"&&Array.isArray(value.warnings)) {
      result={page:row.page,status:value.status,text:value.text,warnings:value.warnings,extractionUncertain:true};
    }
  } catch {}
  storage.transactionSync(()=>{
    const latest=sql.exec("SELECT job,attempts FROM student_ocr_pages WHERE id=? AND page=?",row.id,row.page).toArray()[0];
    if(latest?.job!==row.job||latest.attempts!==row.attempts+1||digest(sql,row.id)!==row.digest)return;
    if(result) {
      sql.exec("UPDATE student_ocr_pages SET state='done',image='',result=?,message='',next_at=0 WHERE id=? AND page=? AND job=?",JSON.stringify(result),row.id,row.page,row.job);
    } else {
      const stopped=latest.attempts>=MAX_ATTEMPTS;
      const date=new Date(now());date.setUTCHours(24,1,0,0);
      const next=quota?date.getTime():now()+30000*latest.attempts;
      const message=stopped?"تعذّرت القراءة؛ يمكنك إعادة المحاولة.":quota?"بانتظار تجدد الحصة المجانية.":"تعذرت قراءة الصفحة؛ ستتم إعادة المحاولة.";
      sql.exec("UPDATE student_ocr_pages SET state=?,next_at=?,message=? WHERE id=? AND page=? AND job=?",stopped?"error":"queued",next,message,row.id,row.page,row.job);
      // A known exhausted daily quota applies to all pending OCR pages.
      if(quota) sql.exec("UPDATE student_ocr_pages SET next_at=?,message=? WHERE state='queued' AND next_at<?",next,"بانتظار تجدد الحصة المجانية.",next);
    }
  });
  await scheduleLectureAlarm(storage,now());
}
