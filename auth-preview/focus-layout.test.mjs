import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createRequire } from "node:module";
const Nawa=createRequire(import.meta.url)("../medstep-nawa-joints.js");

const rootDir=fileURLToPath(new URL("../",import.meta.url));
const origin="https://medstep-focus.test";
const browserOptions=existsSync("/usr/bin/google-chrome")?{channel:"chrome"}:existsSync("/usr/bin/chromium")?{executablePath:"/usr/bin/chromium"}:{};
const html=(await readFile(join(rootDir,"index.html"),"utf8"))
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")
  .replace('class="app-view active home-minimal"','class="app-view home-minimal"')
  .replace('class="app-view medstep-focus-view"','class="app-view medstep-focus-view active"')
  .replace('</body>', '<script src="/medstep-focus-engine.js"></script><script src="/medstep-nawa-joints.js"></script><script src="/medstep-focus-study-rig.js"></script></body>');
const mime={".css":"text/css",".js":"text/javascript",".png":"image/png",".webp":"image/webp",".jpeg":"image/jpeg",".woff2":"font/woff2",".svg":"image/svg+xml"};
const ext=path=>path.slice(path.lastIndexOf("."));

function overlap(a,b){return Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;}
// Keep archived scene coverage in a fixture with the library lock removed.
const archivedHtml=html.replace(" data-library-only","").replace('id="focusBackgroundButton" hidden','id="focusBackgroundButton"');
test("focus immersive layout has accessible controls, large Nawa and plant space at desktop, tablet and phone widths", {timeout:120_000}, async t=>{
  const browser=await chromium.launch(browserOptions);
  t.after(()=>browser.close());
  for(const viewport of [{width:1366,height:768},{width:1024,height:600},{width:740,height:390},{width:393,height:808},{width:320,height:568}]){
    await t.test(viewport.width+"×"+viewport.height,async()=>{
      const page=await browser.newPage({viewport,reducedMotion:"reduce"});
      try{
        await page.route("**/*",async route=>{
          const url=new URL(route.request().url());
          if(url.origin!==origin)return route.abort();
          if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:archivedHtml});
          const path=resolve(rootDir,"."+decodeURIComponent(url.pathname));
          if(!path.startsWith(resolve(rootDir)+"/")||!mime[ext(path)])return route.abort();
          try{return route.fulfill({contentType:mime[ext(path)],body:await readFile(path)});}catch{return route.abort();}
        });
        // Exercise the fallback used by installed PWAs and mobile browsers.
        await page.addInitScript(()=>{
          Element.prototype.requestFullscreen=()=>Promise.reject(new Error("Native fullscreen unavailable"));
          window.showAppView=name=>{
            document.querySelectorAll(".app-view.active").forEach(view=>view.classList.remove("active"));
            document.getElementById(name+"View")?.classList.add("active");
          };
          window.prepareMedStepChoiceList=()=>{};
          localStorage.setItem("medstep_focus_background","plain");
          localStorage.setItem("medstep_focus_engine_v1",JSON.stringify({phase:"focus",status:"awaiting",remaining:0,remainingMs:0,planned:1500,startedAt:Date.now()-1500000,resumedAt:null,elapsedBeforePause:1500,cycle:1}));
        });
        await page.goto(origin+"/");
        await page.waitForFunction(()=>!!window.MedStepFocus);
        await page.waitForFunction(()=>document.body.classList.contains("focus-active"));
        assert.equal(await page.locator("#mainNavigation").isVisible(),false);
        assert.equal(await page.locator("#medstepGuideToggle").isVisible(),false);
        assert.equal(await page.locator("#focusFab").isVisible(),false);
        assert.equal(await page.locator("#focusOptionsPanel").isVisible(),false);
        assert.equal(await page.locator(".focus-main-controls").isVisible(),false);
        assert.equal(await page.locator("#focusTransitionActions").isVisible(),true);
        assert.equal(await page.locator("#focusView").getAttribute("data-pose"),"rest");
        const dash=await page.locator("#focusArcProgress").evaluate(el=>getComputedStyle(el).strokeDasharray);
        assert.ok(Math.abs(parseFloat(dash)-2*Math.PI*108)<.01,"progress arc uses the actual SVG circumference");

        assert.equal(await page.locator("#focusView").getAttribute("data-plant-stage"),"2");
        const loadedSprites=await page.evaluate(async()=>{
          const paths=["nuwa-reading.webp","nuwa-writing.webp","nuwa-plant-0.webp","nuwa-plant-1.webp","nuwa-plant-2.webp"];
          return Promise.all(paths.map(name=>new Promise(resolve=>{
            const img=new Image();
            img.onload=()=>resolve(img.naturalWidth>0);
            img.onerror=()=>resolve(false);
            img.src="/assets/focus-scenes/"+name;
          })));
        });
        assert.ok(loadedSprites.every(Boolean),"all five original study assets are available");

        await page.waitForFunction(()=>{const img=document.querySelector("#focusCompanion img");return img?.complete&&img.naturalWidth>0;});
        const layout=await page.evaluate(()=>{
          const root=document.getElementById("focusView");
          const box=selector=>{const b=document.querySelector(selector).getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};};
          return {root:box("#focusView"),client:root.clientWidth,scroll:root.scrollWidth,
            title:box("#focusPageTitle"),home:box(".focus-page-heading .page-home-return button"),
            settings:box(".focus-header-actions .focus-icon-button:first-child"),exit:box("#focusFullscreenButton"),
            clock:box(".focus-clock-frame"),nawa:box("#focusCompanion"),image:box("#focusCompanion img"),scene:box(".focus-companion-scene"),plant:box("#focusPlantSlot"),controls:box("#focusTransitionActions")};
        });
        assert.ok(Math.abs(layout.root.width-viewport.width)<=1,"viewport width");
        assert.ok(Math.abs(layout.root.height-viewport.height)<=1,"viewport height");
        assert.ok(layout.scroll<=layout.client+2,"no horizontal overflow");
        assert.ok(!overlap(layout.title,layout.home)&&!overlap(layout.title,layout.settings)&&!overlap(layout.title,layout.exit),"heading controls do not overlap");
        assert.ok(layout.nawa.height>=130&&layout.nawa.width>=110,"large mascot stays visible");
        assert.ok(layout.image.bottom<=layout.scene.bottom+1&&layout.image.top>=layout.scene.top-1,"actual PNG stays inside its dedicated row");
        assert.ok(!overlap(layout.image,layout.controls),"actual image cannot cover the end-of-session actions");
        assert.ok(layout.controls.bottom<=viewport.height+1,"session actions remain in view without scrolling");
        assert.ok(layout.plant.width>=35&&layout.plant.height>=90,"plant space retained");
        assert.ok(!overlap(layout.nawa,layout.clock)&&!overlap(layout.nawa,layout.controls),"mascot does not cover the timer/controls");
        assert.ok(!overlap(layout.plant,layout.clock),"plant cannot cover the timer");
        await page.locator("#focusFullscreenButton").click();
        await page.waitForFunction(()=>document.body.classList.contains("focus-immersive"));
        await page.locator("#focusOptionsButton").click();
        assert.equal(await page.locator("#focusTimerLayout").isVisible(),false);
        assert.equal(await page.locator("#focusOptionsPanel").isVisible(),true);
        await page.locator("#focusBackgroundButton").click();
        await page.locator('#focusBackgroundDialog [data-focus-background="forest"]').click();
        assert.equal(await page.locator("#focusView").getAttribute("data-background"),"forest");
        await page.locator("#focusOptionsPanel [data-focus-action=\"toggle-settings\"]").click();
        await page.locator("#focusSettingsPanel summary").scrollIntoViewIfNeeded();
        // Exit remains visible and actionable while the long settings panel is open.
        const exit=await page.locator("#focusFullscreenButton").boundingBox();
        assert.ok(exit&&exit.y>=-1&&exit.y+exit.height<=viewport.height+1,"sticky exit visible");
        await page.locator("#focusFullscreenButton").click();
        assert.equal(await page.locator("#focusFullscreenButton").getAttribute("aria-pressed"),"false");
        assert.equal(await page.locator("body").evaluate(el=>el.classList.contains("focus-immersive")),false);
        assert.equal(await page.locator("#mainNavigation").isVisible(),false,"leaving native fullscreen keeps focus mode distraction-free");
        await page.locator("#focusOptionsButton").click();
        assert.equal(await page.locator("#focusOptionsPanel").isVisible(),false);
        await page.locator("#focusTransitionActions [data-focus-action=\"start-break\"]").click();
        assert.equal(await page.locator("#focusView").getAttribute("data-status"),"running");
        assert.equal(await page.locator("#focusView").getAttribute("data-pose"),"rest");
        assert.equal(await page.locator("#focusView").getAttribute("data-plant-stage"),"2");
        assert.equal(await page.locator("#focusTransitionActions").isVisible(),false);
        assert.equal(await page.locator(".focus-main-controls").isVisible(),true);
        await page.locator(".focus-primary-button").click();
        assert.equal(await page.locator("#focusView").getAttribute("data-status"),"paused");
        await page.locator("#focusFullscreenButton").click();
        await page.locator(".focus-page-heading .page-home-return button").click();
        await page.waitForFunction(()=>!document.body.classList.contains("focus-immersive"));
        assert.equal(await page.locator("#homeView").evaluate(el=>el.classList.contains("active")),true);
        assert.equal(await page.locator("body").evaluate(el=>el.classList.contains("focus-active")),false);
        assert.equal(await page.locator("#focusFab").isVisible(),true);
      }finally{await page.close();}
    });
  }
});

