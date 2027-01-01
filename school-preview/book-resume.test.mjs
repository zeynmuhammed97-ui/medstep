import test from "node:test";
import assert from "node:assert/strict";
import {createSchoolBroker,createBookPositions} from "./original-school-pilot.mjs";
import {connectSchoolFrame} from "./school-frame-services.mjs";
import {createCurriculumTutor} from "./curriculum-tutor.mjs";
import {createCurriculumPageIndex} from "./curriculum-page-index.mjs";
import {curriculumPilotBundles} from "./curriculum-pilot-data.mjs";
import {createSchoolIntent} from "./school-intent.mjs";
const index=createCurriculumPageIndex(curriculumPilotBundles);
const make=()=>createSchoolIntent(()=>createCurriculumTutor(index)).bookSession();
function fresh(book){
 const restored=make();
 assert.equal(restored.resume(JSON.parse(JSON.stringify(book.checkpoint()))),true);
 return restored;
}
test("resume indexed page, short question and clarification",()=>{
 const b=make();
 b.turn("أنا بالصف الخامس");
 b.turn("صفحة 148");
 const c=fresh(b);
 assert.match(c.turn("كمل"),/ص 149/);
 assert.match(fresh(c).turn("حل الخامس"),/21750/);
 b.turn("حل السؤال 1 صفحة 12");
 assert.match(fresh(b).turn("تدرب"),/أربعة ملايين/);
 c.turn("أنا بالصف السادس");
 assert.doesNotMatch(fresh(c).turn("حل الخامس")||"",/21750/);
});
test("recreate identical generated fractions after multiple rounds",()=>{
 const b=make(); b.turn("أنا بالصف الخامس");b.turn("اشرحلي الكسور 1");
 b.turn("عطيني 4 تمارين");b.turn("عطيني 5 تمارين");
 const c=fresh(b);
 assert.match(c.turn("حل الخامس"),/التمرين 5/);
 assert.equal(c.turn("حل الخامس"),b.turn("حل الخامس"));
 assert.equal(c.turn("عطيني 3 تمارين"),b.turn("عطيني 3 تمارين"));
});
test("reject invalid page, grade, batch and text",()=>{
 for(const state of [[5,999,0,0,0,0],[6,3,0,0,0,0],[5,0,0,1,2,31],[5,3,0,1,1,1],[5,3,0,0,0,"private"]])
  assert.equal(make().resume(state),false);
});
test("account, version, chat, clear and unavailable storage",()=>{
 const map=new Map(),win={localStorage:{getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
 const get=(user,rev="v1")=>createBookPositions(win,user,rev);
 const k="a".repeat(64),data=[5,149,0,0,0,0];
 get("one")(k,data);
 assert.deepEqual(get("one")(k),data);
 assert.equal(get("two")(k),null);
 assert.equal(get("one","v2")(k),null);
 assert.equal(get("one")("b".repeat(64)),null);
 get("one")(k,["message"]);
 assert.deepEqual(get("one")(k),data);
 get("one")(k,null);assert.equal(map.size,0);
 assert.equal(createBookPositions({},"one","v1")(k),null);
});
test("isolated frame channel only uses current account",async()=>{
 let current=true,broker;
 const state=[5,149,0,0,0,0],map=new Map();
 const positions=(id,value)=>value===undefined?map.get(id):map.set(id,value);
 const win={crypto,MessageChannel,addEventListener(){},parent:{postMessage(m,origin,[port]){
   broker=createSchoolBroker({port,positions,isCurrent:()=>current});
   port.postMessage({type:"connected",nonce:m.nonce,capabilities:{memory:false,openMath:false}});
 }}};
 const c=connectSchoolFrame("a".repeat(32),win);
 try{
  const id=await c.bookKey("lesson");
  assert.equal(id.length,64);
  for(let i=0;i<50&&!c.features().memory&&!map.size;i++){
   c.writeBook(id,state);await new Promise(r=>setTimeout(r,3));
  }
  assert.deepEqual(await c.readBook(id),state);
  current=false;c.writeBook(id,null);
  assert.equal(await c.readBook(id),null);
  assert.deepEqual(map.get(id),state);
 }finally{c.close();broker.close();}
});
