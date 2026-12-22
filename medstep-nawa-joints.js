/* MedStep Nawa's reusable planar skeletal rig. Each scene uses the same
   semantic joints and actions, with its own measured bind pose. Rotations are
   rigid transforms: the hand and pencil never stretch or drag the torso.
   The head and eyes are separately rendered from a shared 3-D face model. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.MedStepNawaJoints=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const scenes={
    study:{crop:[346,465,220,278],s:[78,142],e:[32,217],w:[67,223],tip:[112,235],pen:[82,190],head:[109,85,51,53],eyes:[[106,112,11,12],[138,113,10,12]],headBox:[48,19,123,130],sign:1,span:17,step:3.5},
    forest:{crop:[345,450,230,295],s:[73,145],e:[32,231],w:[61,243],tip:[107,260],pen:[65,204],head:[101,87,53,57],eyes:[[93,118,11,13],[131,115,10,13]],headBox:[39,16,124,137],sign:1,span:16,step:3.2},
    mountains:{crop:[316,475,210,270],s:[61,133],e:[29,202],w:[55,213],tip:[91,226],pen:[61,183],head:[94,79,50,54],eyes:[[87,111,11,12],[120,108,10,12]],headBox:[36,14,119,128],sign:1,span:15,step:3},
    coast:{crop:[335,482,205,265],s:[64,135],e:[32,202],w:[55,211],tip:[90,225],pen:[57,182],head:[88,82,44,47],eyes:[[83,111,10,12],[113,109,9,12]],headBox:[34,24,108,116],sign:1,span:14,step:3},
    classic:{crop:[0,0,475,619],s:[305,174],e:[357,305],w:[339,325],tip:[275,344],pen:[333,268],head:[237,88,64,75],eyes:[[211,130,17,16],[267,130,15,16]],headBox:[164,1,148,177],sign:1,span:25,step:5.1},
  };
  const parts=["base","upperArm","forearm","hand","pencil"];
  const add=(a,b)=>[a[0]+b[0],a[1]+b[1]],sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],mul=(a,k)=>[a[0]*k,a[1]*k],len=a=>Math.hypot(a[0],a[1]);
  const angle=v=>Math.atan2(v[1],v[0]),rot=(a,t)=>[Math.cos(t)*a[0]-Math.sin(t)*a[1],Math.sin(t)*a[0]+Math.cos(t)*a[1]];
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),smooth=t=>{t=clamp(t);return t*t*(3-2*t);};
  const mix=(a,b,t)=>a+(b-a)*t;
  function solveArm(bind,target){
    const a=len(sub(bind.e,bind.s)),b=len(sub(bind.w,bind.e)),d0=sub(target,bind.s),d=clamp(len(d0),Math.abs(a-b)+.01,a+b-.01);
    const axis=mul(d0,1/(len(d0)||1)),along=(a*a-b*b+d*d)/(2*d),height=Math.sqrt(Math.max(0,a*a-along*along));
    const normal=[-axis[1],axis[0]],mid=add(bind.s,mul(axis,along));
    const p=add(mid,mul(normal,height)),q=add(mid,mul(normal,-height));
    const elbow=len(sub(p,bind.e))<len(sub(q,bind.e))?p:q, wrist=add(bind.s,mul(axis,d));
    return {elbow,wrist,upperAngle:angle(sub(elbow,bind.s))-angle(sub(bind.e,bind.s)),foreAngle:angle(sub(wrist,elbow))-angle(sub(bind.w,bind.e))};
  }
  // Each writing stroke advances across a paper line; the pen lifts and
  // returns to the next row. Three rows, followed by a gentle reset.
  const LINE_SECONDS=3.2,LINES=3,CYCLE=LINE_SECONDS*LINES;
  function writing(bind,t){
    const elapsed=((t%CYCLE)+CYCLE)%CYCLE,line=Math.floor(elapsed/LINE_SECONDS),u=elapsed/LINE_SECONDS-line;
    const begin=-bind.span*.40,end=bind.span*.60,row=(line-1)*bind.step;
    let x,y,lift=0,contact=true;
    if(u<.78){
      const p=u/.78;
      x=mix(begin,end,p)+.45*Math.sin(p*12*Math.PI);
      y=row+.11*x+.58*Math.sin(p*16*Math.PI);
    }else{
      const p=(u-.78)/.22;contact=false;lift=Math.sin(p*Math.PI)*3.6;
      x=mix(end,begin,smooth(p));y=mix(row,((line+1)%LINES-1)*bind.step,smooth(p))+.11*x-lift;
    }
    return {tip:add(bind.tip,[x,y]),line,contact,wristAngle:.045*Math.sin(u*2*Math.PI)-(contact?0:.035*Math.sin((u-.78)/.22*Math.PI)),pitch:25+line*.8,yaw:mix(-4,4,clamp((x-begin)/bind.span))};
  }
  function pose(kind,seconds,stage="writing"){
    const bind=scenes[kind]||scenes.classic;
    let action;
    if(stage==="idle")action={tip:add(bind.tip,[-bind.span*.4,-4]),line:0,contact:false,wristAngle:-.025,pitch:2,yaw:0};
    else if(stage==="still")action={tip:bind.tip,line:0,contact:true,wristAngle:0,pitch:26,yaw:0};
    else if(stage==="preparing"){
      const t=smooth(seconds/2.25),first=writing(bind,0),idle=add(bind.tip,[-bind.span*.4,-4]);
      action={tip:[mix(idle[0],first.tip[0],t),mix(idle[1],first.tip[1],t)],line:0,contact:t>=.98,wristAngle:mix(-.025,first.wristAngle,t),pitch:mix(2,first.pitch,t),yaw:mix(0,first.yaw,t)};
    }else action=writing(bind,seconds);
    const wristTarget=sub(action.tip,rot(sub(bind.tip,bind.w),action.wristAngle));
    const ik=solveArm(bind,wristTarget);
    const actualTip=add(ik.wrist,rot(sub(bind.tip,bind.w),action.wristAngle));
    return {...action,tip:actualTip,bind,bones:{
      upperArm:{origin:bind.s,translation:[0,0],angle:ik.upperAngle},
      forearm:{origin:bind.e,translation:sub(ik.elbow,bind.e),angle:ik.foreAngle},
      hand:{origin:bind.w,translation:sub(ik.wrist,bind.w),angle:action.wristAngle},
      pencil:{origin:bind.w,translation:sub(ik.wrist,bind.w),angle:action.wristAngle},
    }};
  }
  return {scenes,parts,pose,solveArm,LINE_SECONDS,LINES,CYCLE,rot,add,sub,len};
});