test("registered study gestures follow Start, pause, resume and background changes", {timeout:120_000}, async t=>{
  const browser=await chromium.launch(browserOptions);
  t.after(()=>browser.close());
  for(const viewport of [{width:1366,height:768},{width:393,height:808},{width:320,height:568},{width:740,height:390}]){
    await t.test(viewport.width+"×"+viewport.height,async()=>{
      const page=await browser.newPage({viewport,reducedMotion:"no-preference"});
      try{
        await page.route("**/*",async route=>{
          const url=new URL(route.request().url());
          if(url.origin!==origin)return route.abort();
          if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:archivedHtml});
          const path=resolve(rootDir,"."+decodeURIComponent(url.pathname));
          if(!path.startsWith(resolve(rootDir)+"/")||!mime[ext(path)])return route.abort();
          try{return route.fulfill({contentType:mime[ext(path)],body:await readFile(path)});}catch{return route.abort();}
        });
        await page.addInitScript(()=>{
          window.prepareMedStepChoiceList=()=>{};
          HTMLCanvasElement.prototype.getContext=()=>null;
        });
        await page.goto(origin+"/");
        const root=page.locator("#focusView"),rig=page.locator(".focus-scene-rig .focus-rig-frame");
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.rigStage==="idle");
        assert.equal(await rig.getAttribute("data-rig-asset"),"idle");
        await page.evaluate(async()=>{const image=new Image();image.src="/assets/focus-scenes/rig-mountains-plate.webp";await image.decode();});
        const rest=await rig.screenshot();
        await page.waitForTimeout(350);
        assert.ok(rest.equals(await rig.screenshot()),"character stays completely still before Start");
        // Preload the atlas, then prove each phase advances with the actual timer.
        await page.evaluate(async()=>{
          for(const phase of ["parts","head","page"]){const img=new Image();img.src="/assets/focus-scenes/joint-nawa-mountains-"+phase+".webp?v=20261223-joints-v12";await img.decode();}
        });
        await page.locator(".focus-primary-button").click();
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.rigStage==="preparing"&&document.querySelector(".focus-scene-rig .focus-rig-frame")?.dataset.rigAsset==="intro");
        await page.waitForTimeout(850);
        const opening=await rig.screenshot();
        assert.ok(!opening.equals(rest),"head and writing arm actually change pixels");
        if(viewport.width===1366){
          await page.locator(".focus-primary-button").click();
          await page.waitForTimeout(100);
          const introFrame=await rig.getAttribute("data-rig-frame");
          await page.waitForTimeout(300);
          assert.equal(await rig.getAttribute("data-rig-frame"),introFrame,"pause freezes the preparation pose");
          await page.locator(".focus-primary-button").click();
        }
        
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.rigStage==="writing"&&document.querySelector(".focus-scene-rig .focus-rig-frame")?.dataset.rigAsset==="loop");
        for(const name of ["study","forest","mountains","coast"]){
          await page.evaluate(name=>window.MedStepFocus.setBackground(name),name);
          await page.waitForFunction(name=>document.querySelector(".focus-scene-rig .focus-rig-frame")?.dataset.rigKind===name&&document.querySelector(".focus-scene-rig [data-nawa-part=hand]")?.style.backgroundImage.includes("joint-nawa-"+name+"-parts.webp"),name);
          assert.equal(await rig.locator("[data-nawa-part]").count(),Nawa.parts.length+3,"all body, face and paper layers are separate");
          assert.equal(await rig.locator('[data-nawa-part="stethoscope"]').evaluate(el=>el.style.transform),"","stethoscope never inherits writing-arm motion");
          assert.equal(await root.getAttribute("data-scene-layout"),"integrated");
          assert.equal(await page.locator(".focus-companion-scene").isVisible(),false);
          const imageSize=await page.evaluate(async name=>{const image=new Image();image.src="/assets/focus-scenes/"+(name==="study"?"wide-study-medical.webp":"wide-"+name+".webp");await image.decode();return [image.naturalWidth,image.naturalHeight];},name);
          assert.deepEqual(imageSize,[1672,941],"full HD scene includes its own seating pose");
          assert.ok(await page.locator(".focus-scene-composition").evaluate((el,name)=>getComputedStyle(el).backgroundImage.includes(name==="study"?"wide-study-medical.webp":"wide-"+name+".webp"),name),"rendered scene uses the correct integrated artwork");
          assert.equal(await rig.evaluate(el=>el.style.backgroundImage),"none","no independent chair/desk is overlaid");
          const geometry=await page.evaluate(()=>{
            const b=s=>{const q=document.querySelector(s).getBoundingClientRect();return {x:q.x,y:q.y,right:q.right,bottom:q.bottom,width:q.width,height:q.height}};
            const r=document.getElementById("focusView");
            return {stage:b(".focus-scene-composition"),rig:b(".focus-scene-rig"),controls:b(".focus-main-controls"),scroll:r.scrollWidth,client:r.clientWidth};
          });
          assert.ok(geometry.stage.x<=1&&geometry.stage.right>=viewport.width-1&&geometry.stage.y<=1&&geometry.stage.bottom>=viewport.height-1);
          assert.ok(geometry.controls.bottom<=viewport.height+1&&geometry.controls.y>=0);
          assert.ok(geometry.scroll<=geometry.client+2);
          assert.ok(geometry.rig.height<=viewport.height*.47,"seated figure remains in proportion to environment");
          assert.ok(geometry.rig.x>=-1&&geometry.rig.right<=viewport.width+1&&geometry.rig.y>=0&&geometry.rig.bottom<=viewport.height+1,"full character stays inside viewport");
          const pos=await rig.getAttribute("data-rig-frame");
          await page.waitForFunction(f=>document.querySelector(".focus-scene-rig .focus-rig-frame")?.dataset.rigFrame!==f,pos,{timeout:4000});
          assert.notEqual(await rig.getAttribute("data-rig-frame"),pos,"photo-referenced limb frames progress even with canvas disabled");
          if(viewport.width===1366||viewport.width===393){
            const first=await rig.screenshot();let changed=false;
            for(let i=0;i<3&&!changed;i++){await page.waitForTimeout(370);changed=!first.equals(await rig.screenshot());}
            assert.ok(changed,name+" shows actual movement on screen");
          }
        }
        if(viewport.width===1366){
          await page.waitForFunction(()=>{const el=document.querySelector(".focus-scene-rig .focus-rig-frame");const p=Number(el?.dataset.nawaPage);return p>.18&&p<.70;},null,{timeout:16000});
          assert.equal(await rig.locator('[data-nawa-part="notebookPage"]').evaluate(el=>el.style.visibility),"visible","page is projected during real timer time");
          assert.equal(await rig.getAttribute("data-nawa-pen-contact"),"false","writing pen lifts during the page turn");
          assert.equal(await rig.locator('[data-nawa-part="stethoscope"]').evaluate(el=>el.style.transform),"");
        }
        await page.locator(".focus-primary-button").click();
        assert.equal(await root.getAttribute("data-status"),"paused");
        await page.waitForTimeout(120);
        const frozen=await rig.getAttribute("data-rig-frame"),frozenPixels=await rig.screenshot();
        await page.waitForTimeout(600);
        assert.equal(await rig.getAttribute("data-rig-frame"),frozen);
        assert.ok(frozenPixels.equals(await rig.screenshot()),"pausing freezes the exact photo-referenced pose");
        await page.locator(".focus-primary-button").click();
        await page.waitForFunction(f=>document.querySelector(".focus-scene-rig .focus-rig-frame")?.dataset.rigFrame!==f,frozen);
        await page.locator("#focusOptionsButton").click();
        const settingsFrame=await rig.getAttribute("data-rig-frame");
        await page.waitForTimeout(350);
        assert.equal(await rig.getAttribute("data-rig-frame"),settingsFrame,"settings freeze the character");
        await page.locator("#focusOptionsButton").click();
        await page.emulateMedia({reducedMotion:"reduce"});
        await page.waitForFunction(()=>document.querySelector("#focusView").dataset.motion==="false"&&document.querySelector("#focusView").dataset.rigStage==="still");
        assert.equal(await rig.getAttribute("data-rig-asset"),"still");
        assert.equal(await page.locator("#focusEnableMotion").isVisible(),true);
        await page.locator("#focusEnableMotion").click();
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.rigStage==="writing");
        assert.equal(await root.getAttribute("data-motion"),"true");
        // Both classic backgrounds now use the same joint-driven character,
        // not the older image-distorting Canvas renderer.
        await page.evaluate(()=>window.MedStepFocus.setBackground("plain"));
        const classic=page.locator(".focus-classic-rig");
        await page.waitForFunction(()=>document.querySelector(".focus-classic-rig")?.dataset.rigAsset==="loop");
        assert.equal(await classic.isVisible(),true);
        const c=await classic.getAttribute("data-rig-frame");await page.waitForTimeout(300);
        assert.notEqual(await classic.getAttribute("data-rig-frame"),c);
      }finally{await page.close();}
    });
  }
});

