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

import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
const snap=runInNewContext(app.slice(app.indexOf("function medStepAIFigureCrops"),app.indexOf("async function medStepAIRenderClassifiedRegions"))+"\nmedStepAIFigureCrops");
const viewport={width:1000,height:1000};
const upper={left:390,top:90,width:490,height:370},lower={...upper,top:520};
const diagram=box=>({kind:"diagram",box});
test("single clipped plot is recovered from original image placement",()=>{
  const crop=diagram([445,416,720,611]);
  assert.deepEqual([...snap([crop],[upper],viewport)[0]],[390,90,880,460]);
  assert.equal(snap([crop],[],viewport)[0],crop.box);
  assert.equal(snap([crop],[upper,lower],viewport)[0],crop.box);
});
test("ambiguous matches, unrelated pictures and scans retain their initial regions",()=>{
  const item=diagram([420,160,790,450]),other=diagram([410,110,840,435]);
  assert.equal(snap([item,other],[upper],viewport)[0],item.box);
  assert.equal(snap([{...item,kind:"image"}],[upper],viewport)[0],item.box);
  assert.equal(snap([item],[{left:0,top:0,width:1000,height:1000}],viewport)[0],item.box);
  const bottom=diagram([400,550,840,870]);
  assert.deepEqual([...snap([bottom],[upper,lower],viewport)[0]],[390,520,880,890]);
});
