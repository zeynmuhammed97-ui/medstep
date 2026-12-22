import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const rootDir=fileURLToPath(new URL("../",import.meta.url));
const origin="https://medstep-focus.test";
const browserOptions=existsSync("/usr/bin/google-chrome")?{channel:"chrome"}:existsSync("/usr/bin/chromium")?{executablePath:"/usr/bin/chromium"}:{};
const html=(await readFile(join(rootDir,"index.html"),"utf8"))
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")
  .replace('class="app-view active home-minimal"','class="app-view home-minimal"')
  .replace('class="app-view medstep-focus-view"','class="app-view medstep-focus-view active"')
  .replace('</body>', '<script src="/medstep-focus-engine.js"></script><script src="/medstep-focus-study-rig.js"></script></body>');
const mime={".css":"text/css",".js":"text/javascript",".png":"image/png",".webp":"image/webp",".jpeg":"image/jpeg",".woff2":"font/woff2",".svg":"image/svg+xml"};
const ext=path=>path.slice(path.lastIndexOf("."));

function overlap(a,b){return Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;}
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
          if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:html});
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
          if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:html});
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
        assert.ok(rest.equals(await rig.screenshot()),"closed notebook and character stay completely still before Start");
        // Preload the atlas, then prove each phase advances with the actual timer.
        await page.evaluate(async()=>{
          for(const phase of ["intro","loop"]){const img=new Image();img.src="/assets/focus-scenes/scene-nawa-mountains-"+phase+".webp?v=20261223-integrated-v7";await img.decode();}
        });
        await page.locator(".focus-primary-button").click();
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.rigStage==="opening"&&document.querySelector(".focus-scene-rig .focus-rig-frame")?.dataset.rigAsset==="intro");
        await page.waitForTimeout(850);
        const opening=await rig.screenshot();
        assert.ok(!opening.equals(rest),"head and writing arm actually change pixels");
        if(viewport.width===1366){
          await page.locator(".focus-primary-button").click();
          await page.waitForTimeout(100);
          const introFrame=await rig.getAttribute("data-rig-frame");
          await page.waitForTimeout(300);
          assert.equal(await rig.getAttribute("data-rig-frame"),introFrame,"pause freezes the notebook mid-opening");
          await page.locator(".focus-primary-button").click();
        }
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.rigStage==="grabbing");
        const grab=await rig.screenshot();
        assert.ok(!grab.equals(opening),"preparation gesture progresses before writing");
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.rigStage==="writing"&&document.querySelector(".focus-scene-rig .focus-rig-frame")?.dataset.rigAsset==="loop");
        for(const name of ["study","forest","mountains","coast"]){
          await page.evaluate(name=>window.MedStepFocus.setBackground(name),name);
          await page.waitForFunction(name=>document.querySelector(".focus-scene-rig .focus-rig-upper")?.style.backgroundImage.includes("scene-nawa-"+name+"-loop.webp"),name);
          assert.equal(await root.getAttribute("data-scene-layout"),"integrated");
          assert.equal(await page.locator(".focus-companion-scene").isVisible(),false);
          const imageSize=await page.evaluate(async name=>{const image=new Image();image.src="/assets/focus-scenes/wide-"+name+".webp";await image.decode();return [image.naturalWidth,image.naturalHeight];},name);
          assert.deepEqual(imageSize,[1672,941],"full HD scene includes its own seating pose");
          assert.ok(await page.locator(".focus-scene-composition").evaluate((el,name)=>getComputedStyle(el).backgroundImage.includes("wide-"+name+".webp"),name),"rendered scene uses the correct integrated artwork");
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

test("all four scenic writing loops move both ends of the pen together and keep the scenery unmodified",{timeout:60_000},async t=>{
  const browser=await chromium.launch(browserOptions);t.after(()=>browser.close());
  const page=await browser.newPage();t.after(()=>page.close());
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Motion pixel check</title>"});
    const file=resolve(rootDir,"."+decodeURIComponent(url.pathname));
    if(!file.startsWith(resolve(rootDir)+"/")||!mime[ext(file)])return route.abort();
    try{return route.fulfill({contentType:mime[ext(file)],body:await readFile(file)});}catch{return route.abort();}
  });
  await page.goto(origin+"/");
  const results=await page.evaluate(async()=>{
    const locales={study:[346,465,220,278,82,190,111,232],forest:[345,450,230,295,65,204,105,256],mountains:[316,475,210,270,61,183,89,223],coast:[335,482,205,265,57,182,87,222]};
    const results=[];
    for(const [name,[x,y,w,h,ex,ey,tx,ty]] of Object.entries(locales)){
      const load=async file=>{const img=new Image();img.src="/assets/focus-scenes/"+file;await img.decode();return img;};
      const [scene,atlas]=await Promise.all([load("wide-"+name+".webp"),load("scene-nawa-"+name+"-loop.webp")]);
      const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
      const c=canvas.getContext("2d",{willReadFrequently:true});
      const snapshot=frame=>{c.clearRect(0,0,w,h);c.drawImage(scene,x,y,w,h,0,0,w,h);if(frame!==null)c.drawImage(atlas,frame%6*w,Math.floor(frame/6)*h,w,h,0,0,w,h);return c.getImageData(0,0,w,h).data;};
      const base=snapshot(null),a=snapshot(4),b=snapshot(13);
      function correlate(other,cx,cy){
        let best={score:Infinity,dx:0,dy:0};
        for(let dy=-10;dy<=10;dy++)for(let dx=-12;dx<=12;dx++){
          let score=0;
          for(let yy=-3;yy<=3;yy++)for(let xx=-3;xx<=3;xx++)for(let k=0;k<3;k++){
            const q=base[4*((cy+yy)*w+cx+xx)+k]-other[4*((cy+yy+dy)*w+cx+xx+dx)+k];score+=q*q;
          }
          if(score<best.score)best={score,dx,dy};
        }
        return best.dx;
      }
      // A completely static background strip on the top and bottom of every
      // animation crop must match the original photograph pixel for pixel.
      let unchanged=true;
      for(const data of [a,b])for(let yy of [0,1,h-2,h-1])for(let xx=0;xx<w;xx++)for(let k=0;k<4;k++)if(data[4*(yy*w+xx)+k]!==base[4*(yy*w+xx)+k])unchanged=false;
      results.push({name,eraser:[correlate(a,ex,ey),correlate(b,ex,ey)],tip:[correlate(a,tx,ty),correlate(b,tx,ty)],unchanged});
    }
    return results;
  });
  for(const r of results){
    assert.ok(r.eraser[0]-r.eraser[1]>=7,r.name+" eraser travels");
    assert.ok(r.tip[0]-r.tip[1]>=7,r.name+" pencil tip travels");
    assert.ok(r.eraser.every((x,i)=>Math.abs(x-r.tip[i])<=2),r.name+" pencil translates together with the grip");
    assert.ok(r.unchanged,r.name+" background stays static");
  }
});
