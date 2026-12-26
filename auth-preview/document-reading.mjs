import {hasLectureTable,scheduleLectureAlarm} from "./student-lecture-alarm.mjs";
import {runLecturePreparation} from "./study-model-pool.mjs";

const table="student_document_jobs";
export function queueDocument(sql,id,digest,retry=false) {
  sql.exec(`CREATE TABLE IF NOT EXISTS student_document_jobs (
    id TEXT PRIMARY KEY,digest TEXT NOT NULL,job TEXT NOT NULL,state TEXT NOT NULL,
    next_at INTEGER NOT NULL,attempts INTEGER NOT NULL,parts TEXT NOT NULL,drafts TEXT NOT NULL
  ) STRICT`);
  sql.exec("INSERT OR IGNORE INTO student_document_jobs VALUES (?,?,?,'queued',?,0,'[]','[]')",id,digest,crypto.randomUUID(),Date.now());
  if(retry) sql.exec("UPDATE student_document_jobs SET state='queued',attempts=0,next_at=?,job=? WHERE id=? AND digest=? AND state='error'",Date.now(),crypto.randomUUID(),id,digest);
}
export function forgetDocument(sql,id) {
  if(hasLectureTable(sql,table))sql.exec("DELETE FROM student_document_jobs WHERE id=?",id);
}
export function documentStatus(sql,id,digest,details) {
  const r=hasLectureTable(sql,table)&&sql.exec("SELECT * FROM student_document_jobs WHERE id=? AND digest=?",id,digest).toArray()[0];
  if(!r)return {state:"absent"};
  const drafts=JSON.parse(r.drafts);
  return {state:r.state,total:JSON.parse(r.parts).length,completed:drafts.length,...(details?{drafts}:{})};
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
  let quota=false;
  try{
    let parts=JSON.parse(r.parts), drafts=JSON.parse(r.drafts);
    if(!parts.length){
      const blob=new Blob(sql.exec("SELECT data FROM student_pdf_parts WHERE id=? ORDER BY part",r.id).toArray().map(x=>x.data),{type:"application/pdf"});
      if(blob.size!==pdf.bytes)throw Error("Missing PDF parts");
      const output=await env.AI.toMarkdown({name:"lecture.pdf",blob});
      const data=(Array.isArray(output)?output[0]:output)?.data;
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
      const batch=parts.slice(drafts.length,drafts.length+2).map((text,i)=>({text,id:drafts.length+i+1,uncertain:true}));
      const results=await Promise.all(batch.map(async unit=>{
        const res=await generate({lecturePreparation:1,units:[unit]},env);
        if(res.status===429)quota=true;
        const item=(await res.json()).units?.[0];
        return res.ok&&item?.id===unit.id&&typeof item.draft==="string"&&item.draft.trim()?item.draft:null;
      }));
      if(!results[0])throw Error("Preparation failed");
      drafts.push(results[0]);if(results[1])drafts.push(results[1]);
    }
    const encoded=JSON.stringify(drafts);
    if(new TextEncoder().encode(encoded).length>850000){write("review",0,0);return;}
    write(drafts.length===parts.length?"done":"queued",Date.now()+500,0,JSON.stringify(parts),encoded);
  }catch{
    write(r.attempts>=3?"error":"queued",Date.now()+(quota?3600000:30000*r.attempts),r.attempts);
  }finally{await scheduleLectureAlarm(storage);}
}
