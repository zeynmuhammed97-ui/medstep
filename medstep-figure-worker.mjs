// Recognition only: RapidOCR 1.4.4 PP-OCRv4 CTC vocabulary (pinned model).
// Never mask other classes before argmax: reject words instead of forcing digits.
import * as ort from "./ort.wasm.min.mjs";
ort.env.wasm.numThreads=1;
ort.env.wasm.wasmPaths=new URL("./",import.meta.url).href;
const alphabet={26:"0",93:"1",25:"2",94:"3",632:"4",631:"5",933:"6",29:"7",27:"8",1109:"9",3573:"+",28:"-",1811:"%",466:".",1989:"="};
let session;
async function read({data,w,h,pair},margin=.22){
  const pad=Math.max(3,Math.round(h*margin)),width=Math.ceil((w+2*pad)*48/(h+2*pad));
  const stride=320*48;
  if(width>320)return;
  const input=new Float32Array(stride*3);
  for(let y=0;y<48;y++)for(let x=0;x<width;x++){
    const i=Math.floor((x+.5)*(w+pad*2)/width)-pad,j=Math.floor((y+.5)*(h+pad*2)/48)-pad;
    const p=4*(i+j*w),v=i>=0&&j>=0&&i<w&&j<h?(pair?data[p]/127.5-1:Math.max(data[p],data[p+1],data[p+2])<110?-1:1):1;
    const pos=y*320+x;input[pos]=input[pos+stride]=input[pos+stride*2]=v;
  }
  const result=await session.run({[session.inputNames[0]]:new ort.Tensor("float32",input,[1,3,48,320])});
  const {data:probs,dims}=result[session.outputNames[0]];
  let prev=0,value="",score=0;
  for(let i=0;i<probs.length;i+=dims[2]){
    let best=0;
    for(let k=1;k<dims[2];k++)if(probs[i+k]>probs[i+best])best=k;
    if(best&&best!==prev){
      if(best===6624&&value==="="){prev=best;continue;}
      if(!alphabet[best]||probs[i+best]<.75)return;
      value+=alphabet[best];score+=probs[i+best];
    }
    prev=best;
  }
  if(score/value.length>=.91&&(pair?/^=?\d{1,4}(?:\.\d+)?%$/:/^-\d{1,5}(?:\.\d+)?%?$/).test(value))return value.replace(/^=/,"");
}
self.onmessage=async({data})=>{
  try{
    session ||= await ort.InferenceSession.create(new URL("./rec.onnx",import.meta.url).href,{executionProviders:["wasm"]});
    const values=[];
    for(const crop of data){const v=await read(crop)||(crop.pair&&await read(crop,.38));if(v)values.push(v);}
    self.postMessage(values);
  }catch{self.postMessage(null);}
};