test("the visible full circle drains with the clock, freezes at pause, and is empty at zero",{timeout:60_000},async t=>{
  const browser=await chromium.launch(browserOptions);t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1024,height:700},reducedMotion:"reduce"});
  t.after(()=>page.close());
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:html});
    const file=resolve(rootDir,"."+decodeURIComponent(url.pathname));
    if(!file.startsWith(resolve(rootDir)+"/")||!mime[ext(file)])return route.abort();
    try{return route.fulfill({contentType:mime[ext(file)],body:await readFile(file)});}catch{return route.abort();}
  });
  await page.route("**/three-studio.js*",route=>route.abort());
  await page.addInitScript(()=>{
    localStorage.setItem("medstep_focus_background","study");
    localStorage.setItem("medstep_focus_settings_v1",JSON.stringify({focusMinutes:1,shortBreakMinutes:1,cycleCount:4,sound:false,motion:false}));
    window.medStepAlert=()=>{};
  });
  await page.clock.install();
  await page.goto(origin+"/");
  const arc=page.locator("#focusArcProgress"),frame=page.locator(".focus-clock-frame");
  await page.locator(".focus-primary-button").click();
  const dash=()=>arc.evaluate(el=>parseFloat(getComputedStyle(el).strokeDashoffset));
  const length=2*Math.PI*108;
  const expected=()=>page.evaluate(()=>{
    const s=window.MedStepFocus.getState();
    return 2*Math.PI*108*(1-Math.max(0,(s.status==="running"?s.deadlineAt-Date.now():s.remainingMs)/(s.planned*1000)));
  });
  assert.ok(await dash()<1,"start full");
  const full=await frame.screenshot();
  await page.clock.fastForward(15100);
  await page.waitForFunction(()=>parseFloat(getComputedStyle(document.getElementById("focusArcProgress")).strokeDashoffset)>160);
  const quarter=await dash(), quarterExpected=await expected();
  assert.ok(quarter>length*.23&&quarter<length*.30,"the ring is near one-quarter drained");
  assert.ok(Math.abs(quarter-quarterExpected)<length/60+2,"SVG render follows the real deadline");
  assert.ok(!full.equals(await frame.screenshot()),"the rendered ring and number differ at quarter elapsed");
  await page.locator(".focus-primary-button").click();
  const paused=await dash();
  await page.clock.fastForward(10000);
  assert.equal(await dash(),paused);
  await page.locator(".focus-primary-button").click();
  await page.clock.fastForward(15100);
  const half=await dash(), halfExpected=await expected();
  assert.ok(half>length*.47&&half<length*.57,"the ring is near half drained");
  assert.ok(Math.abs(half-halfExpected)<length/60+2,"SVG and deadline agree after resuming");
  await page.clock.fastForward(31000);
  assert.equal(await arc.evaluate(el=>getComputedStyle(el).opacity),"0");
  assert.ok(Math.abs(await dash()-length)<.05);
});

