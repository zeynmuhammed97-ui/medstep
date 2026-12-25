import test from "node:test";
import assert from "node:assert/strict";
import { createAccountRecordSync, annotationPatch, annotationEdits, applyAnnotationEdits, combineAnnotationEdits, normalizeFocusSession } from "./account-record-sync.mjs";
const tick = () => new Promise(resolve => setImmediate(resolve));
const storage = () => {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)) };
};
test("offline changes remain after reload, are scoped to the verified UID and flush once when online", async () => {
  const local = storage(), writes = [];
  let online = false;
  const device = uid => createAccountRecordSync({ uid, storage: local, active: () => true,
    online: () => online, changed() {}, report() {}, commit: async (id, value) => writes.push({ uid, id, value }) });
  const phone = device("student-a");
  phone.resume();
  assert.equal(phone.enqueue("reader-1", "readerAnnotations", { drawings: {upsert:[["a",{id:"a"}]],remove:[]} }), true);
  phone.enqueue("reader-1", "readerAnnotations", { page: {value:3} });
  phone.pause();
  const other = device("student-b");
  assert.deepEqual(other.entries(), []);
  const reloaded = device("student-a");
  assert.equal(reloaded.entries().length, 1);
  online = true; reloaded.resume(); await tick();
  assert.deepEqual(writes, [{ uid: "student-a", id: "reader-1", value: { kind: "readerAnnotations", values: { drawings: {upsert:[["a",{id:"a"}]],remove:[]}, page: {value:3} } } }]);
  assert.deepEqual(reloaded.entries(), []);
  reloaded.pause();
});
test("a new edit during upload is not lost and switching account does not discard unapplied changes", async () => {
  let active = true, release;
  const local = storage(), writes = [];
  const queue = createAccountRecordSync({ uid: "a", storage: local, active: () => active, online: () => true,
    changed() {}, report() {}, commit: (id, entry) => { writes.push(entry); return new Promise(resolve => { release = resolve; }); } });
  queue.resume();
  queue.enqueue("reader-1", "readerAnnotations", { page: {value:1} });
  queue.enqueue("reader-1", "readerAnnotations", { page: {value:2} });
  active = false; queue.pause(); release(); await tick();
  assert.equal(queue.entries()[0][1].values.page.value, 2);
  assert.equal(queue.enqueue("reader-2","readerAnnotations",{page:2}), false);
  assert.equal(writes.length, 1);
});
test("reader annotation patches preserve unrelated fields and explicit deletion", () => {
  assert.deepEqual(annotationPatch({ drawings: [1], page: 2 }, { drawings: [], page: 2, notes: ["private"], bookmarks: [2] }),
    { drawings: [], bookmarks: [2] });
});
test("focus records are bounded, valid and contain no unexpected secrets", () => {
  const record = { id:"focus_123_abc", phase:"focus", status:"early", startedAt:"2026-12-24T12:00:00Z",
    endedAt:"2026-12-24T12:00:10Z", actualSeconds:10, plannedSeconds:60, secret:"not synced" };
  assert.equal(normalizeFocusSession(record).actualSeconds, 10);
  assert.equal(normalizeFocusSession(record).secret, undefined);
  assert.equal(normalizeFocusSession({...record, actualSeconds: 61}), null);
});

test("concurrent strokes and bookmarks from two devices merge without reviving deliberate deletions",()=>{
 const first={drawings:[{id:"old"}],bookmarks:[1]};
 const deviceA=annotationEdits(first,{drawings:[{id:"new-a"}],bookmarks:[1,2]});
 const deviceB=annotationEdits(first,{drawings:[{id:"old"},{id:"new-b"}],bookmarks:[1,3]});
 const remote=applyAnnotationEdits(applyAnnotationEdits(first,deviceA),deviceB);
 assert.deepEqual(remote.drawings.map(x=>x.id),["new-a","new-b"]);
 assert.deepEqual(remote.bookmarks,[1,2,3]);
 const undo=annotationEdits({drawings:[{id:"new-a"}]},{drawings:[]});
 assert.deepEqual(applyAnnotationEdits(first,combineAnnotationEdits(deviceA,undo)).drawings,[]);
});

test("pending Nuwa clear and additions survive reload without crossing accounts", async () => {
  const local=storage(), writes=[];
  let online=false;
  const device=uid=>createAccountRecordSync({uid,storage:local,active:()=>true,online:()=>online,
    changed(){},report(){},commit:async(id,entry)=>writes.push({uid,id,entry})});
  const first=device("a");
  first.resume();
  first.enqueue("nuwa-chat-general","nuwaChat",{generation:"new",clear:true,lectureId:"",seed:[],additions:[]});
  first.enqueue("nuwa-chat-general","nuwaChat",{generation:"new",lectureId:"",additions:[{role:"user",text:"hello",savedAt:"2026-12-26T00:00:00Z"}]});
  first.pause();
  assert.equal(device("b").entries().length,0);
  const second=device("a");
  online=true;second.resume();await tick();second.pause();
  assert.equal(writes.length,1);
  assert.equal(writes[0].uid,"a");
  assert.equal(writes[0].entry.values.clear,true);
  assert.equal(writes[0].entry.values.additions[0].text,"hello");
  assert.equal(second.entries().length,0);
});
