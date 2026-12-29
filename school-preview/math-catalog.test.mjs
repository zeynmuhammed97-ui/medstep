import test from "node:test";
import assert from "node:assert/strict";
import {mathCatalog,getUnitReference} from "./math-catalog.mjs";
import {curriculum} from "./preview-content.mjs";

test("verified outline maps two volumes, 14 units, 63 lesson starts and 428 PDF pages",()=>{
  assert.equal(mathCatalog.status,"outline-only");
  assert.deepEqual(mathCatalog.books.map(b=>b.pages),[232,196]);
  assert.deepEqual(mathCatalog.books.map(b=>b.units.length),[7,7]);
  assert.deepEqual(mathCatalog.books.map(b=>b.units.flatMap(u=>u.lessons).length),[34,29]);
  assert.notEqual(mathCatalog.id,curriculum.id);
});
test("unique unit and lesson IDs with ordered printed page references",()=>{
  const ids=new Set();
  for(const book of mathCatalog.books){
    for (const unit of book.units){
      assert(!ids.has(unit.id));ids.add(unit.id);
      const reference=getUnitReference(unit.id);
      assert.equal(reference.book,book);
      assert(unit.start<=unit.exercises&&unit.exercises<=reference.end&&reference.end<book.pages);
      let previous=unit.start;
      for (const lesson of unit.lessons){
        assert(!ids.has(lesson.id));ids.add(lesson.id);
        assert(lesson.start>=previous&&lesson.start<unit.exercises);
        previous=lesson.start;
        assert(!Object.hasOwn(lesson,"questions"));
      }
      if(unit.activities)assert(previous<=unit.activities&&unit.activities<unit.exercises);
    }
  }
  assert.equal(getUnitReference("unknown"),null);
  assert.equal(getUnitReference("sequences-induction").end,18);
  assert.equal(getUnitReference("probability").end,185);
});
