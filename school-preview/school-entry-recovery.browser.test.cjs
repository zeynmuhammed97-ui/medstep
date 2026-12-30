// Real-browser regression for the repeated reported load timeout. This uses
// the complete generated UI, a synthetic enrolled identity, and a deliberately
// stalled binary transport. No real credentials or live account are accessed.
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
let playwright;try{playwright=require("playwright");}catch{try{playwright=require("../auth-preview/node_modules/playwright");}catch{}}
test("Firefox: an unavailable binary transport cannot block the native school document",async t=>{
  if(!playwright||!fs.existsSync(playwright.firefox.executablePath())){
    if(process.env.MEDSTEP_REQUIRE_FIREFOX==="1")throw Error("Firefox test environment unavailable");
    t.skip("Firefox test environment unavailable");return;
  }
  const browser=await playwright.firefox.launch({headless:true});
  const origin="https://medstep-staging.zeynmuhammed97.workers.dev",root=path.resolve(__dirname,"..");
  const {renderUniversitySchoolDesign}=await import("./university-design.mjs");
  const {originalPilotHtml,originalPilotCsp,originalPilotCss}=await import("./original-pilot-page.mjs");
  const {bundleSchoolFrame}=await import("../auth-preview/school-frame-assets.mjs");
  const {html}=await renderUniversitySchoolDesign({authenticated:true,fast:true});
  const {manifest}=bundleSchoolFrame(html);
  const entry=`import {connectOriginalSchoolPilot} from "/school-preview/original-school-pilot.mjs";
    const user={emailVerified:true,uid:"synthetic"},auth={currentUser:user};
    connectOriginalSchoolPilot({auth,subscribe:(_auth,fn)=>{void fn(user);return ()=>{};},features:{},preloadPublicFrame:true,expectedRevision:"${manifest.revision}",client:{state:async()=>({enrolled:true})}});`;
  let docs=0,binaries=0,api=0,releaseBinary;
  try{
    const page=await browser.newPage({viewport:{width:1280,height:850}});
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
      if(u.pathname==="/school-original-preview/")return route.fulfill({status:200,contentType:"text/html",headers:{"Content-Security-Policy":originalPilotCsp},body:originalPilotHtml});
      if(u.pathname==="/school-original-preview/pilot.css")return route.fulfill({status:200,contentType:"text/css",body:originalPilotCss});
      if(u.pathname==="/school-original-preview/account-entry.js")return route.fulfill({status:200,contentType:"application/javascript",body:entry});
      if(u.pathname==="/school-original-preview/frame-package.bin"){binaries++;await new Promise(resolve=>{releaseBinary=resolve;});return route.abort().catch(()=>{});}
      if(u.pathname==="/school-original-preview/frame-document/"+manifest.revision+".json"){
        docs++;assert.equal((await route.request().allHeaders()).authorization,undefined);
        return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(html)});
      }
      if(u.pathname.startsWith("/api/")){api++;return route.abort();}
      if(/^\/school-preview\/[a-z0-9-]+\.mjs$/.test(u.pathname)){
        const file=path.join(root,u.pathname.slice(1));if(fs.existsSync(file))return route.fulfill({status:200,contentType:"application/javascript",body:fs.readFileSync(file,"utf8")});
      }
      if(/^\/assets\/cairo\/[a-z0-9-]+\.woff2$/.test(u.pathname)){
        const file=path.join(root,u.pathname.slice(1));if(fs.existsSync(file))return route.fulfill({status:200,contentType:"font/woff2",body:fs.readFileSync(file)});
      }
      return route.abort();
    });
    await page.goto(origin+"/school-original-preview/",{waitUntil:"domcontentloaded"});
    await page.locator("#schoolPilotGate").waitFor({state:"hidden",timeout:10000});
    assert.equal(await page.locator("#schoolPilotRetry").isVisible(),false);
    await page.frameLocator("#schoolPilotMount iframe").locator("#medstepGuideToggle").waitFor({state:"visible"});
    assert.equal(binaries,1);assert.equal(docs,1);assert.equal(api,0);
    assert.ok(Number(await page.locator("#schoolPilotTiming").getAttribute("data-total-ms"))<10000,"stalled binary must not delay opening");
    assert.equal(await page.locator("#schoolPilotMount iframe").getAttribute("sandbox"),"allow-scripts allow-downloads");
  }finally{releaseBinary?.();await browser.close();}
});