test("five bind poses have fixed bone lengths, independent wrist rotation and three real writing rows",()=>{
  for(const [name,b] of Object.entries(Nawa.scenes)){
    const begin=Nawa.pose(name,.02),end=Nawa.pose(name,2.40),next=Nawa.pose(name,3.22),third=Nawa.pose(name,6.42);
    assert.ok(end.tip[0]-begin.tip[0]>b.span*.65,name+" pen travels along an entire row");
    assert.ok(next.tip[0]<end.tip[0]-b.span*.5,name+" pen returns to start");
    assert.ok(next.tip[1]-begin.tip[1]>b.step*.6,name+" second row is lower");
    assert.ok(third.tip[1]-next.tip[1]>b.step*.6,name+" third row is lower");
    assert.equal(Nawa.pose(name,2.8).contact,false,name+" pen lifts at the end of the row");
    assert.equal(Nawa.pose(name,.2).contact,true);
    assert.ok(Nawa.pose(name,1,"preparing").pitch>Nawa.pose(name,0,"idle").pitch);
    const turn=Nawa.pose(name,Nawa.WRITE_SECONDS+Nawa.PAGE_SECONDS*.33);
    assert.notDeepEqual(turn.bones.supportHand.translation,[0,0],"support hand reaches for page");
    assert.notEqual(turn.bones.supportThumb.angle,turn.bones.supportFingers.angle,"thumb/fingers have independent joints");
    for(let t=0;t<Nawa.CYCLE;t+=.07){
      const p=Nawa.pose(name,t),{upperArm,forearm,hand,pencil}=p.bones;
      const elbow=Nawa.add(b.e,forearm.translation),wrist=Nawa.add(b.w,hand.translation);
      assert.ok(Math.abs(Nawa.len(Nawa.sub(elbow,b.s))-Nawa.len(Nawa.sub(b.e,b.s)))<.001,name+" fixed upper arm length");
      assert.ok(Math.abs(Nawa.len(Nawa.sub(wrist,elbow))-Nawa.len(Nawa.sub(b.w,b.e)))<.001,name+" fixed forearm length");
      assert.deepEqual(pencil,hand,name+" pen is linked rigidly to grip");
      assert.ok(!("stethoscope" in p.bones),"accessory explicitly excluded from animated joints");
      const se=Nawa.add(b.support.e,p.bones.supportForearm.translation),sw=Nawa.add(b.support.w,p.bones.supportHand.translation);
      assert.ok(Math.abs(Nawa.len(Nawa.sub(se,b.support.s))-Nawa.len(Nawa.sub(b.support.e,b.support.s)))<.001);
      assert.ok(Math.abs(Nawa.len(Nawa.sub(sw,se))-Nawa.len(Nawa.sub(b.support.w,b.support.e)))<.001);
      if(t>Nawa.WRITE_SECONDS){assert.ok(p.pageProgress>0);assert.equal(p.contact,false);}
      else assert.equal(p.pageProgress,0);
      assert.deepEqual(upperArm.translation,[0,0],name+" shoulder stays anchored to fixed torso");
    }
  }
});

