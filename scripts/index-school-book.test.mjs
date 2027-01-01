import test from "node:test";
import assert from "node:assert/strict";
import {partition} from "./index-school-book.mjs";
import {curriculumPilotBundles} from "../school-preview/curriculum-pilot-data.mjs";
const original=curriculumPilotBundles[0],book={...original,pages:original.pages.slice(0,4).map(p=>({...p,review:"draft",candidateText:"مثال: 2+3=5"}))};
const toc={sourceId:book.source.id,entries:[{start:3,unit:1,title:"شبكة الإحداثيات",kind:"lesson"},{start:6,unit:1,title:"مراجعة",kind:"review"}]};
test("separate draft sections and never promote OCR",()=>{
 const r=partition(book,toc);
 assert.deepEqual(r.groups.map(g=>g.pages.length),[3,1]);
 assert.deepEqual(r.acceptedPages,[]);
 assert.deepEqual(r.groups[0].pages[0].blocks[0].tags,["example","formula"]);
});
test("reject bad boundaries and edition or lesson changes",()=>{
 assert.throws(()=>partition(book,{...toc,entries:toc.entries.toReversed()}),/boundary/);
 assert.throws(()=>partition(book,{...toc,sourceId:"other"}),/contents/);
 assert.throws(()=>partition(book,toc,{...original,pages:original.pages.slice(0,4)}),/mismatch/);
 assert.throws(()=>partition({...book,pages:book.pages.slice(0,1).concat(book.pages.slice(2))},toc),/missing/);
});
