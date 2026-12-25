import test from "node:test";
import assert from "node:assert/strict";
import {applyNuwaEdit,combineNuwaEdits,nuwaAdditions,nuwaRecordId,normalizeNuwaMessages} from "./nuwa-account-sync.mjs";
const msg = (text, n) => ({role:"user",text,savedAt:new Date(n*1000).toISOString()});
const edit = (additions=[],generation="initial",seed=[]) => ({generation, additions, seed});
test("legacy seed migrates only into a previously absent conversation",()=>{
  const first=applyNuwaEdit(null,edit([], "initial",[msg("old",1)]));
  assert.deepEqual(first.messages.map(x=>x.text),["old"]);
  const second=applyNuwaEdit(first,edit([msg("new",3)],"initial",[msg("foreign cached",2)]));
  assert.deepEqual(second.messages.map(x=>x.text),["old","new"]);
});
test("concurrent messages survive and retransmissions do not duplicate",()=>{
  const base=applyNuwaEdit(null,edit([msg("first",1)]));
  const a=applyNuwaEdit(base,edit([msg("phone",2)]));
  const b=applyNuwaEdit(a,edit([msg("desktop",3)]));
  assert.deepEqual(b.messages.map(x=>x.text),["first","phone","desktop"]);
  assert.deepEqual(applyNuwaEdit(b,edit([msg("phone",2)])),b);
});
test("clear changes generation and rejects stale offline additions",()=>{
  const a=applyNuwaEdit(null,edit([msg("old",1)]));
  const clear={...edit([],"new-generation"),clear:true};
  const b=applyNuwaEdit(a,clear);
  assert.deepEqual(b.messages,[]);
  assert.deepEqual(applyNuwaEdit(b,edit([msg("late",2)])),b);
  const c=applyNuwaEdit(b,edit([msg("fresh",3)],"new-generation"));
  assert.deepEqual(applyNuwaEdit(c,clear),c);
  assert.deepEqual(c.messages.map(x=>x.text),["fresh"]);
});
test("clear and subsequent offline messages are coalesced durably in order",()=>{
  const clear={...edit([],"new-generation"),clear:true};
  const pending=combineNuwaEdits(clear,edit([msg("fresh",2)],"new-generation"));
  assert.equal(pending.clear,true);
  assert.deepEqual(applyNuwaEdit(applyNuwaEdit(null,edit([msg("old",1)])),pending).messages.map(x=>x.text),["fresh"]);
});
test("message additions exclude existing messages; identifiers are distinct and valid",()=>{
  assert.equal(nuwaRecordId(""),"nuwa-chat-general");
  assert.notEqual(nuwaRecordId("general"),nuwaRecordId(""));
  assert.equal(nuwaRecordId("../bad"),"");
  assert.deepEqual(nuwaAdditions([msg("old",1)],[msg("old",1),msg("new",2)]).map(x=>x.text),["new"]);
  assert.equal(normalizeNuwaMessages([{...msg("x",1),secret:"do not upload"}])[0].secret,undefined);
});
test("cloud history retains the newest 30 messages",()=>{
  const result=applyNuwaEdit(null,edit(Array.from({length:35},(_,i)=>msg(String(i),i))));
  assert.equal(result.messages.length,30);
  assert.equal(result.messages[0].text,"5");
});