test("individual part and face atlases use the exact bind-pose dimensions",{timeout:60_000},async t=>{
  const browser=await chromium.launch(browserOptions);t.after(()=>browser.close());
  const page=await browser.newPage();t.after(()=>page.close());
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Joint layer check</title>"});
    const file=resolve(rootDir,"."+decodeURIComponent(url.pathname));
    if(!file.startsWith(resolve(rootDir)+"/")||!mime[ext(file)])return route.abort();
    try{return route.fulfill({contentType:mime[ext(file)],body:await readFile(file)});}catch{return route.abort();}
  });
  await page.goto(origin+"/");
  for(const [name,s] of Object.entries(Nawa.scenes)){
    const r=await page.evaluate(async name=>{
      const load=async suffix=>{const img=new Image();img.src="/assets/focus-scenes/joint-nawa-"+name+"-"+suffix+".webp";await img.decode();return img;};
      const p=await load("parts"),f=await load("head"),paper=await load("page");
      const c=document.createElement("canvas");c.width=p.naturalWidth;c.height=p.naturalHeight;const ctx=c.getContext("2d");ctx.drawImage(p,0,0);
      const cellWidth=c.width/11;let counts=[];
      for(let i=1;i<11;i++){const d=ctx.getImageData(i*cellWidth,0,cellWidth,c.height).data;let opaque=0,transparent=0;for(let k=3;k<d.length;k+=4){if(d[k]>220)opaque++;if(d[k]===0)transparent++;}counts.push({opaque,transparent});}
      const shoulder=ctx.getImageData(cellWidth+25,130,60,32).data;
      const fixed=shoulder.every((value,i)=>i%4!==3||value===0);
      return {fixed,parts:[p.naturalWidth,p.naturalHeight],head:[f.naturalWidth,f.naturalHeight],page:[paper.naturalWidth,paper.naturalHeight],counts};
    },name);
    if(name==="study")assert.ok(r.fixed,"library shoulder cap stays on the fixed coat");
    assert.deepEqual(r.parts,[s.crop[2]*Nawa.parts.length,s.crop[3]]);
    assert.deepEqual(r.head,[s.headBox[2]*13,s.headBox[3]*10]);
    assert.deepEqual(r.page,[s.crop[2]*8,s.crop[3]*6]);
    assert.ok(r.counts.every(c=>c.opaque>10&&c.transparent>100),name+" each bone has its own nonempty transparent artwork");
  }
});

