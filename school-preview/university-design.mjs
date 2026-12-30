// Visual baseline: run the original MedStep university application, not a
// reproduction of its components. Standalone export remains offline; the
// opt-in authenticated variant adds only a credential-free private math port.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { studyPages } from "../auth-preview/study-html.mjs";
import { mathCatalog } from "./math-catalog.mjs";
import { curriculum } from "./preview-content.mjs";
import { draftUnits, unitCrosswalk, knowledgeSnapshot } from "./knowledge-catalog.mjs";
import { createStructuredMath } from "./structured-math.mjs";
import { createVerifiedLimits } from "./verified-limits.mjs";
import { createSchoolKnowledge } from "./knowledge-engine.mjs";
import { createOpenMathContract } from "./open-math-assistant.mjs";
import { connectSchoolFrame } from "./school-frame-services.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFile(join(root,path),"utf8");
const dataUrl = (type,bytes) => "data:"+type+";base64,"+Buffer.from(bytes).toString("base64");
const textUrl = text=>dataUrl("text/plain;charset=utf-8",text);
const jsUrl = text=>dataUrl("text/javascript;charset=utf-8",text);
const qjson = value=>JSON.stringify(value).replace(/</g,"\\u003c").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");
const mime = {".webp":"image/webp",".png":"image/png",".jpeg":"image/jpeg",".jpg":"image/jpeg",".woff2":"font/woff2"};
const localScripts=["medstep-subjects.js","medstep-ai-lecture-view.js","app.js","medstep-ai-engine.js","medstep-backup.js","medstep-ai-layout-engine.js","smart-planner.js","smart-planner-workflow.js","medstep-focus-engine.js","medstep-nawa-joints.js","medstep-focus-study-rig.js","smart-planner-calendar.js","smart-planner-analytics.js","smart-planner-support.js","smart-planner-settings.js","medstep-study-session.js","medstep-site-guide.js"];
const assetPaths=[
  "assets/cairo/cairo-arabic-wght-normal.woff2","assets/cairo/cairo-latin-wght-normal.woff2","assets/cairo/cairo-latin-ext-wght-normal.woff2",
  "assets/medstep-wordmark-med.png","assets/medstep-wordmark-step.png","assets/nuwa-home-512.webp","assets/medstep-nuwa-thinking.webp",
  "assets/medstep-app-192.png","assets/focus.webp.png","assets/1025061565212290333.jpeg","assets/focus-scenes/study.webp","assets/Gemini_Generated_Image_lsyfgglsyfgglsyf.png",
  ...["wide","portrait"].flatMap(s=>[0,1,2].map(i=>"assets/focus-scenes/nawa-live-"+s+"-"+i+".webp")),
  ...["nawa-studio-thumb","nawa-studio-idle","wide-mountains-thumb","wide-forest-thumb","wide-study-thumb","wide-coast-thumb","photo-nawa-idle"].map(s=>"assets/focus-scenes/"+s+".webp"),
  ...Array.from({length:7},(_,i)=>"assets/focus-scenes/nawa-studio-"+i+".webp")
];
export function schoolFixture(){
  const drafted=draftUnits.flatMap(u=>u.lessons).map(l=>{
    const ref=unitCrosswalk.find(u=>u.lessons.some(x=>x.id===l.id));
    const lessonRef=ref.lessons.find(x=>x.id===l.id);
    const title=lessonRef.title;
    const locator="كتاب الرياضيات — "+(ref.part==="part-1"?"الجزء الأول":"الجزء الثاني")+"، بداية الدرس ص "+lessonRef.start+"؛ دليل المعلم، نطاق الوحدة ص "+ref.guide.from+"–"+ref.guide.to+" (صفحات PDF).";
    const body=l.concepts.map(c=>[c.title,c.goal,...c.blocks.map(b=>b.type==="example"?b.title+"\n"+b.steps.join("\n"):b.text)].join("\n")).join("\n\n");
    return {id:"school-"+l.id,name:title,subject:"الرياضيات",type:"text/plain",sizeKB:Math.max(1,Math.ceil(Buffer.byteLength(body)/1024)),dataUrl:textUrl("مسودة تعليمية أصلية — للمراجعة\n"+locator+"\n\n"+body),createdAt:"2026-01-01T00:00:00.000Z"};
  });
  const references=mathCatalog.books.map(b=>{
    const text= b.title+" · فهرس مرجعي فقط\n"+b.units.map(u=>u.title+" — ص "+u.start+"\n"+u.lessons.map(l=>"• "+l.title+" — ص "+l.start).join("\n")).join("\n\n");
    return {id:"school-"+b.id,name:"فهرس الرياضيات — "+b.title,subject:"الرياضيات",type:"text/plain",sizeKB:Math.ceil(Buffer.byteLength(text)/1024),dataUrl:textUrl(text),createdAt:"2026-01-01T00:00:00.000Z"};
  });
  // The original university components render the school's own existing exercises.
  // No fake scores or account data.
  const letters=["a","b","c","d"];
  const convert=q=>({id:q.id,prompt:q.prompt,options:Object.fromEntries(letters.map((k,i)=>[k,q.options[i]])),correctOption:letters[q.correct],explanation:q.feedback});
  const diagnostic=curriculum.subjects.flatMap(s=>s.units).flatMap(u=>u.lessons).flatMap(l=>l.concepts).flatMap(c=>c.questions).filter(q=>q.kind==="diagnostic");
  const quizzes=[{id:"school-diagnostic",title:"تحديد المستوى — تدريب تجريبي",subject:"الرياضيات",durationMinutes:15,questions:diagnostic.map(convert)}];
  for(const l of draftUnits.flatMap(u=>u.lessons)){
    quizzes.push({id:"school-quiz-"+l.id,title:"تدريب — "+drafted.find(x=>x.id==="school-"+l.id).name,subject:"الرياضيات",lectureId:"school-"+l.id,durationMinutes:25,questions:l.concepts.flatMap(c=>c.questions).map(convert)});
  }
  const cards=draftUnits.flatMap(u=>u.lessons).flatMap(l=>l.concepts.map(c=>({id:"school-card-"+c.id,question:c.questions[0].prompt,answer:c.questions[0].options[c.questions[0].correct]+"\n"+c.questions[0].feedback,subject:"الرياضيات",lectureId:"school-"+l.id})));
  return {medstep_lectures:JSON.stringify([...drafted,...references]),medstep_cards:JSON.stringify(cards),medstep_manual_quizzes:JSON.stringify(quizzes),medstep_last_lecture_id:drafted[0].id};
}

