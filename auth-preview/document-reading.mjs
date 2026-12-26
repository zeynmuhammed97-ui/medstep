import {hasLectureTable,scheduleLectureAlarm} from "./student-lecture-alarm.mjs";
import {runLecturePreparation} from "./study-model-pool.mjs";

const table="student_document_jobs";
export function queueDocument(sql,id,digest,retry=false) {
  sql.exec(`CREATE TABLE IF NOT EXISTS student_document_jobs (
    id TEXT PRIMARY KEY,digest TEXT NOT NULL,job TEXT NOT NULL,state TEXT NOT NULL,
    next_at INTEGER NOT NULL,attempts INTEGER NOT NULL,parts TEXT NOT NULL,drafts TEXT NOT NULL
  ) STRICT`);
  sql.exec("INSERT OR IGNORE INTO student_document_jobs VALUES (?,?,?,'queued',?,0,'[]','[]')",id,digest,"v2-"+crypto.randomUUID(),Date.now());
  if(retry){
    const old=sql.exec("SELECT drafts FROM student_document_jobs WHERE id=? AND digest=? AND state='error'",id,digest).toArray()[0];
    if(old)sql.exec("UPDATE student_document_jobs SET drafts=? WHERE id=?",JSON.stringify(JSON.parse(old.drafts).map(x=>typeof x==="string"?x:null)),id);
  }
  if(retry) sql.exec("UPDATE student_document_jobs SET state='queued',attempts=0,next_at=?,job=? WHERE id=? AND digest=? AND state='error'",Date.now(),"v2-"+crypto.randomUUID(),id,digest);
}
export function forgetDocument(sql,id) {
  if(hasLectureTable(sql,table))sql.exec("DELETE FROM student_document_jobs WHERE id=?",id);
}
export function documentStatus(sql,id,digest,details) {
  const r=hasLectureTable(sql,table)&&sql.exec("SELECT * FROM student_document_jobs WHERE id=? AND digest=?",id,digest).toArray()[0];
  if(!r)return {state:"absent"};
  const drafts=JSON.parse(r.drafts);
  return {state:r.state,total:JSON.parse(r.parts).length,completed:drafts.filter(x=>typeof x==="string").length,
    legacyError:r.state==="error"&&!r.job.startsWith("v2-"),retryAt:r.next_at,attempts:r.attempts,
    waiting:drafts.some(x=>x?.quota&&x.tries<3)?"quota":drafts.some(x=>x?.tries)?"retry":"",
    ...(details?{drafts:drafts.map(x=>typeof x==="string"?x:null)}:{})};
}
export async function readDocument(storage,env,generate=runLecturePreparation) {
  const sql=storage.sql;
  const r=sql.exec("SELECT * FROM student_document_jobs WHERE state='queued' AND next_at<=? ORDER BY next_at,id LIMIT 1",Date.now()).toArray()[0];
  if(!r)return scheduleLectureAlarm(storage);
  const pdf=sql.exec("SELECT bytes FROM student_pdfs WHERE id=? AND digest=?",r.id,r.digest).toArray()[0];
  if(!pdf){forgetDocument(sql,r.id);return scheduleLectureAlarm(storage);}
  const write=(state,next,tries,parts=r.parts,drafts=r.drafts)=>sql.exec("UPDATE student_document_jobs SET state=?,next_at=?,attempts=?,parts=?,drafts=? WHERE id=? AND job=? AND attempts=?",state,next,tries,parts,drafts,r.id,r.job,r.attempts);
  if(r.attempts>=3){write("error",0,3);return scheduleLectureAlarm(storage);}
  write("queued",Date.now()+120000,r.attempts+1); r.attempts++;
  await scheduleLectureAlarm(storage);
  let quota=false, retryMs=0;
  try{
    let parts=JSON.parse(r.parts), drafts=JSON.parse(r.drafts);
    if(!parts.length){
      const blob=new Blob(sql.exec("SELECT data FROM student_pdf_parts WHERE id=? ORDER BY part",r.id).toArray().map(x=>x.data),{type:"application/pdf"});
      if(blob.size!==pdf.bytes)throw Error("Missing PDF parts");
      const output=await env.AI.toMarkdown({name:"lecture.pdf",blob});
      const converted=Array.isArray(output)?output[0]:output;
      if(converted?.format==="error")throw Error("Conversion failed");
      const data=converted?.data;
      if(typeof data!=="string"||data.length>200000||!/[\p{L}]{3}/u.test(data)||data.replace(/[^\p{L}]/gu,"").length<40){
        write("review",0,0);return;
      }
      let text=data.trim();
      while(text.length){
        let end=Math.min(2600,text.length);
        if(end<text.length){const boundary=Math.max(text.lastIndexOf("\n",end),text.lastIndexOf(" ",end));if(boundary>1800)end=boundary;}
        parts.push(text.slice(0,end));text=text.slice(end).trimStart();
      }
    }else{
      // Preserve the original slot for each part. Fresh parts go first,
      // then isolated retries. A rejected sibling must never lose good work.
      const batch=parts.map((text,i)=>({text,id:i+1,uncertain:true}))
        .filter(u=>typeof drafts[u.id-1]!=="string"&&(drafts[u.id-1]?.tries||0)<3)
        .sort((a,b)=>(drafts[a.id-1]?.tries||0)-(drafts[b.id-1]?.tries||0)).slice(0,2);
      await Promise.all(batch.map(async unit=>{
        const i=unit.id-1,tries=drafts[i]?.tries||0;
        try{
          const res=await generate({lecturePreparation:1,units:[unit]},env);
          if(res.status===429){
            const data=await res.json();
            quota=true;
            const tomorrow=new Date();tomorrow.setUTCHours(24,1,0,0);
            retryMs=Math.max(retryMs,Number(data.retryMs)||0,data.code==="daily_quota"?tomorrow.getTime()-Date.now():60000*2**tries);
            drafts[i]={tries:tries+1,quota:true};return;
          }
          const item=(await res.json()).units?.[0];
          if(res.ok&&item?.id===unit.id&&typeof item.draft==="string"&&item.draft.trim()){
            drafts[i]=item.draft;return;
          }
        }catch{}
        drafts[i]={tries:tries+1};
      }));
    }
    const encoded=JSON.stringify(drafts);
    if(new TextEncoder().encode(encoded).length>850000){write("review",0,0);return;}
    const missing=parts.map((_,i)=>drafts[i]).filter(x=>typeof x!=="string");
    const pending=missing.filter(x=>(x?.tries||0)<3);
    const delay=quota?retryMs:pending.some(x=>!x)?500:15000;
    write(!missing.length?"done":pending.length?"queued":"error",Date.now()+delay,0,JSON.stringify(parts),encoded);
  }catch{
    write(r.attempts>=3?"error":"queued",Date.now()+(quota?3600000:30000*r.attempts),r.attempts);
  }finally{await scheduleLectureAlarm(storage);}
}