test("opening sheet precedes pen contact and ink resets with the next sheet",()=>{
 for(const scene of Object.keys(Nawa.scenes)){
  const mid=Nawa.pose(scene,.9,"preparing");
  assert.ok(mid.pageProgress>.45&&mid.pageProgress<.55);
  assert.equal(mid.contact,false);
  assert.deepEqual(Nawa.pose(scene,2.25,"preparing").tip,Nawa.pose(scene,0).tip);
 }
 assert.ok(Nawa.inkRows(.9,"preparing").every(r=>!r.fraction));
 assert.deepEqual(Nawa.inkRows(3,"writing").map(r=>r.fraction),[1,0,0]);
 assert.ok(Nawa.inkRows(Nawa.CYCLE-.1,"writing").every(r=>!r.fade));
 assert.ok(Nawa.inkRows(Nawa.CYCLE,"writing").every(r=>!r.fraction));
});

test("Studio shows only the current model preview on browsers without WebGL", {timeout:30000},async t=>{
  const browser=await chromium.launch(browserOptions);t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1024,height:700},reducedMotion:"no-preference"});
  t.after(()=>page.close());
  const requested=[];page.on("request",request=>requested.push(request.url()));
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin||url.pathname==="/three-studio.js")return route.abort();
    if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:html});
    const file=resolve(rootDir,"."+decodeURIComponent(url.pathname));
    if(!file.startsWith(resolve(rootDir)+"/")||!mime[ext(file)])return route.abort();
    try{return route.fulfill({contentType:mime[ext(file)],body:await readFile(file)});}catch{return route.abort();}
  });
  await page.addInitScript(()=>{localStorage.setItem("medstep_focus_background","forest");window.prepareMedStepChoiceList=()=>{};});
  await page.goto(origin+"/");
  const pose=page.locator(".studio-pose");
  await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.rigReady==="true");
  for(const viewport of [{width:1366,height:768},{width:740,height:390},{width:393,height:808},{width:320,height:568}]){
    await page.setViewportSize(viewport);
    const kind=viewport.width/viewport.height<=.8?"portrait":"wide";
    await page.waitForFunction(kind=>getComputedStyle(document.querySelector(".studio-pose")).backgroundImage.includes("nawa-live-"+kind+"-0.webp"),kind);
    const reachable=await page.locator(".focus-primary-button").evaluate(el=>{
      const b=el.getBoundingClientRect(),target=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
      return el.contains(target);
    });
    assert.equal(reachable,true,"the full-view artwork never intercepts the timer controls");
  }
  await page.locator(".focus-primary-button").click();
  await page.waitForFunction(()=>document.querySelector("#focusView").dataset.rigStage==="still");
  const oldTime=await page.evaluate(()=>MedStepFocus.getState().deadlineAt);
  assert.ok(oldTime>Date.now());
  assert.equal(await pose.getAttribute("data-frame"),"0");
  await page.locator(".focus-primary-button").click();
  assert.equal(await page.evaluate(()=>MedStepFocus.getState().status),"paused");
  await page.locator(".focus-primary-button").click();
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.waitForFunction(()=>document.querySelector("#focusView").dataset.rigStage==="still");
  const deadline=await page.evaluate(()=>window.MedStepFocus.getState().deadlineAt);
  await page.evaluate(()=>window.MedStepFocus.setBackground("forest"));
  assert.equal(await page.locator("#focusView").getAttribute("data-background"),"studio");
  assert.equal(await page.locator("#focusBackgroundButton").isVisible(),false);
  assert.equal(await page.evaluate(()=>window.MedStepFocus.getState().deadlineAt),deadline);
  assert.equal(await pose.isVisible(),true);
  assert.equal(requested.some(url=>/nawa-studio-(?:idle|[0-6])\.webp/.test(url)),false,"obsolete studio artwork is never downloaded");
});

