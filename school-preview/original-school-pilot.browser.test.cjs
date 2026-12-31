// Optional actual-browser isolation/appearance test. Uses route interception on
// the staging URL with a synthetic account and model, never the live site.
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
let playwright;try{playwright=require("playwright");}catch{try{playwright=require("../auth-preview/node_modules/playwright");}catch{playwright=null;}}
test("original school pilot in Chromium desktop/mobile: real sandbox, original chat, private bridge",async t=>{
  if(!playwright){if(process.env.MEDSTEP_REQUIRE_BROWSER==="1")throw Error("Playwright unavailable");t.skip("Playwright unavailable");return;}
  const {chromium}=playwright,executablePath=process.env.CHROMIUM_PATH||chromium.executablePath();
  if(!fs.existsSync(executablePath)){if(process.env.MEDSTEP_REQUIRE_BROWSER==="1")throw Error("Chromium executable unavailable");t.skip("Chromium executable unavailable");return;}
  const browser=await chromium.launch({headless:true,executablePath,args:["--no-sandbox"]});
  const root=path.resolve(__dirname,".."),origin="https://medstep-staging.zeynmuhammed97.workers.dev";
  const {renderUniversitySchoolDesign}=await import("./university-design.mjs");
  const {originalPilotHtml,originalPilotCsp,originalPilotCss}=await import("./original-pilot-page.mjs");
  const {bundleSchoolFrame,packSchoolFrame,minifySchoolScript,compactOriginalSchoolScript}=await import("../auth-preview/school-frame-assets.mjs");
  const {html,focusPayload,focusRevision,curriculumPayload}=await renderUniversitySchoolDesign({authenticated:true,fast:true,minifySchoolScript,compactOriginalSchoolScript});
  const curriculumRevision=html.match(/<meta name="medstep-school-curriculum-revision" content="([a-f0-9]{64})">/)[1];
  const {manifest,parts}=bundleSchoolFrame(html);const packed=packSchoolFrame(html);
  const question="المتتالية الحسابية تبدأ عند الرتبة 1 وقيمتها 2 وأساسها 3، قديش الحد الخامس؟";
  const advancedMath=String.raw`### الاستمرار عند النقطة $a$

الشرط عند النقطة a هو وجود القيمة $f(a)$.

$$f(x)=\begin{cases}\frac{x^2-1}{x-1}&\text{if }x\neq 1\\k&\text{if }x=1\end{cases}$$

$$f(1)=k\implies k=2$$

مجموعة الأعداد الحقيقية: \mathbb{R}

$$\lim_{x\to 1}\frac{x^2-1}{x-1}=\lim_{x\to 1}\frac{(x-1)(x+1)}{x-1}=\lim_{x\to 1}(x+1)=2$$

رسم_تابع: {"expression":"(x^2-1)/(x-1)","xmin":-3,"xmax":5,"point":[1,2]}`;
  const mockServices=`
    import {createSchoolKnowledge} from "/school-preview/knowledge-engine.mjs";
    import {knowledgeSnapshot} from "/school-preview/knowledge-catalog.mjs";
    import {relatedDrafts} from "/school-preview/open-math-assistant.mjs";
    const kernel=createSchoolKnowledge(knowledgeSnapshot());
    const user={uid:"fake-test-user",emailVerified:true,getIdToken:async()=>"synthetic-token"},auth={currentUser:user};
    localStorage.setItem("medstep_cards","parent-sentinel");
    window.pilotCalls={memory:0,open:0};
    const options={auth,subscribe:(_auth,fn)=>{void fn(user);return ()=>{};},features:{memory:true,openMath:true},client:{
      state:async()=>({enrolled:true}),enroll:async()=>({enrolled:true}),
      knowledgeMemory:async p=>({...kernel.verifyProblem(p),source:++window.pilotCalls.memory===1?"central-saved":"central-hit"}),
      openMath:async(q,consent)=>{if(!consent)throw Error("missing consent");window.pilotCalls.open++;if(window.pilotFailOpen)throw Object.assign(Error("provider unavailable"),{code:"open_ai_unavailable"});return {source:"ai-draft",kind:"draft",text:"## الفكرة الأساسية\\n\\nللحفظ: القانون المناسب. u_{n+1} = g(u_n)\\n\\n### مثال محلول\\n1. نحدد المعطيات.\\n2. نعوض في القانون."+(q.includes("استمرار")?"\\n\\n"+${JSON.stringify(advancedMath)}:""),contextIds:relatedDrafts(q).map(c=>c.id),candidate:null};}
    }};
  `;
  const mockEntry=`import {connectOriginalSchoolPilot} from "/school-preview/original-school-pilot.mjs";
  ${mockServices} connectOriginalSchoolPilot(options);`;
  try{
    for(const width of [1280,390]){
      const page=await browser.newPage({viewport:{width,height:850},colorScheme:"light",reducedMotion:"reduce"});
      const browserErrors=[];page.on("pageerror",e=>browserErrors.push(e.message.slice(0,240)));
      try{
        // Mirror the real Cloudflare Access edge. Its HttpOnly cookie is
        // present for navigation and same-origin requests, not credentials:omit.
        await page.context().addCookies([{name:"CF_Authorization",value:"synthetic-access",url:origin+"/",secure:true,httpOnly:true,sameSite:"Lax"}]);
        let denyManifest=width===390,apiPackageCalls=0,staticPackageCalls=0,focusCalls=0,curriculumCalls=0,directSchoolVisits=0;
        const mockHome=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body><nav class="student-account-actions"></nav><script type="module">
          import {isWorkspaceChooser,mayChooseWorkspace,showWorkspaceChooser,addWorkspaceSwitch} from "/school-preview/workspace-selector.mjs";
          ${mockServices}
          import {prepareQuickSchoolEntry} from "/school-preview/quick-school-entry.mjs";
          if(new URLSearchParams(location.search).has("guest"))showWorkspaceChooser(document,{signedIn:false});
          else if(await mayChooseWorkspace({auth,user,staging:{production:false,schoolOriginalInterfaceEnabled:true}})){
            if(isWorkspaceChooser(location)){
              const chooser=showWorkspaceChooser();
              if(${width===1280}){
                const prepared=prepareQuickSchoolEntry({...options,user,expectedRevision:"${manifest.revision}"});
                chooser.querySelector(".workspace-school").addEventListener("click",event=>{
                  event.preventDefault();prepared.open(Date.now());
                });
              }
            }else addWorkspaceSwitch();
          }
        </script></body></html>`;
        await page.route("**/*",async route=>{
          const url=new URL(route.request().url());
          if(url.origin!==origin)return route.abort();
          if(url.pathname==="/")return route.fulfill({status:200,contentType:"text/html",body:mockHome});
          if(url.pathname==="/api/student/school/frame-package"){
            apiPackageCalls++;assert.equal((await route.request().allHeaders()).authorization,"Bearer synthetic-token");
            return denyManifest||width===390?route.fulfill({status:503,body:"retry"}):route.fulfill({status:200,contentType:"application/octet-stream",body:packed});
          }
          if(url.pathname==="/school-original-preview/curriculum-resources/"+curriculumRevision+".json"){
            curriculumCalls++;assert.equal((await route.request().allHeaders()).authorization,undefined);
            return route.fulfill({status:200,contentType:"application/json",body:curriculumPayload});
          }
          if(url.pathname==="/school-original-preview/focus-resources/"+focusRevision+".json"){
            focusCalls++;assert.equal((await route.request().allHeaders()).authorization,undefined);
            return route.fulfill({status:200,contentType:"application/json",body:focusPayload});
          }
          if(url.pathname==="/school-original-preview/frame-package.bin"){
            staticPackageCalls++;assert.equal((await route.request().allHeaders()).authorization,undefined);
            return denyManifest?route.fulfill({status:503,body:"retry"}):route.fulfill({status:200,contentType:"application/octet-stream",body:packed});
          }
          if(url.pathname==="/api/student/school/workspace-access")return route.fulfill({status:200,json:{allowed:true}});
          if(url.pathname==="/school-original-preview/frame-manifest.json"||url.pathname.startsWith("/school-original-preview/frame-parts/")){
            const headers=await route.request().allHeaders();
            assert.equal(headers.authorization,undefined,"no Firebase token on static assets");
            if(!headers.cookie?.includes("CF_Authorization=synthetic-access"))return route.fulfill({status:302,headers:{location:"https://zeynmuhammed97.cloudflareaccess.com/cdn-cgi/access/login/medstep-staging.zeynmuhammed97.workers.dev"}});
          }
          if(url.pathname==="/school-original-preview/frame-manifest.json"&&denyManifest)return route.fulfill({status:503,body:"retry"});
          if(url.pathname==="/school-original-preview/"){directSchoolVisits++;return route.fulfill({status:200,contentType:"text/html",headers:{"Content-Security-Policy":originalPilotCsp},body:originalPilotHtml});}
          if(url.pathname==="/school-original-preview/pilot.css")return route.fulfill({status:200,contentType:"text/css",body:originalPilotCss});
          if(url.pathname==="/school-original-preview/account-entry.js")return route.fulfill({status:200,contentType:"application/javascript",body:mockEntry});
          if(url.pathname==="/school-original-preview/frame-manifest.json")return route.fulfill({status:200,json:manifest});
          if(url.pathname.startsWith("/school-original-preview/frame-parts/"+manifest.revision+"/")){
            const i=Number(url.pathname.split("/").pop().replace(".json",""));
            return route.fulfill({status:200,json:parts[i]});
          }
          if(/^\/school-preview\/[a-z0-9-]+\.mjs$/.test(url.pathname)){
            const file=path.join(root,url.pathname.slice(1));if(fs.existsSync(file))return route.fulfill({status:200,contentType:"application/javascript",body:fs.readFileSync(file,"utf8")});
          }
          if(/^\/assets\/cairo\/[a-z0-9-]+\.woff2$/.test(url.pathname)){
            const file=path.join(root,url.pathname.slice(1));if(fs.existsSync(file))return route.fulfill({status:200,contentType:"font/woff2",body:fs.readFileSync(file)});
          }
          return route.abort();
        });
        await page.goto(origin+"/?guest=1");
        await page.locator("#medstepWorkspaceChooser").waitFor({state:"visible"});
        assert.equal(await page.getByRole("link",{name:/القسم الجامعي/}).getAttribute("href"),"/account/?workspace=university");
        assert.equal(await page.getByRole("link",{name:/القسم المدرسي/}).getAttribute("href"),"/account/?workspace=school");
        await page.goto(origin+"/");
        await page.locator("#medstepWorkspaceChooser").waitFor({state:"visible"});
        // Reproduce the old production failure before using the corrected loader.
        assert.equal(await page.evaluate(async()=>{try{await fetch("/school-original-preview/frame-manifest.json",{credentials:"omit",redirect:"error"});return false;}catch{return true;}}),true);
        await page.getByRole("link",{name:/القسم الجامعي/}).click();
        await page.locator("#medstepWorkspaceSwitch").waitFor({state:"visible"});
        assert.equal(new URL(page.url()).search,"?workspace=university");
        await page.locator("#medstepWorkspaceSwitch").click();
        await page.locator("#medstepWorkspaceChooser").waitFor({state:"visible"});
        await page.getByRole("link",{name:/القسم المدرسي/}).click();
        if(denyManifest){
          await page.locator("#schoolPilotRetry").waitFor({state:"visible"});
          denyManifest=false;
          await page.locator("#schoolPilotRetry").click();
        }
        await page.locator("#schoolPilotGate").waitFor({state:"hidden",timeout:30000});
        if(width===390){assert.ok(apiPackageCalls>=1);assert.ok(staticPackageCalls>=2);}else{assert.equal(apiPackageCalls,0);assert.ok(staticPackageCalls>=1&&staticPackageCalls<=2);assert.equal(directSchoolVisits,0,"chooser must reuse the original loaded document and account");}
        assert.ok(Number(await page.locator("#schoolPilotTiming").getAttribute("data-total-ms"))>=0);
        assert.equal(await page.locator("#schoolPilotTiming").isVisible(),true);
        assert.equal(await page.locator("#schoolPilotSwitch a").getAttribute("href"),"/");
        await page.locator("#schoolPilotSwitch a").waitFor({state:"visible"});
        const locator=page.frameLocator("#schoolPilotMount iframe");
        await locator.locator("#medstepGuideToggle").waitFor({state:"visible"});
        assert.equal(focusCalls,0,"Home must not fetch optional Focus assets");
        const child=page.frames().find(frame=>frame.parentFrame()===page.mainFrame());assert.ok(child);
        assert.equal(await child.evaluate(()=>{try{return parent.localStorage.getItem("medstep_cards");}catch{return "isolated";}}),"isolated");
        assert.notEqual(await child.evaluate(()=>localStorage.getItem("medstep_cards")),"parent-sentinel");
        assert.equal(await page.evaluate(()=>localStorage.getItem("medstep_cards")),"parent-sentinel");
        assert.ok(await child.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        // The original welcome tip appears after a short delay and can briefly
        // cover the mascot. Dismiss the real tip (if shown), as a learner can.
        const tip=locator.locator("#medstepNuwaHint");
        if(await tip.waitFor({state:"visible",timeout:3500}).then(()=>true,()=>false)){
          await locator.locator("#medstepNuwaHintClose").click();
          await tip.waitFor({state:"hidden"});
        }
        // The animated silhouette is intentionally clipped along the screen's edge.
        // Playwright's default center of the visible rectangle can land outside
        // the actual polygon. Find a real hit-testable point on the head/body.
        const hit=await child.evaluate(()=>{
          const button=document.getElementById("medstepGuideToggle"),r=button.getBoundingClientRect();
          for(const fy of [.2,.25,.3,.55,.65,.8,.9]){
            for(const fx of [.55,.5,.6,.45,.4,.35]){
              const x=r.left+r.width*fx,y=r.top+r.height*fy;
              if(x>=0&&x<innerWidth&&y>=0&&y<innerHeight&&button.contains(document.elementFromPoint(x,y)))return {x,y};
            }
          }
          return null;
        });
        assert.ok(hit,`Mascot has no actual pointer target at viewport ${width}`);
        const frameBox=await page.locator("#schoolPilotMount iframe").boundingBox();
        assert.ok(frameBox);
        const before=await child.evaluate(()=>{
          window.schoolTestClicks=[];
          document.addEventListener("click",e=>window.schoolTestClicks.push({id:e.target.id,mascot:!!e.target.closest("#medstepGuideToggle")}),true);
          return {open:typeof window.openMedStepAI,app:typeof window.medStepAIRenderConversation,studentTools:document.documentElement.hasAttribute("data-student-tools"),scripts:[...document.querySelectorAll("script[data-university-source]")].map(s=>({name:s.dataset.universitySource,type:s.type}))};
        });
        assert.equal(before.open,"function",JSON.stringify({width,before,browserErrors}));
        await page.mouse.click(frameBox.x+hit.x,frameBox.y+hit.y);
        const after=await child.evaluate(()=>({clicks:window.schoolTestClicks,modal:document.getElementById("medstepAIModal")?.className,body:document.body.className}));
        assert.ok(after.clicks.some(c=>c.mascot),JSON.stringify({width,frameBox,hit,before,after,browserErrors}));
        assert.ok(after.modal?.split(" ").includes("open"),JSON.stringify({width,before,after,browserErrors}));
        const input=locator.locator("#medstepAIQuestion"),results=locator.locator("#medstepAIResults");
        await input.waitFor({state:"visible"});
        await results.getByText("أهلاً! كيف فيني ساعدك تدرس؟").waitFor({state:"visible"});
        assert.equal(await results.locator(".school-nuwa-prompts button").count(),3);
        await locator.locator("#medstepAILectureSourceButton").click();
        await locator.locator(".school-subject-option").waitFor({state:"visible"});
        assert.equal(await locator.locator(".school-subject-option").count(),1);
        assert.equal(await locator.locator("#medstepAILectureSourceList input[type=checkbox]").count(),0);
        await locator.locator(".school-subject-option").click();
        await results.getByRole("button",{name:"خلينا ندرس موضوع جديد"}).click();
        await results.getByText(/شو الموضوع اللي بدك تدرسه/).waitFor();
        await input.fill("اشرحلي الكسور");await input.press("Enter");
        await results.getByText(/نوحّد المقامات/).first().waitFor();
        await input.fill("اختبرني");await input.press("Enter");
        await results.getByText("سؤال تدريبي",{exact:true}).last().waitFor();
        await input.fill("3/4");await input.press("Enter");
        await results.getByText(/أحسنت! جوابك صحيح/).waitFor();
        await input.fill("ارسم التابع الاسي");await input.press("Enter");
        await results.locator(".medstep-ai-chat-row.is-assistant").last().locator(".school-math-graph svg").waitFor();
        assert.equal(await child.evaluate(()=>JSON.parse(localStorage.getItem("medstep_lectures")).length),65);
        assert.equal(await child.evaluate(()=>JSON.parse(localStorage.getItem("medstep_cards")).length),70);
        await input.fill("شو يعني المعادلات التفاضلية؟");await input.press("Enter");
        await results.getByText(/الحل العام/).first().waitFor();
        await input.fill("شو يعني المتحول العشوائي الحداني؟");await input.press("Enter");
        await results.getByText(/تجارب برنولي مستقلة/).waitFor();
        await input.fill("دورة 2025");await input.press("Enter");
        await results.getByText(/اختيار 30/).first().waitFor();
        assert.equal(await page.evaluate(()=>pilotCalls.open),0);
        assert.equal(await page.evaluate(()=>pilotCalls.memory),0);
        await input.fill("احسب نهاية (x^2-4)/(x-2) عند x=2");await input.press("Enter");
        await results.getByText(/تم حفظ النتيجة الموثوقة في ذاكرة نُوى المركزية/).waitFor({state:"attached"});
        assert.equal(await page.evaluate(()=>pilotCalls.memory),1);
        await input.fill(question);await input.press("Enter");await locator.locator("#medStepDialogCancel").click();
        assert.equal(await page.evaluate(()=>pilotCalls.open),0);
        await input.fill(question);await input.press("Enter");await locator.locator("#medStepDialogAccept").click();
        await results.locator(".medstep-ai-chat-row.is-assistant").last().getByText("شرح غير متحقق منه",{exact:true}).waitFor();
        await results.locator("math msub").first().waitFor({state:"attached"});
        assert.equal(await results.locator(".medstep-ai-chat-label").last().isVisible(),true);
        assert.equal(await child.evaluate(()=>document.getElementById("medstepAIResults").scrollWidth<=document.getElementById("medstepAIResults").clientWidth+2),true);
        assert.ok(await results.locator(".nuwa-reading-sheet h4").count()>0);
        const disclosure=results.locator(".medstep-ai-chat-row.is-assistant").last().locator(".nuwa-source-disclosure").first();
        assert.equal(await disclosure.getAttribute("open"),null);
        assert.equal(await disclosure.getByText(/لم تُحفظ هذه الإجابة/).isVisible(),false);
        await disclosure.locator("summary").click();
        assert.equal(await disclosure.getByText(/لم تُحفظ هذه الإجابة/).isVisible(),true);
        await disclosure.locator("summary").click();
        assert.equal(await page.evaluate(()=>pilotCalls.open),1);
        assert.equal(await page.evaluate(()=>pilotCalls.memory),1);
        // A syllabus topic inferred from the question uses prepared content.
        await input.fill("اشرحلي مبدأ الإثبات بالتدريج");await input.press("Enter");
        await results.locator(".medstep-ai-chat-row.is-assistant").last().getByText(/الفرض/).first().waitFor();
        assert.equal(await page.evaluate(()=>pilotCalls.open),1);
        if(process.env.MEDSTEP_REQUIRE_SCHOOL_MATH==="1"){
          assert.equal(await child.evaluate(()=>window.katex?.version),"0.16.22");
          await input.fill("حل مسألة الاستمرار عندما f(x)=(x^2-1)/(x-1) و f(1)=k وارسم التابع");await input.press("Enter");await locator.locator("#medStepDialogAccept").click();
          const advanced=results.locator(".medstep-ai-chat-row.is-assistant").last();
          await advanced.getByText("شرح غير متحقق منه",{exact:true}).waitFor();
          await advanced.locator("math mtable").first().waitFor({state:"attached"});
          assert.equal(await advanced.locator(".school-math-fallback").count(),0);
          await advanced.locator(".school-math-graph[data-school-function-graph] svg").waitFor();
          assert.equal(await advanced.locator(".school-graph-closed").count(),1);
          assert.equal(await advanced.locator(".school-graph-open").count(),0);
          assert.doesNotMatch(await advanced.innerText(),/رسم_تابع:/);
          await child.evaluate(()=>document.fonts.ready);
          assert.equal(await child.evaluate(()=>[...document.fonts].some(f=>f.family.includes("MedStep Math")&&f.status==="loaded")),true);
          const typography=await advanced.locator("h5 .school-math:not(.school-math-block)").first().evaluate(el=>{
            const math=el.querySelector("math"),parent=el.parentElement;
            return {family:getComputedStyle(math).fontFamily,align:getComputedStyle(el).verticalAlign,ratio:parseFloat(getComputedStyle(math).fontSize)/parseFloat(getComputedStyle(parent).fontSize)};
          });
          assert.match(typography.family,/MedStep Math/);assert.equal(typography.align,"baseline");assert.ok(typography.ratio>=1.12&&typography.ratio<=1.25);

          assert.ok(await advanced.locator("math mfrac").count()>0);
          assert.equal(await advanced.locator("math[dir=ltr]").count(),await advanced.locator("math").count());
          assert.equal(await advanced.locator(".school-math-block").evaluateAll(elements=>elements.every(e=>e.scrollLeft===0&&e.getBoundingClientRect().width<=e.parentElement.getBoundingClientRect().width+1)),true);
          assert.equal(await child.evaluate(()=>document.getElementById("medstepAIResults").scrollWidth<=document.getElementById("medstepAIResults").clientWidth+2),true);
          if(width===390){
            assert.ok(await advanced.locator(".school-math-block").evaluateAll(elements=>elements.some(e=>e.scrollWidth>e.clientWidth+2)),"long equation scrolls within its card");
          }
        }
        // A provider outage must not prevent prepared syllabus explanations
        // or conversation-aware examples.
        await page.evaluate(()=>{window.pilotFailOpen=true;});
        await input.fill("اشرحلي مبدأ الإثبات بالتدريج");await input.press("Enter");
        const last=results.locator(".medstep-ai-chat-row.is-assistant").last();
        await last.getByText("شرح غير متحقق منه",{exact:true}).waitFor();
        assert.ok(await last.locator("math msub").count()>0);
        assert.equal(await last.locator("math[dir=ltr]").count(),await last.locator("math").count());
        assert.equal(await child.evaluate(()=>document.getElementById("medstepAIResults").scrollWidth<=document.getElementById("medstepAIResults").clientWidth+2),true);
        assert.equal(await locator.locator("#medstepAILectureSourceCount").innerText(),"الرياضيات");
        await input.fill("اشرحلي الاستمرار");await input.press("Enter");
        await last.getByText(/عند نقطة داخلية/).first().waitFor();
        const openBeforeExample=await page.evaluate(()=>window.pilotCalls.open);
        await input.fill("عطيني مثال واشرحلي حله");await input.press("Enter");
        const example=results.locator(".medstep-ai-chat-row.is-assistant").last();
        await example.getByText("شرح نُوى",{exact:true}).waitFor();
        assert.equal(await example.locator(".school-math-graph svg").count(),0);
        assert.ok(await example.locator("math mfrac").count()>0);
        await input.fill("مثال تاني");await input.press("Enter");
        await example.getByText("مثال محلول: هل التابع مستمر؟").waitFor();
        assert.equal(await example.locator(".school-math-graph svg").count(),0);
        assert.equal(await page.evaluate(()=>window.pilotCalls.open),openBeforeExample);
        await input.fill("ارسم التابع f(x)=x^2-4");await input.press("Enter");
        await results.locator(".medstep-ai-chat-row.is-assistant").last().locator(".school-math-graph svg").waitFor();
        await input.fill("ارسم التابع f(x)=1/(x-2)");await input.press("Enter");
        const rational=results.locator(".medstep-ai-chat-row.is-assistant").last();
        await rational.locator(".school-math-graph svg").waitFor({state:"visible"});
        await rational.locator(".school-graph-asymptote").waitFor({state:"attached"});
        assert.equal(await rational.locator(".school-graph-asymptote").evaluate(el=>getComputedStyle(el).strokeDasharray!=="none"&&parseFloat(getComputedStyle(el).strokeWidth)>0),true);
        assert.equal(await rational.locator(".school-graph-curve").count(),2);
        const beforeDrills=await page.evaluate(()=>window.pilotCalls.open);
        await input.fill("عطيني 10 تمارين صعبة");await input.press("Enter");
        const drills=results.locator(".medstep-ai-chat-row.is-assistant").last();
        await drills.getByText(/10 تمارين.*العبارات الكسرية/).waitFor();
        assert.match(await drills.innerText(),/الثقب والمقارب/);
        await input.fill("الحلول");await input.press("Enter");
        await results.locator(".medstep-ai-chat-row.is-assistant").last().getByText("الإجابات للمراجعة",{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>window.pilotCalls.open),beforeDrills);
        await input.fill("عطيني 10 تمارين صعبة عن الكسور");await input.press("Enter");
        await drills.getByText(/10 تمارين.*الكسور/).waitFor();
        for(const idea of [/اجمع/,/اطرح/,/الكسر المركب/,/مصروفه/])assert.match(await drills.innerText(),idea);
        await input.fill("نوع الافكار");await input.press("Enter");
        await drills.getByText(/10 تمارين بأفكار جديدة.*الكسور/).waitFor();
        assert.match(await drills.innerText(),/المستوى: متقدم/);
        await input.fill("الحلول");await input.press("Enter");
        await drills.getByText("الإجابات للمراجعة",{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>window.pilotCalls.open),beforeDrills);
        await input.fill("اشرحلي درس القوى وخواصه");await input.press("Enter");
        await drills.getByText("القوى والأسس",{exact:true}).waitFor();
        assert.match(await drills.innerText(),/الأس السالب/);
        await input.fill("اشرحلي درس القوى");await input.press("Enter");
        await drills.getByText("قوانين القوى",{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>window.pilotCalls.open),beforeDrills);
        await input.fill("اشرحلي مركز الأبعاد المتناسبة لنقطتين");await input.press("Enter");
        await results.locator(".medstep-ai-chat-row.is-assistant").last().getByText("مركز الأبعاد المتناسبة",{exact:true}).waitFor();
        assert.match(await results.locator(".medstep-ai-chat-row.is-assistant").last().innerText(),/الأوزان/);
        await input.fill("عطيني 5 تمارين عن نظرية طاليس");await input.press("Enter");
        await results.locator(".medstep-ai-chat-row.is-assistant").last().getByText(/5 تمارين.*نظرية طاليس/).waitFor();
        assert.equal(await page.evaluate(()=>window.pilotCalls.open),beforeDrills);
        assert.equal(focusCalls,0,"School chat must not fetch Focus assets");
        const beforeBook=await page.evaluate(()=>({...window.pilotCalls}));
        await input.fill("أنا صف خامس");await input.press("Enter");
        await drills.getByText(/تمام، صفّك الخامس/).waitFor();
        await input.fill("اشرحلي شبكة الإحداثيات");await input.press("Enter");
        await drills.getByText(/شبكة الإحداثيات.*ص 3/).first().waitFor();
        await input.fill("كمل");await input.press("Enter");
        await drills.getByText(/شبكة الإحداثيات.*ص 4/).first().waitFor();
        await input.fill("حل السؤال 2 صفحة 6");await input.press("Enter");
        await drills.getByText(/التمرين 2/).first().waitFor();
        assert.match((await drills.innerText()).normalize("NFKC").replace(/\s+/g,""),/M=\(0,6\)/);
        assert.deepEqual(await page.evaluate(()=>({...window.pilotCalls})),beforeBook);
        assert.ok(curriculumCalls>=1,"Verified curriculum resource fetched separately");
        assert.equal(focusCalls,0,"Curriculum needs no Focus assets");
        await child.evaluate(()=>showAppView("focus"));
        await locator.locator('#focusView[data-school-assets="ready"]').waitFor({timeout:45000,state:"visible"});
        assert.equal(focusCalls,1,"Focus resources fetched on demand");
        assert.ok(await child.evaluate(()=>document.getElementById("focusCompanion").querySelector("img").getAttribute("src").startsWith("data:image/")&&!document.getElementById("focusCompanion").querySelector("img").getAttribute("src").includes("#school-focus")));
        await page.locator("#schoolPilotSwitch a").click();
        await page.locator("#medstepWorkspaceChooser").waitFor({state:"visible"});
        assert.equal(new URL(page.url()).pathname,"/");
        const beforeStatic=staticPackageCalls,beforeApi=apiPackageCalls;
        await page.getByRole("link",{name:/القسم المدرسي/}).click();
        await page.locator("#schoolPilotGate").waitFor({state:"hidden",timeout:30000});
        assert.equal(staticPackageCalls,beforeStatic,"warm entry must not redownload the boot package");
        assert.equal(apiPackageCalls,beforeApi,"warm entry must not re-fetch the package with a bearer token");
        await page.frameLocator("#schoolPilotMount iframe").locator("#medstepGuideToggle").waitFor({state:"visible"});
      }finally{await page.close();}
    }
  }finally{await browser.close();}
});

