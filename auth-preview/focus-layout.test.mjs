import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const rootDir=fileURLToPath(new URL("../",import.meta.url));
const origin="https://medstep-focus.test";
const html=(await readFile(join(rootDir,"index.html"),"utf8"))
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")
  .replace('class="app-view active home-minimal"','class="app-view home-minimal"')
  .replace('class="app-view medstep-focus-view"','class="app-view medstep-focus-view active"')
  .replace('</body>', '<script src="/medstep-focus-engine.js"></script></body>');
const mime={".css":"text/css",".js":"text/javascript",".png":"image/png",".webp":"image/webp",".jpeg":"image/jpeg",".woff2":"font/woff2",".svg":"image/svg+xml"};
const ext=path=>path.slice(path.lastIndexOf("."));

function overlap(a,b){return Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;}
test("focus immersive layout has accessible controls, large Nawa and plant space at desktop, tablet and phone widths", {timeout:120_000}, async t=>{
  const browser=await chromium.launch(existsSync("/usr/bin/google-chrome")?{channel:"chrome"}:{});
  t.after(()=>browser.close());
  for(const viewport of [{width:1366,height:768},{width:1024,height:600},{width:740,height:390},{width:390,height:844},{width:320,height:568}]){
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
        });
        await page.goto(origin+"/");
        await page.waitForFunction(()=>!!window.MedStepFocus);
        await page.locator("#focusFullscreenButton").click();
        await page.waitForFunction(()=>document.body.classList.contains("focus-immersive"));
        const layout=await page.evaluate(()=>{
          const root=document.getElementById("focusView");
          const box=selector=>{const b=document.querySelector(selector).getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};};
          return {root:box("#focusView"),client:root.clientWidth,scroll:root.scrollWidth,
            title:box("#focusPageTitle"),home:box(".focus-page-heading .page-home-return button"),
            settings:box(".focus-header-actions .focus-icon-button:first-child"),exit:box("#focusFullscreenButton"),
            clock:box(".focus-clock-frame"),nawa:box("#focusCompanion"),plant:box("#focusPlantSlot"),controls:box(".focus-main-controls")};
        });
        assert.ok(Math.abs(layout.root.width-viewport.width)<=1,"viewport width");
        assert.ok(Math.abs(layout.root.height-viewport.height)<=1,"viewport height");
        assert.ok(layout.scroll<=layout.client+2,"no horizontal overflow");
        assert.ok(!overlap(layout.title,layout.home)&&!overlap(layout.title,layout.settings)&&!overlap(layout.title,layout.exit),"heading controls do not overlap");
        assert.ok(layout.nawa.height>=135&&layout.nawa.width>=110,"large mascot stays visible");
        assert.ok(layout.plant.width>=35&&layout.plant.height>=90,"plant space retained");
        assert.ok(!overlap(layout.nawa,layout.clock)&&!overlap(layout.nawa,layout.controls),"mascot does not cover the timer/controls");
        assert.ok(!overlap(layout.plant,layout.clock),"plant cannot cover the timer");
        await page.locator("#focusBackgroundButton").click();
        await page.locator('#focusBackgroundDialog [data-focus-background="forest"]').click();
        assert.equal(await page.locator("#focusView").getAttribute("data-background"),"forest");
        await page.locator(".focus-header-actions .focus-icon-button").first().click();
        await page.locator("#focusSettingsPanel summary").scrollIntoViewIfNeeded();
        // Exit remains visible and actionable while the long settings panel is open.
        const exit=await page.locator("#focusFullscreenButton").boundingBox();
        assert.ok(exit&&exit.y>=-1&&exit.y+exit.height<=viewport.height+1,"sticky exit visible");
        await page.locator("#focusFullscreenButton").click();
        assert.equal(await page.locator("#focusFullscreenButton").getAttribute("aria-pressed"),"false");
        assert.equal(await page.locator("body").evaluate(el=>el.classList.contains("focus-immersive")),false);
        await page.locator("#focusFullscreenButton").click();
        await page.locator(".focus-page-heading .page-home-return button").click();
        await page.waitForFunction(()=>!document.body.classList.contains("focus-immersive"));
        assert.equal(await page.locator("#homeView").evaluate(el=>el.classList.contains("active")),true);
      }finally{await page.close();}
    });
  }
});