test("completed study appears in the main statistics, and Nawa only loads on demand", {timeout:30000}, async t=>{
  const browser=await chromium.launch(browserOptions);t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:820},reducedMotion:"reduce"});
  t.after(()=>page.close());
  const requested=[];
  page.on("request",r=>requested.push(r.url()));
  const homeHtml=html.replace('class="app-view home-minimal"','class="app-view active home-minimal"').replace('class="app-view medstep-focus-view active"','class="app-view medstep-focus-view"');
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin||url.pathname==="/three-studio.js")return route.abort();
    if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:homeHtml});
    const path=resolve(rootDir,"."+decodeURIComponent(url.pathname));
    if(!path.startsWith(resolve(rootDir)+"/")||!mime[ext(path)])return route.abort();
    try{return route.fulfill({contentType:mime[ext(path)],body:await readFile(path)});}catch{return route.abort();}
  });
  await page.addInitScript(()=>{
    const real=Date.now.bind(Date);window.focusTestOffset=0;Date.now=()=>real()+window.focusTestOffset;
    window.showAppView=name=>{
      document.querySelectorAll(".app-view.active").forEach(el=>el.classList.remove("active"));
      document.getElementById(name+"View")?.classList.add("active");
    };
    window.prepareMedStepChoiceList=()=>{};
    localStorage.setItem("medstep_focus_settings_v1",JSON.stringify({focusMinutes:1,sound:false}));
  });
  await page.goto(origin+"/");
  await page.waitForFunction(()=>!!window.MedStepFocus);
  assert.equal(requested.some(url=>url.includes("three-studio.js")||url.includes("nawa-live.js")),false);
  await page.evaluate(()=>showAppView("focus"));
  await page.waitForFunction(()=>document.querySelector(".studio-pose")?.dataset.frame==="0");
  await page.locator(".focus-primary-button").click();
  await page.evaluate(()=>{window.focusTestOffset+=61000;document.dispatchEvent(new Event("visibilitychange"));});
  await page.waitForFunction(()=>MedStepFocus.getState().status==="awaiting");
  assert.equal(await page.evaluate(()=>MedStepFocus.getSessions().length),1);
  assert.equal(await page.locator("#focusView").getAttribute("data-plant-progress"),"0.04");
  await page.evaluate(()=>showAppView("stats"));
  assert.equal(await page.locator("#analyticsFocusToday").textContent(),"01:00");
  assert.equal(await page.locator("#analyticsFocusWeek").textContent(),"01:00");
  assert.equal(await page.locator("#analyticsFocusCount").textContent(),"1");
  assert.equal(await page.locator(".focus-week-day").count(),7);
});


