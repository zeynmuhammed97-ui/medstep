// Account scope is supplied by the authenticated parent, never by a frame message.
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export function validBookPosition(row){
  if(!row||typeof row!=="object"||Object.keys(row).length!==4||
    !digest(row.id)||!digest(row.revision)||!Number.isSafeInteger(row.version)||row.version<0)return false;
  const s=row.state;
  if(s===null)return true; // Versioned clear, so an older tab cannot undo it.
  if(!Array.isArray(s)||s.length!==6||!s.every(n=>Number.isSafeInteger(n)&&n>=0))return false;
  const [grade,page,question,lesson,round,count]=s;
  return grade>=5&&grade<=12&&page<=10000&&question<=1000&&lesson<=2&&round<=10000&&count<=30&&
    (!question||page>0)&&(!lesson||grade===5&&!page)&&(!count||lesson>0&&round>0);
}

export function syncedPositions({local,revision,client,rows,current}){
  if(!local||!digest(revision)||typeof client?.saveBookPosition!=="function")return local;
  const known=new Map(),dirty=new Map(),blocked=new Set(),failed=new Set();
  for(const row of Array.isArray(rows)?rows.slice(-24):[]){
    if(validBookPosition(row)&&row.revision===revision)known.set(row.id,row);
  }
  let running=false;
  async function flush(){
    if(running)return;
    running=true;
    try{
      while(current()&&dirty.size){
        const [id,state]=dirty.entries().next().value;
        const old=known.get(id);
        if(blocked.has(id)||JSON.stringify(old?.state)===JSON.stringify(state)){
          dirty.delete(id);continue;
        }
        const sent={id,revision,state,version:old?.version??0};
        try{
          const result=await client.saveBookPosition(sent);
          if(!current())return;
          if(!Number.isSafeInteger(result.version)||result.version<=sent.version)throw Error("invalid version");
          failed.delete(id);
          known.set(id,{...sent,version:result.version});
          if(dirty.get(id)===state)dirty.delete(id);
        }catch(error){
          // Keep local work. A stale writer must reopen the account before syncing again.
          failed.add(id);
          if(error?.status===409)blocked.add(id);
          dirty.delete(id);
        }
      }
    }finally{running=false;}
  }
  return (id,state)=>{
    if(!current()||!digest(id))return null;
    if(state===undefined){
      if(dirty.has(id))return dirty.get(id);
      if(known.has(id)&&!failed.has(id)&&!blocked.has(id)){
        const value=known.get(id).state;
        local(id,value);
        return value;
      }
      return local(id);
    }
    if(!validBookPosition({id,revision,state,version:0}))return null;
    local(id,state);
    if(dirty.size<24||dirty.has(id)){dirty.set(id,state);void flush();}
    return null;
  };
}
