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
  .replace('</body>', '<script src="/medstep-focus-engine.js"></script><script src="/medstep-focus-companion-motion.js"></script></body>');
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
        assert.equal(dash,"100px, 100px","progress arc always has a visible fixed dash");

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

test("Nawa has real animated frames, switches to writing, and freezes when the session pauses", {timeout:90_000}, async t=>{
  const browser=await chromium.launch({
    ...(existsSync("/usr/bin/google-chrome")?{channel:"chrome"}:{}),
    args:["--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]
  });
  t.after(()=>browser.close());
  for(const viewport of [{width:1366,height:768},{width:393,height:808}]){
    await t.test(viewport.width+" animated pixels",async()=>{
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
        await page.addInitScript(({software})=>{
          if(software){
            const original=HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext=function(type,...options){return type==="webgl"?null:original.call(this,type,...options);};
          }
          window.prepareMedStepChoiceList=()=>{};
          window.showAppView=name=>{
            document.querySelectorAll(".app-view.active").forEach(view=>view.classList.remove("active"));
            document.getElementById(name+"View")?.classList.add("active");
          };
          // Begin directly in the reading part of an active focus session.
          const now=Date.now();
          localStorage.setItem("medstep_focus_background","plain");
          localStorage.setItem("medstep_focus_engine_v1",JSON.stringify({
            phase:"focus",status:"running",planned:300,remaining:284,remainingMs:284000,
            startedAt:now-16000,resumedAt:now,deadlineAt:now+284000,elapsedBeforePause:16000,cycle:1
          }));
        },{software:viewport.width<600});
        await page.goto(origin+"/");
        const root=page.locator("#focusView"),canvas=page.locator("#focusCompanionMotion");
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.companionAnimated==="true",null,{timeout:15000});
        const pixels=()=>canvas.evaluate(el=>el.toDataURL());
        const first=await pixels();
        assert.ok(first.startsWith("data:image/png;base64,")&&first.length>10000,"actual nonempty mascot image drawn");
        await page.waitForTimeout(470);
        assert.notEqual(await pixels(),first,"frames change while Nawa studies");
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.pose==="writing",null,{timeout:15000});
        await page.waitForTimeout(750);
        const writing=await pixels();
        await page.waitForTimeout(460);
        assert.notEqual(await pixels(),writing,"writing pose continues moving");
        await page.locator(".focus-primary-button").click();
        assert.equal(await root.getAttribute("data-status"),"paused");
        await page.waitForTimeout(150);
        const frozen=await pixels();
        await page.waitForTimeout(500);
        assert.equal(await pixels(),frozen,"paused session has no further animation");
        await page.locator(".focus-primary-button").click();
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.companionAnimated==="true");
        // GPU-backed Chromium on CI may take longer than one frame to draw
        // after a paused context resumes. Require a different actual frame,
        // rather than assuming a fixed 250 ms render budget.
        await page.waitForFunction(previous=>document.getElementById("focusCompanionMotion").toDataURL()!==previous,frozen,{timeout:4000});
        assert.ok((await pixels())!==frozen,"resuming restarts the same companion");
        await page.locator("#focusOptionsButton").click();
        assert.equal(await root.getAttribute("data-companion-animated"),null,"opening settings stops and hides rendered animation");
        await page.locator("#focusOptionsButton").click();
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.companionAnimated==="true");
        await page.emulateMedia({reducedMotion:"reduce"});
        await page.waitForFunction(()=>document.querySelector("#focusView")?.dataset.motion==="false");
        assert.equal(await root.getAttribute("data-companion-animated"),null,"system reduced-motion stops the renderer");
      }finally{await page.close();}
    });
  }
});