test("Nawa mascot only catches its silhouette and yields to window controls", {timeout:30000},async t=>{
  const browser=await chromium.launch(browserOptions);t.after(()=>browser.close());
  const raw=await readFile(join(rootDir,"index.html"),"utf8");
  const mascot=raw.slice(raw.indexOf('<div class="medstep-guide-root"'),raw.indexOf('<script src="medstep-site-guide.js'));
  const fixture='<!doctype html><html dir="rtl"><head><link rel="stylesheet" href="/style.css"></head><body><div class="app-view active" id="homeView"></div>'+mascot+'<script src="/medstep-site-guide.js"></script></body></html>';
  for(const viewport of [{width:1280,height:720},{width:390,height:820}]){
    const page=await browser.newPage({viewport,reducedMotion:"reduce"});
    try{
      await page.route("**/*",async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:fixture});
        const file=resolve(rootDir,"."+decodeURIComponent(url.pathname));
        if(!file.startsWith(resolve(rootDir)+"/")||!mime[ext(file)])return route.abort();
        try{return route.fulfill({contentType:mime[ext(file)],body:await readFile(file)});}catch{return route.abort();}
      });
      await page.addInitScript(()=>{window.opens=0;window.openMedStepAI=()=>window.opens++;sessionStorage.setItem("medstep_nuwa_hint_seen_homeView","1");});
      await page.goto(origin+"/");
      const root=page.locator("#medstepSiteGuide"),button=page.locator("#medstepGuideToggle");
      await page.waitForFunction(()=>document.querySelector("#medstepSiteGuide").style.getPropertyValue("--nawa-lift")==="0px");
      const base=await root.boundingBox();
      const x=Math.floor(base.width*.60),y=Math.floor(base.y+base.height*.55);
      await page.evaluate(({x,y})=>{
        const b=document.createElement("button");b.id="nearMascot";b.textContent="Nearby";b.style.cssText="position:fixed;z-index:1000;left:"+(x-9)+"px;top:"+(y-10)+"px;width:18px;height:20px;padding:0";
        window.nearClicks=0;b.onclick=()=>window.nearClicks++;document.body.append(b);
      },{x,y});
      await page.mouse.click(x,y);
      assert.deepEqual(await page.evaluate(()=>[window.nearClicks,window.opens]),[1,0],"transparent area leaves the nearby button clickable");
      await page.mouse.click(Math.floor(base.width*.2),Math.floor(base.y+base.height*.25));
      assert.equal(await page.evaluate(()=>window.opens),1,"visible face opens Nawa");
      assert.equal(await button.evaluate(el=>getComputedStyle(el).outlineStyle),"none","mouse focus never draws a square");
      await page.evaluate(base=>{
        const panel=document.createElement("section");panel.id="testWindow";panel.setAttribute("role","dialog");
        panel.style.cssText="position:fixed;z-index:1100;inset:0;pointer-events:none";
        const b=document.createElement("button");b.id="windowControl";b.textContent="×";b.style.cssText="position:absolute;pointer-events:auto;left:3px;top:"+(base.y+base.height*.7)+"px;width:35px;height:32px;padding:0";
        window.windowClicks=0;b.onclick=()=>window.windowClicks++;panel.append(b);document.body.append(panel);
      },base);
      await page.waitForFunction(()=>parseFloat(document.querySelector("#medstepSiteGuide").style.getPropertyValue("--nawa-lift"))>0);
      const raised=await root.boundingBox();assert.ok(raised.y<base.y);
      await page.locator("#windowControl").click();assert.equal(await page.evaluate(()=>window.windowClicks),1);
      await page.evaluate(()=>document.querySelector("#testWindow").remove());
      await page.waitForFunction(()=>document.querySelector("#medstepSiteGuide").style.getPropertyValue("--nawa-lift")==="0px");
      assert.ok(Math.abs((await root.boundingBox()).y-base.y)<1);
    }finally{await page.close();}
  }
});