export function memoryBootstrap(seed){
  // In-memory Storage inside a sandbox with an opaque origin. Even a script
  // that accesses native IndexedDB/cookies cannot see university origin data.
  const memory=(entries)=>{const map=new Map(Object.entries(entries));return {get length(){return map.size;},key(i){return [...map.keys()][i]??null;},getItem(k){return map.has(String(k))?map.get(String(k)):null;},setItem(k,v){map.set(String(k),String(v));},removeItem(k){map.delete(String(k));},clear(){map.clear();}}};
  for(const [name,storage] of [["localStorage",memory(seed)],["sessionStorage",memory({})]]){
    Object.defineProperty(window,name,{value:storage,configurable:false,writable:false});
  }
  // CSP also independently blocks connections, worker registration, and forms.
  const offline=()=>Promise.reject(new Error("المعاينة المدرسية محلية؛ الخدمة الشبكية غير متصلة."));
  const fetchLocal=window.fetch.bind(window);
  window.fetch=(input,options)=>/^(data|blob):/.test(typeof input==="string"?input:input?.url??"")?fetchLocal(input,options):offline();
  // Block the real university persistence/sync API. The source apps use the
  // isolated Storage above; no Firebase/authentication code is loaded.
}
const csp="default-src 'none'; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; connect-src data: blob:; worker-src 'none'; form-action 'none'; base-uri 'none'";

