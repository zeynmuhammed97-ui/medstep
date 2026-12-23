/* MedStep Nawa's reusable planar skeletal rig. Each scene uses the same
   semantic joints and actions, with its own measured bind pose. Rotations are
   rigid transforms: the hand and pencil never stretch or drag the torso.
   The head and eyes are separately rendered from the original portrait. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.MedStepNawaJoints=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const scenes={
    study:{crop:[346,465,220,278],s:[78,142],e:[32,217],w:[67,223],tip:[112,235],pen:[82,190],head:[109,85,51,53],eyes:[[106,112,11,12],[138,113,10,12]],headBox:[48,19,123,130],sign:1,span:11,step:2.8},
    forest:{crop:[345,450,230,295],s:[73,145],e:[32,231],w:[61,243],tip:[107,260],pen:[65,204],head:[101,87,53,57],eyes:[[93,118,11,13],[131,115,10,13]],headBox:[39,16,124,137],sign:1,span:16,step:3.2},
    mountains:{crop:[316,475,210,270],s:[61,133],e:[29,202],w:[55,213],tip:[91,226],pen:[61,183],head:[94,79,50,54],eyes:[[87,111,11,12],[120,108,10,12]],headBox:[36,14,119,128],sign:1,span:15,step:3},
    coast:{crop:[335,482,205,265],s:[64,135],e:[32,202],w:[55,211],tip:[90,225],pen:[57,182],head:[88,82,44,47],eyes:[[83,111,10,12],[113,109,9,12]],headBox:[34,24,108,116],sign:1,span:14,step:3},
    classic:{crop:[0,0,475,619],s:[305,174],e:[357,305],w:[339,325],tip:[275,344],pen:[333,268],head:[237,88,64,75],eyes:[[211,130,17,16],[267,130,15,16]],headBox:[164,1,148,177],sign:1,span:25,step:5.1},
  };
  // The non-writing arm has its own measured shoulder/elbow/wrist chain.
  // The page hinge uses a photograph-space spine and outer-page corners.
  Object.assign(scenes.study,{support:{s:[141,145],e:[173,195],w:[188,210],thumb:[188,215],fingers:[196,219]},page:[[120, 228], [169, 245], [190, 223], [216, 239], [56, 236], [108, 252]]});
  Object.assign(scenes.forest,{support:{s:[143,145],e:[194,220],w:[181,241],thumb:[170,238],fingers:[183,252]},page:[[117, 256], [127, 275], [168, 247], [181, 258], [65, 251], [63, 262]]});
  Object.assign(scenes.mountains,{support:{s:[120,137],e:[166,202],w:[151,217],thumb:[141,217],fingers:[154,231]},page:[[102, 227], [110, 242], [140, 218], [151, 230], [59, 222], [57, 232]]});
  Object.assign(scenes.coast,{support:{s:[116,135],e:[162,198],w:[144,215],thumb:[134,215],fingers:[147,230]},page:[[99, 226], [107, 241], [137, 217], [148, 230], [59, 221], [58, 231]]});
  Object.assign(scenes.classic,{support:{s:[169,174],e:[106,295],w:[126,326],thumb:[140,328],fingers:[157,339]},page:[[240, 336], [240, 361], [155, 337], [150, 361], [321, 336], [329, 361]]});
  // The accessory is intentionally last: it is rendered as ONE fixed layer,
  // never a child of either arm. The page is separate from the body atlas.
  const parts=["base","upperArm","forearm","hand","pencil","supportUpperArm","supportForearm","supportHand","supportThumb","supportFingers","stethoscope"];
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
  const LINE_SECONDS=3.2,LINES=3,WRITE_SECONDS=LINE_SECONDS*LINES,PAGE_SECONDS=1.85,CYCLE=WRITE_SECONDS+PAGE_SECONDS;
  function writing(bind,t){
    const elapsed=((t%CYCLE)+CYCLE)%CYCLE;
    if(elapsed>=WRITE_SECONDS){
      const p=(elapsed-WRITE_SECONDS)/PAGE_SECONDS,lift=Math.sin(Math.PI*smooth(p));
      const handed=bind===scenes.classic?1:-1,begin=-bind.span*.4;
      return {tip:add(bind.tip,[begin+handed*(bind===scenes.study?0:2)*lift,-bind.step+.11*begin-3.2*lift]),line:LINES-1,contact:false,wristAngle:handed*.072*lift,pitch:25,yaw:0,pageProgress:p};
    }
    const line=Math.floor(elapsed/LINE_SECONDS),u=elapsed/LINE_SECONDS-line;
    const begin=-bind.span*.40,end=bind.span*.60,row=(line-1)*bind.step;
    let x,y,lift=0,contact=true;
    if(u<.78){
      const p=u/.78;
      x=mix(begin,end,p)+.45*Math.sin(p*12*Math.PI);
      y=row+.11*x+.58*Math.sin(p*16*Math.PI);
    }else{
      const p=(u-.78)/.22;contact=false;lift=Math.sin(p*Math.PI)*(line===LINES-1?1.1:3.6);
      x=mix(end,begin,smooth(p));y=mix(row,((line+1)%LINES-1)*bind.step,smooth(p))+.11*x-lift;
    }
    return {tip:add(bind.tip,[x,y]),line,contact,wristAngle:.045*Math.sin(u*2*Math.PI)-(contact?0:.035*Math.sin((u-.78)/.22*Math.PI)),pitch:25,yaw:0,pageProgress:0};
  }
  function pose(kind,seconds,stage="writing"){
    const bind=scenes[kind]||scenes.classic;
    let action;
    if(stage==="idle")action={tip:add(bind.tip,[-bind.span*.4,-4]),line:0,contact:false,wristAngle:-.025,pitch:2,yaw:0};
    else if(stage==="still")action={tip:bind.tip,line:0,contact:true,wristAngle:0,pitch:26,yaw:0};
    else if(stage==="preparing"){
      const t=smooth((seconds-1.68)/.57),opening=clamp((seconds-.12)/1.56),first=writing(bind,0),idle=add(bind.tip,[-bind.span*.4,-4]);
      action={tip:[mix(idle[0],first.tip[0],t),mix(idle[1],first.tip[1],t)],line:0,contact:seconds>=2.25,pageProgress:opening<1?opening:0,wristAngle:mix(-.025,first.wristAngle,t),pitch:mix(2,first.pitch,smooth(seconds/1.25)),yaw:mix(0,first.yaw,t)};
    }else action=writing(bind,seconds);
    const wristTarget=sub(action.tip,rot(sub(bind.tip,bind.w),action.wristAngle));
    const ik=solveArm(bind,wristTarget);
    const actualTip=add(ik.wrist,rot(sub(bind.tip,bind.w),action.wristAngle));
    // The support hand first lifts at the page edge, then releases as the
    // page moves across the spine. Outside page turns it rests naturally.
    const progress=action.pageProgress||0;
    const reach=progress>0?Math.sin(Math.PI*smooth(progress/.55)):0;
    const release=progress>0?Math.sin(Math.PI*smooth(progress/.65)):0;
    const side=kind==="classic"?1:-1;
    const target=add(bind.support.w,[side*1.4*reach,-2.1*reach]);
    const supportIK=solveArm(bind.support,target);
    const supportAngle=side*.025*reach;
    const supportShift=sub(supportIK.wrist,bind.support.w);
    const fingerBone=(point,angle)=>{
      const joint=add(supportIK.wrist,rot(sub(point,bind.support.w),supportAngle));
      return {origin:point,translation:sub(joint,point),angle:supportAngle+angle};
    };
    return {...action,pageProgress:progress,tip:actualTip,bind,bones:{
      upperArm:{origin:bind.s,translation:[0,0],angle:ik.upperAngle},
      forearm:{origin:bind.e,translation:sub(ik.elbow,bind.e),angle:ik.foreAngle},
      hand:{origin:bind.w,translation:sub(ik.wrist,bind.w),angle:action.wristAngle},
      pencil:{origin:bind.w,translation:sub(ik.wrist,bind.w),angle:action.wristAngle},
      supportUpperArm:{origin:bind.support.s,translation:[0,0],angle:supportIK.upperAngle},
      supportForearm:{origin:bind.support.e,translation:sub(supportIK.elbow,bind.support.e),angle:supportIK.foreAngle},
      supportHand:{origin:bind.support.w,translation:supportShift,angle:supportAngle},
      supportThumb:fingerBone(bind.support.thumb,side*.045*release),
      supportFingers:fingerBone(bind.support.fingers,-side*.045*release),
    }};
  }
  function inkRows(seconds,stage){
    const t=stage==="writing"?((seconds%CYCLE)+CYCLE)%CYCLE:0;
    const fade=1-smooth((t-WRITE_SECONDS-PAGE_SECONDS*.44)/(PAGE_SECONDS*.26));
    return Array.from({length:LINES},(_,i)=>({fraction:clamp((t-i*LINE_SECONDS)/(.78*LINE_SECONDS)),fade}));
  }
  return {scenes,parts,pose,inkRows,solveArm,LINE_SECONDS,LINES,WRITE_SECONDS,PAGE_SECONDS,CYCLE,rot,add,sub,len};
});
