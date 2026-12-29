// Visual baseline: run the original MedStep university application, not a
// reproduction of its components. This export is intentionally offline and
// isolated from university accounts and from the authenticated school pilot.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { studyPages } from "../auth-preview/study-html.mjs";
import { mathCatalog } from "./math-catalog.mjs";
import { curriculum } from "./preview-content.mjs";
import { draftUnits, knowledgeSnapshot } from "./knowledge-catalog.mjs";
import { createStructuredMath } from "./structured-math.mjs";
import { createVerifiedLimits } from "./verified-limits.mjs";
import { createSchoolKnowledge } from "./knowledge-engine.mjs";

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
    const title=mathCatalog.books.flatMap(b=>b.units).flatMap(u=>u.lessons).find(x=>x.id===l.id)?.title??l.id;
    const body=l.concepts.map(c=>[c.title,c.goal,...c.blocks.map(b=>b.type==="example"?b.title+"\n"+b.steps.join("\n"):b.text)].join("\n")).join("\n\n");
    return {id:"school-"+l.id,name:title,subject:"الرياضيات",type:"text/plain",sizeKB:Math.max(1,Math.ceil(Buffer.byteLength(body)/1024)),dataUrl:textUrl("مسودة تعليمية أصلية — للمراجعة\n\n"+body),createdAt:"2026-01-01T00:00:00.000Z"};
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

function schoolLocalControls(knowledge){
  // Same dialog, same original chat renderer and original send button.
  // Response generation is versioned, bounded local retrieval and exact arithmetic.
  const wire=()=>{
    const account=document.getElementById("studentAccountTrigger"),dialog=document.getElementById("studentAccountDialog");
    if(account&&dialog){
      account.setAttribute("aria-label","ملفي الشخصي");
      document.getElementById("studentAccountName").textContent="طالب مدرسي";
      document.getElementById("studentAccountEmail").textContent="—";
      document.getElementById("studentAccountVerification").textContent="معاينة محلية دون حساب";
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
    // menus, full-screen, close and character trigger. No cloud calls.
    if(typeof medStepAIRenderConversation==="function"&&typeof medStepAISearchLecture==="function"){
      let knowledgeChat=null;
      window.medStepAISearchLecture=async function(){
        const input=document.getElementById("medstepAIQuestion"),question=input?.value.trim();
        if(!question)return;
        // Reset dialect follow-up context on a changed or cleared chat.
        const chat=medStepAICurrentLectureId;
        if(knowledgeChat!==chat||medStepAIConversation.length===0)knowledge.resetContext();
        knowledgeChat=chat;
        const answer=knowledge.ask(question).text;
        input.value="";
        medStepAIConversation.push({role:"user",text:question,savedAt:new Date().toISOString()},{role:"assistant",text:answer,verbatim:true,savedAt:new Date().toISOString()});
        medStepAIConversationsByLecture[medStepAICurrentLectureId]=medStepAIConversation.slice(-30);
        medStepAIRenderConversation();medStepAISyncSendButton();
      };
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
        window.medStepAlert?.("هذه معاينة محلية، لا يوجد حساب أو اتصال بالخدمات الخارجية.");
      }
    },true);
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",wire,{once:true});else wire();
}

export async function renderUniversitySchoolDesign(){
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
  html=html.replace("</body>","<script>("+schoolLocalControls.toString()+")(("+createSchoolKnowledge.toString()+")("+knowledge+",undefined,("+createVerifiedLimits.toString()+")(("+createStructuredMath.toString()+")())));</script></body>");
  // Hard isolation boundary: opaque frame, no same-origin access, no forms,
  // no popups, no top navigation, no network. File can be opened offline.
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