export function schoolLocalControls(knowledge,schoolServices=null,openContract=null){
  // Same dialog, same original chat renderer and original send button.
  // Response generation is versioned, bounded local retrieval and exact arithmetic.
  const wire=()=>{
    const account=document.getElementById("studentAccountTrigger"),dialog=document.getElementById("studentAccountDialog");
    if(account&&dialog){
      account.setAttribute("aria-label","ملفي الشخصي");
      document.getElementById("studentAccountName").textContent="طالب مدرسي";
      document.getElementById("studentAccountEmail").textContent="—";
      document.getElementById("studentAccountVerification").textContent=schoolServices?"مساحة مدرسية تجريبية — التقدم محلي في هذه المعاينة":"معاينة محلية دون حساب";
      dialog.querySelectorAll("[data-account-action],#studentAccountPhotoInput,#studentAccountPhotoRemove").forEach(x=>{x.disabled=true;});
      account.addEventListener("click",()=>dialog.showModal());
      document.getElementById("studentAccountClose")?.addEventListener("click",()=>dialog.close());
    }
    const library=document.getElementById("publicLibraryDialog");
    for(const a of document.querySelectorAll("[data-open-public-library]"))a.addEventListener("click",e=>{
      e.preventDefault();if(library){document.getElementById("libraryStatus").textContent="المكتبة العامة المدرسية لم تُربط بهذه المعاينة.";library.showModal();}
    });
    document.getElementById("closePublicLibrary")?.addEventListener("click",()=>library?.close());
    // Keep the original Nuwa modal, original conversation rows, composer,
    // menus, full-screen, close and character trigger. No direct cloud calls.
    if(typeof medStepAIRenderConversation==="function"&&typeof medStepAISearchLecture==="function"){
      let knowledgeChat=null,pending=null,lastTopics=[];
      const selected=()=>typeof medStepAISelectedLectureIds==="undefined"?[]:medStepAISelectedLectureIds.slice();
      const selectionKey=()=>JSON.stringify(selected());
      const live=t=>t.selection===selectionKey()&&t.chat===medStepAICurrentLectureId&&t.conversation===medStepAIConversation&&t.tail===medStepAIConversation.at(-1)&&
        (typeof medStepAIConversationLoadToken==="undefined"||t.loadToken===medStepAIConversationLoadToken);
      const thinking=label=>{if(typeof medStepAISetThinkingState==="function")medStepAISetThinkingState(label);};
      const render=()=>{
        if(medStepAIConversation.length>30)medStepAIConversation.splice(0,medStepAIConversation.length-30);
        medStepAIConversationsByLecture[medStepAICurrentLectureId]=medStepAIConversation.slice(-30);
        medStepAIRenderConversation();medStepAISyncSendButton();
        const box=document.getElementById("medstepAIResults");
        box?.querySelectorAll?.(".medstep-ai-chat-row").forEach((row,i)=>{
          const label=medStepAIConversation[i]?.schoolLabel;
          if(!label)return;
          const target=row.querySelector(".medstep-ai-chat-content");
          if(!target)return;
          const badge=document.createElement("span");
          badge.className="school-nuwa-source-label";badge.textContent=label;
          target.prepend(badge);
        });
      };
      const answerRow=(text,structured=false,sourceNote="",schoolLabel="")=>({role:"assistant",text,verbatim:!structured,sourceNote,schoolLabel,savedAt:new Date().toISOString()});
      const confirmInOriginal=async(message,title)=>{
        // Native confirmation dialogs are forbidden in this opaque frame. If
        // the learner is in native fullscreen, first leave it so the original
        // application's own modal is visible and interactive.
        if(document.fullscreenElement){
          try{await document.exitFullscreen?.();}catch{return false;}
          if(document.fullscreenElement)return false;
        }
        return window.medStepConfirm(message,title);
      };
      const inputField=document.getElementById("medstepAIQuestion");
      inputField?.setAttribute?.("maxlength","500");
      window.medStepAISearchLecture=async function(){
        const input=document.getElementById("medstepAIQuestion"),question=input?.value.trim();
        if(!question)return;
        if(pending&&live(pending))return;
        if(pending){pending=null;thinking("");}
        const chat=medStepAICurrentLectureId;
        const contextKey=chat+"|"+selectionKey();
        if(knowledgeChat!==contextKey||medStepAIConversation.length===0){knowledge.resetContext();lastTopics=[];}
        knowledgeChat=contextKey;
        const userRow={role:"user",text:question,savedAt:new Date().toISOString()};
        const features=schoolServices?.features()??{};
        const useMemory=features.memory===true&&!!knowledge.prepareProblem(question);
        // Offline/local responses stay synchronous up to rendering as before.
        // The remote path captures the exact chat and row; late responses
        // cannot be appended to a different or cleared conversation.
        input.value="";
        medStepAIConversation.push(userRow);
        const token={chat,selection:selectionKey(),conversation:medStepAIConversation,tail:userRow,loadToken:typeof medStepAIConversationLoadToken==="undefined"?null:medStepAIConversationLoadToken};
        let result;
        if(useMemory){
          pending=token;render();thinking("يتحقق من ذاكرة نُوى");
          try{result=await knowledge.askWithCentralMemory(question,p=>schoolServices.memory(p));}
          finally{if(pending===token){pending=null;thinking("");}}
          if(!live(token))return;
        }else result=knowledge.ask(question);
        const requestQuestion=features.openMath===true&&openContract?.tutoringQuestion(question,result,selected(),lastTopics);
        if(result.conceptId)lastTopics=[result.conceptId];
        const localStructured=["draft-knowledge","draft-comparison","catalog","verified-calculation","cache-hit","central-saved","central-hit","step-review"].includes(result.kind);
        const selectedDraft=!localStructured&&openContract?.selectedExplanation(question,selected());
        const local=selectedDraft?answerRow(selectedDraft,true,"شرح أصلي من الدروس المحددة، قيد مراجعة مدرس.","محتوى الدروس المحددة · قيد المراجعة"):answerRow(result.text,localStructured,"",result.kind==="draft-knowledge"?"محتوى المقرر · قيد المراجعة":(["verified-calculation","cache-hit","central-saved","central-hit"].includes(result.kind)?"حساب محقّق":""));
        const append=row=>{medStepAIConversation.push(row);token.tail=row;render();};
        if(!requestQuestion||typeof window.medStepConfirm!=="function"){append(local);return;}
        // Display one final assistant message, never a canned fallback followed
        // by another answer. Consent and response belong to this exact chat/selection.
        pending=token;render();
        try{
          const consent=await confirmInOriginal("هل تسمح لنُوى بإرسال سؤالك وسياق الدرس المحدد فقط إلى محرك الذكاء الاصطناعي؟ لا تدخل بيانات شخصية. لن تُرسل المحادثة أو تُحفظ المسودة في الذاكرة المشتركة.","شرح ذكي من نُوى");
          if(!live(token))return;
          if(consent!==true){append(local);return;}
          thinking("نُوى يشرح لك خطوة خطوة");
          const data=await schoolServices.openMath(requestQuestion,true);
          if(!live(token))return;
          if(!openContract.validOpenMathResponse(data,requestQuestion))throw Error("invalid draft");
          const titles=openContract.draftContextLabels(data.contextIds);
          if(data.contextIds.length)lastTopics=data.contextIds;
          const draft=data.text+
            (data.candidate?"\n\n### صياغة مقترحة للتحقق الحسابي\n"+data.candidate+"\nقارنها بسؤالك الأصلي؛ إذا تطابقت المعطيات أرسلها للتحقق.":"");
          const note=(data.kind==="draft"?"مسودة من الذكاء الاصطناعي — لم تُتحقق صحتها آلياً أو من مدرس":data.kind==="clarify"?"نُوى بحاجة لتوضيح":"السؤال خارج نطاق الرياضيات المدرسية")+
            (titles.length?" · سياق الدروس: "+titles.join("، "):" · لا يوجد شرح مجهز مطابق في قاعدة المحتوى.")+
            " · لم تُحفظ هذه الإجابة في الذاكرة المركزية.";
          append(answerRow(draft,true,note,data.kind==="draft"?"شرح ذكي · يحتاج مراجعة":""));
        }catch(e){if(live(token)){
          const notice=e?.code==="open_ai_limited"?"وصلنا للحد التجريبي للذكاء الاصطناعي أو يلزم الانتظار قليلاً.":"تعذّر الاتصال بمحرك الذكاء الاصطناعي حالياً.";
          if(localStructured||selectedDraft)append({...local,sourceNote:[notice,local.sourceNote].filter(Boolean).join(" · ")});
          else append(answerRow(notice+" جرّب مرة أخرى أو حدد الدرس. لم تُحفظ إجابة."));
        }}
        finally{if(pending===token){pending=null;thinking("");}}
      };
      if(schoolServices&&typeof window.medStepConfirm==="function"){
        // School chats exist only in this isolated session. Keep the same
        // confirmation and clear controls, and do not call university sync.
        window.medStepAIClearConversation=async()=>{
          const chat=medStepAICurrentLectureId,conversation=medStepAIConversation;
          if(!await confirmInOriginal("هل تريد مسح المحادثة الحالية مع نَوَى؟ لن تُحذف المقررات أو البطاقات.","مسح المحادثة")||
             chat!==medStepAICurrentLectureId||conversation!==medStepAIConversation)return;
          pending=null;thinking("");knowledge.resetContext();knowledgeChat=null;lastTopics=[];
          if(typeof medStepAIConversationLoadToken!=="undefined")++medStepAIConversationLoadToken;
          medStepAIConversation=[];medStepAIConversationsByLecture[chat]=[];
          if(inputField)inputField.value="";
          render();
        };
      }
      // The opaque sandbox intentionally prohibits form submission. Invoke
      // the local handler from the existing button/Enter, never navigate or
      // relax the form-action policy. Preserve the original appearance.
      document.getElementById("medstepAISearchButton")?.addEventListener("click",event=>{
        event.preventDefault();event.stopImmediatePropagation();void window.medStepAISearchLecture();
      },true);
      document.getElementById("medstepAIQuestion")?.addEventListener("keydown",event=>{
        if(event.key==="Enter"&&!event.isComposing){event.preventDefault();event.stopImmediatePropagation();void window.medStepAISearchLecture();}
      },true);
    }
    // Original PDF/OCR, smart AI, account and PWA functions stay visible,
    // but requests cannot leave the sandbox. Do not navigate external links.
    document.addEventListener("click",event=>{
      const anchor=event.target.closest?.("a[href]");
      if(anchor&&!anchor.hasAttribute("data-open-public-library")&&!anchor.getAttribute("href").startsWith("#")&&!anchor.hasAttribute("download")){
        event.preventDefault();
        window.medStepAlert?.(schoolServices?"هذه المعاينة تسمح فقط بخدمات نُوى المدرسية المعتمدة.":"هذه معاينة محلية، لا يوجد حساب أو اتصال بالخدمات الخارجية.");
      }
    },true);
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",wire,{once:true});else wire();
}

export async function renderUniversitySchoolDesign({authenticated=false}={}){
  const source=await read("index.html");
  // Use the same embedded-account page builder as production, including its
  // original head styles and all original page markup. Only offline services
  // are disconnected and two school labels / medical translator nav adjusted.
  const {studyHtml}=studyPages(source,'<a class="btn btn-ghost" href="/library/">المكتبة العامة</a>','<span class="brand-kicker">SCHOOL LEARNING</span>',true,true);
  let html=studyHtml;
  const translator=/<button\b[^>]*class="main-nav-btn"[^>]*data-view="translator"[^>]*>[\s\S]*?<\/button>/;
  if(!translator.test(html))throw Error("University translator navigation changed");
  html=html.replace(translator,"").replace(/<span>المحاضرات<\/span>/g,"<span>المقررات</span>").replace("<h2>مكتبة المحاضرات</h2>","<h2>مكتبة المقررات</h2>");
  html=html.replace("<head>","<head><meta http-equiv=\"Content-Security-Policy\" content=\""+csp+"\">");
  html=html.replace("</head>",'<style data-school-nuwa> #medstepAIResults .school-nuwa-source-label{display:inline-flex;align-self:flex-start;font:600 .77rem Cairo,sans-serif;color:#a34b16;background:#fff5e9;border:1px solid #f0d5bb;border-radius:999px;padding:3px 11px;margin-block:0 8px;line-height:1.8} #medstepAIResults .nuwa-reading-sheet{font-family:Cairo,sans-serif;line-height:1.95} #medstepAIResults .nuwa-reading-sheet h3,#medstepAIResults .nuwa-reading-sheet h4{font-weight:800} #medstepAIResults .nuwa-reading-sheet .nuwa-callout.is-review{border-inline-start:3px solid #db742f} </style></head>');
  // Declared project originals only, no downloaded public/third-party music or other material.
  const imageMap=new Map();
  for(const path of assetPaths){
    const ext=path.slice(path.lastIndexOf("."));
    imageMap.set(path,dataUrl(mime[ext],await readFile(join(root,path))));
  }
  const legacyMascot=dataUrl("image/jpeg",await readFile(join(root,"medStep AI Dostu Tıp Asistanı.png.jpeg")));
  const embedAssets=text=>{
    text=text.replaceAll("./medStep%20AI%20Dostu%20T%C4%B1p%20Asistan%C4%B1.png.jpeg",legacyMascot);
    for(const [path,uri] of imageMap){
      const pattern=new RegExp("(?<![\\w-])/?"+path.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"(?:\\?[^\\s\\\"'<>)]*)?","g");
      text=text.replace(pattern,()=>uri);
    }
    return text;
  };
  // Preserve both the HTML's inline root style and the exact root CSS with
  // only local asset URLs converted to data URIs. No school imitation CSS.
  const cssPaths={"/style.css":"style.css","/medstep-nuwa-map.css":"medstep-nuwa-map.css","/library/library.css":"auth-preview/public-library/library.css"};
  const cssCache=new Map();
  html=await replaceAsync(html,/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,async(tag,url)=>{
    const name="/"+url.replace(/^\//,"").split("?")[0];
    if(!cssPaths[name])return ""; // optional remote PDF/math packages are not needed for visual review
    if(cssCache.has(name))return ""; 
    const source=await read(cssPaths[name]);cssCache.set(name,source);
    return "<style data-university-source=\""+cssPaths[name]+"\">"+embedAssets(source)+"</style>";
  });
  // Remove preloads, manifest, PWA, live auth and remote PDF/OCR providers.
  html=html.replace(/<link\b[^>]*rel="(?:preload|manifest)"[^>]*>/g,"")
    .replace(/<script\b[^>]*src="(?:https?:[^"]+|pwa\.js[^"]*|\/account\/home\.js[^"]*|\/library\/view\.mjs[^"]*)"[^>]*>\s*<\/script>/g,"");
  const used=[];
  html=await replaceAsync(html,/<script\b[^>]*src="([^"]+)"[^>]*>\s*<\/script>/g,async(tag,url)=>{
    const path=url.replace(/^\//,"").split("?")[0];
    if(!localScripts.includes(path))throw Error("Unexpected script in university page: "+path);
    used.push(path);
    const source=await read(path);
    const tagFor=(file,script)=>'<script data-university-source="'+file+'" src="'+jsUrl(embedAssets(script))+'"></script>';
    // Source focus runtime normally lazy-loads these; offline export includes
    // the exact original scripts before the original rig.
    if(path==="medstep-focus-study-rig.js")return tagFor("three-studio.js",await read("three-studio.js"))+tagFor("nawa-live.js",await read("nawa-live.js"))+tagFor(path,source);
    return tagFor(path,source);
  });
  if(JSON.stringify(used)!==JSON.stringify(localScripts))throw Error("University script order changed");
  // Inline HTML asset paths are original artwork / original fonts.
  html=embedAssets(html);
  const seed=qjson(schoolFixture());
  html=html.replace(/<body\b[^>]*>/,tag=>tag+"<script>("+memoryBootstrap.toString()+")("+seed+");</script>");
  const knowledge=qjson(knowledgeSnapshot());
  if(authenticated){
    // Same exact generated UI, same sandbox/CSP. Only a narrow postMessage
    // service is added; the parent substitutes a fresh nonce when authorized.
    const script="(()=>{const snapshot="+knowledge+";const makeKernel=()=>("+createSchoolKnowledge.toString()+")(snapshot,undefined,("+createVerifiedLimits.toString()+")(("+createStructuredMath.toString()+")()));const services=("+connectSchoolFrame.toString()+")(\"__MEDSTEP_SCHOOL_BRIDGE_NONCE__\");const contract=("+createOpenMathContract.toString()+")(snapshot,makeKernel);("+schoolLocalControls.toString()+")(makeKernel(),services,contract);})();";
    html=html.replace("</body>",()=>"<script>"+script+"</script></body>");
  }else html=html.replace("</body>",()=>"<script>("+schoolLocalControls.toString()+")(("+createSchoolKnowledge.toString()+")("+knowledge+",undefined,("+createVerifiedLimits.toString()+")(("+createStructuredMath.toString()+")())));</script></body>");
  // Hard isolation boundary: opaque frame, no same-origin access, no forms,
  // no popups, no top navigation, no network. File can be opened offline.
  if(authenticated)return {html,outer:null,used};
  const b64=Buffer.from(html).toString("base64");
  const outer='<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+"; frame-src 'self' data: blob:"+'"><title>MedStep — معاينة الواجهة المدرسية الأصلية</title><style>html,body{height:100%;margin:0;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style></head><body><iframe id="medstep-school" sandbox="allow-scripts allow-downloads" allow="fullscreen" title="واجهة MedStep المدرسية"></iframe><script>const bytes=Uint8Array.from(atob("'+b64+'"),c=>c.charCodeAt(0));document.getElementById("medstep-school").srcdoc=new TextDecoder().decode(bytes);</script></body></html>';
  return {html,outer,used};
}
async function replaceAsync(source,regex,callback){const matches=[...source.matchAll(regex)];const replaces=await Promise.all(matches.map(m=>callback(...m)));let i=0;return source.replace(regex,()=>replaces[i++]);}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const output=process.argv[2];if(!output)throw Error("Specify an output HTML file");
  const {outer}=await renderUniversitySchoolDesign();await writeFile(output,outer);
  console.log("Original university interface exported as an isolated school preview:",output);
}
