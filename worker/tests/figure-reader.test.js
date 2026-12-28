import test from "node:test";
import assert from "node:assert/strict";
import {inspectFigure,numericRegions} from "../../medstep-figure-reader.mjs";

function fixture(){
  const w=200,h=80,data=new Uint8ClampedArray(w*h*4).fill(255);
  const ink=(x,y,width,height)=>{
    for(let j=y;j<y+height;j++)for(let i=x;i<x+width;i++)
      data.fill(0,4*(i+j*w),4*(i+j*w)+3);
  };
  return {ink,regions:()=>numericRegions(data,w,h)};
}
test("keep adjacent digits in one signed crop and distinguish a double bar",()=>{
  const {ink,regions}=fixture();
  ink(12,22,11,2);ink(26,12,8,18);ink(37,12,9,18);
  ink(70,54,12,2);ink(70,59,12,2);ink(90,44,10,20);
  const boxes=regions();
  assert.equal(boxes.length,2);
  assert.equal(boxes[0].pair,false);
  assert.ok(boxes[0].x+boxes[0].w>45);
  assert.equal(boxes[1].pair,true);
});
test("ordinary pictures, obsolete views and oversized crops do not read pixels",async()=>{
  let calls=0;
  const canvas={width:200,height:200,getContext(){calls++;throw Error()}};
  await inspectFigure(canvas,"image");
  await inspectFigure(canvas,"table",()=>false);
  await inspectFigure({...canvas,width:10000},"diagram");
  assert.equal(calls,0);
});
test("unmarked areas and isolated dashes produce no inference candidates",()=>{
  const {ink,regions}=fixture();
  assert.deepEqual(regions(),[]);
  ink(40,20,12,2);
  assert.deepEqual(regions(),[]);
});