test("wide native-HD scenes visibly animate static sprite frames without canvas or animated image playback", {timeout:120_000}, async t=>{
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
        await page.waitForFunction(()=>!!window.MedStepFocus);
        const root=page.locator("#focusView"),patch=page.locator(".focus-scene-motion");
        assert.equal(await patch.evaluate(el=>getComputedStyle(el).animationName),"focusNawaStudyFrames","entry previews motion even before Start is pressed");
        await page.locator(".focus-primary-button").click();
        for(const name of ["study","forest","mountains","coast"]){
          await page.evaluate(name=>window.MedStepFocus.setBackground(name),name);
          assert.equal(await root.getAttribute("data-scene-layout"),"integrated");
          assert.equal(await page.locator(".focus-companion-scene").isVisible(),false);
          assert.match(await patch.evaluate(el=>getComputedStyle(el).backgroundImage),new RegExp("wide-"+name+"-frames.webp"));
          const dimensions=await page.evaluate(async name=>{
            const values=[];for(const suffix of ["","-frames"]){const image=new Image();image.src="/assets/focus-scenes/wide-"+name+suffix+".webp";await image.decode();values.push([image.naturalWidth,image.naturalHeight]);}return values;
          },name);
          assert.deepEqual(dimensions[0],[1672,941],"full native image, not a thumbnail");
          assert.ok(dimensions[1][0]>=1200&&dimensions[1][1]>=1300,"static sprite atlas loaded");
          const geometry=await page.evaluate(()=>{
            const b=s=>{const q=document.querySelector(s).getBoundingClientRect();return {x:q.x,y:q.y,right:q.right,bottom:q.bottom,width:q.width,height:q.height}};
            const r=document.getElementById("focusView");
            return {stage:b(".focus-scene-composition"),art:b(".focus-scene-artwork"),patch:b(".focus-scene-motion"),clock:b(".focus-timer-layout"),controls:b(".focus-main-controls"),scroll:r.scrollWidth,client:r.clientWidth};
          });
          assert.ok(geometry.stage.x<=1&&geometry.stage.right>=viewport.width-1&&geometry.stage.y<=1&&geometry.stage.bottom>=viewport.height-1,"scene covers viewport");
          assert.ok(geometry.controls.bottom<=viewport.height+1&&geometry.controls.y>=0,"controls remain visible");
          assert.ok(geometry.scroll<=geometry.client+2,"no horizontal overflow");
          assert.ok(geometry.patch.height<=viewport.height*.34,"character animation region stays in proportion to the scene");
          assert.ok(geometry.patch.x>=-1&&geometry.patch.right<=viewport.width+1&&geometry.patch.y>=0&&geometry.patch.bottom<=viewport.height+1,"head and writing hand remain inside viewport");
          assert.equal(await patch.evaluate(el=>getComputedStyle(el).animationName),"focusNawaStudyFrames");
          const pos=await patch.evaluate(el=>getComputedStyle(el).backgroundPosition);
          await page.waitForTimeout(350);
          assert.notEqual(await patch.evaluate(el=>getComputedStyle(el).backgroundPosition),pos,"sprite advances even with canvas disabled");
          if(viewport.width===1366||viewport.width===393){
            const first=await patch.screenshot();
            let changed=false;
            for(let i=0;i<3&&!changed;i++){await page.waitForTimeout(370);changed=!first.equals(await patch.screenshot());}
            assert.ok(changed,name+" actually changes visible pixels on desktop and phone");
          }
        }
        await page.locator(".focus-primary-button").click();
        assert.equal(await patch.evaluate(el=>getComputedStyle(el).backgroundImage),"none");
        await page.locator(".focus-primary-button").click();
        assert.match(await patch.evaluate(el=>getComputedStyle(el).backgroundImage),/wide-coast-frames/);
        await page.locator("#focusOptionsButton").click();
        assert.equal(await patch.evaluate(el=>getComputedStyle(el).backgroundImage),"none");
        await page.locator("#focusOptionsButton").click();
        await page.emulateMedia({reducedMotion:"reduce"});
        await page.waitForFunction(()=>document.querySelector("#focusView").dataset.motion==="false");
        assert.equal(await patch.evaluate(el=>getComputedStyle(el).backgroundImage),"none");
        assert.equal(await page.locator("#focusEnableMotion").isVisible(),true,"explicit opt-in available when system motion is reduced");
        await page.locator("#focusEnableMotion").click();
        assert.equal(await root.getAttribute("data-motion"),"true");
        assert.equal(await patch.evaluate(el=>getComputedStyle(el).animationName),"focusNawaStudyFrames");
        assert.equal(await page.locator("#focusEnableMotion").isVisible(),false);
      }finally{await page.close();}
    });
  }
});
