// Account scope is supplied by the authenticated parent, never by a frame message.
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export function validBookPosition(row){
  if(!row||typeof row!=="object"||Object.keys(row).length!==4||
    !digest(row.id)||!digest(row.revision)||!Number.isSafeInteger(row.version)||row.version<0)return false;
  const s=row.state;
  if(s===null)return true; // Versioned clear, so an older tab cannot undo it.
  if(!Array.isArray(s)||![6,7].includes(s.length)||!s.slice(0,6).every(n=>Number.isSafeInteger(n)&&n>=0))return false;
  const [grade,page,question,lesson,round,count]=s;
  if(s.length===7){
    const m=s[6],id=x=>typeof x==="string"&&/^[a-z0-9_-]{1,96}$/i.test(x);
    if(!m||Object.keys(m).length!==4||!Array.isArray(m.skills)||m.skills.length!==35||
      !m.skills.every(x=>Number.isInteger(x)&&x>=0&&x<=10000000)||
      !Array.isArray(m.topics)||m.topics.length>4||!m.topics.every(id)||
      !Array.isArray(m.turns)||m.turns.length>30||JSON.stringify(m.turns).length>6800||
      !m.turns.every(t=>Array.isArray(t)&&t.length===2&&[0,1].includes(t[0])&&typeof t[1]==="string"))return false;
    const p=m.practice;
    if(p!==null&&(!Array.isArray(p)||p.length!==8||!id(p[1])||
      ![p[0],p[7]].every(x=>typeof x==="string"&&/^[ء-ي ]{0,24}$/.test(x))||
      !p.slice(2,7).every((x,i)=>Number.isInteger(x)&&x>=0&&x<=[30,5,28,1,1][i])))return false;
    if(!grade)return s.slice(0,6).every(x=>x===0);
  }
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
