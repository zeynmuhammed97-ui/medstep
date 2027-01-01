// Only this function runs in the opaque, credential-free original UI frame.
// No Firebase SDK, parent DOM access, or HTTP transport in the child.
export function connectSchoolFrame(nonce,win=window,parentOrigin="https://medstep-staging.zeynmuhammed97.workers.dev",createChannel=()=>new win.MessageChannel()){
  const keys=(v,expected)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
  let port=null,closed=false,connected=false,sequence=0,pending=null,focusPending=null,curriculumPending=null;
  const bookReads=new Map();
  async function bookKey(context){
    try{
      const digest=await win.crypto.subtle.digest("SHA-256",new TextEncoder().encode(context));
      return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
    }catch{return null;}
  }
  function readBook(id){
    if(!id||!connected||closed)return Promise.resolve(null);
    return new Promise(resolve=>{
      bookReads.get(id)?.(null);
      const finish=state=>{clearTimeout(timer);bookReads.delete(id);resolve(state);};
      const timer=setTimeout(()=>finish(null),500);
      bookReads.set(id,finish);
      try{port.postMessage({type:"book-read",id});}catch{finish(null);}
    });
  }
  function writeBook(id,state){
    if(id&&connected&&!closed)try{port.postMessage({type:"book-write",id,state});}catch{}
  }
  let capabilities={memory:false,openMath:false},foundations=null,foundationInit=null;
  const error=code=>Object.assign(new Error(code),{code});
  function close(){
    if(closed)return;closed=true;connected=false;
    capabilities={memory:false,openMath:false};foundations=null;foundationInit=null;
    if(pending){clearTimeout(pending.timer);pending.reject(error("session_changed"));pending=null;}
    if(focusPending){clearTimeout(focusPending.timer);focusPending.reject(error("session_changed"));focusPending=null;}
    if(curriculumPending){clearTimeout(curriculumPending.timer);curriculumPending.reject(error("session_changed"));curriculumPending=null;}
    for(const finish of bookReads.values())finish(null);
    port?.close();port=null;
  }
  function receive({data}){
    if(closed)return;
    if(data?.type==="closed"){close();return;}
    if(!connected){
      if(!(keys(data,["type","nonce","capabilities"])||keys(data,["type","nonce","capabilities","foundations"]))||data.type!=="connected"||data.nonce!==nonce||
        !keys(data.capabilities,["memory","openMath"])||typeof data.capabilities.memory!=="boolean"||typeof data.capabilities.openMath!=="boolean")return;
      if(Object.hasOwn(data,"foundations")){
        if(!Array.isArray(data.foundations)||data.foundations.length<1||data.foundations.length>1000||
          !data.foundations.every(t=>Array.isArray(t)&&t.length===8&&typeof t[0]==="string"&&typeof t[1]==="string"&&Array.isArray(t[2])&&t[2].every(a=>typeof a==="string")&&t.slice(3).every(v=>typeof v==="string")))return;
        foundations=data.foundations;
      }
      connected=true;capabilities={...data.capabilities};
      if(foundations&&foundationInit){const init=foundationInit;foundationInit=null;init(foundations);}
      return;
    }
    if(keys(data,["type","id","state"])&&data.type==="book-state"){
      bookReads.get(data.id)?.(data.state);return;
    }
    if(curriculumPending&&keys(data,["type","ok","data"])&&data.type==="curriculum-response"&&typeof data.ok==="boolean"){
      const p=curriculumPending;curriculumPending=null;clearTimeout(p.timer);
      if(data.ok)p.resolve(data.data);else p.reject(error("school_unavailable"));
      return;
    }
    if(focusPending&&keys(data,["type","ok","data"])&&data.type==="focus-response"&&typeof data.ok==="boolean"){
      const p=focusPending;focusPending=null;clearTimeout(p.timer);
      if(data.ok)p.resolve(data.data);else p.reject(error("school_unavailable"));
      return;
    }
    if(!pending||!keys(data,["type","id","ok","data"])||data.type!=="response"||data.id!==pending.id||typeof data.ok!=="boolean")return;
    const p=pending;pending=null;clearTimeout(p.timer);
    if(data.ok)p.resolve(data.data);else p.reject(error(typeof data.data==="string"?data.data:"school_unavailable"));
  }
  function call(action,payload){
    if(!connected||!port||closed||!(action==="memory"?capabilities.memory:capabilities.openMath))return Promise.reject(error("school_unavailable"));
    if(pending)return Promise.reject(error("school_busy"));
    return new Promise((resolve,reject)=>{
      const id=++sequence,timer=setTimeout(()=>{
        if(pending?.id===id){pending=null;reject(error("school_timeout"));}
      },action==="memory"?33000:47000);
      pending={id,resolve,reject,timer};
      try{port.postMessage({type:"request",id,action,payload});}catch{close();}
    });
  }
  function curriculum(){
    if(!connected||!port||closed||curriculumPending)return Promise.reject(error("school_unavailable"));
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{curriculumPending=null;reject(error("school_timeout"));},7000);
      curriculumPending={resolve,reject,timer};
      try{port.postMessage({type:"curriculum-request"});}catch{close();}
    });
  }
  function focus(){
    if(!connected||!port||closed||focusPending)return Promise.reject(error("school_unavailable"));
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{focusPending=null;reject(error("school_timeout"));},95000);
      focusPending={resolve,reject,timer};
      try{port.postMessage({type:"focus-request"});}catch{close();}
    });
  }
  win.addEventListener("pagehide",close,{once:true});
  // The child creates the channel and transfers one port only to the exact
  // authorized origin. The parent never transfers a port via a wildcard
  // WindowProxy; navigation cannot pass the capability to a new document.
  if(!/^[a-f0-9]{32}$/.test(nonce)||win.parent===win)close();
  else try{
    const link=createChannel();port=link.port1;port.onmessage=receive;port.onmessageerror=close;port.start?.();
    win.parent.postMessage({type:"medstep-school-ready",nonce},parentOrigin,[link.port2]);
  }catch{close();}
  return Object.freeze({bookKey,readBook,writeBook,features:()=>({...capabilities}),memory:p=>call("memory",p),openMath:(question,consent)=>call("open-math",{question,consent}),focus,curriculum,whenFoundations:init=>{if(closed||typeof init!=="function")return;if(foundations)init(foundations);else foundationInit=init;},close});
}
