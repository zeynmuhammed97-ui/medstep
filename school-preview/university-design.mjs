// Visual baseline: run the original MedStep university application, not a
// reproduction of its components. Standalone export remains offline; the
// opt-in authenticated variant adds only a credential-free private math port.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { studyPages } from "../auth-preview/study-html.mjs";
import { mathCatalog } from "./math-catalog.mjs";
import { curriculum } from "./preview-content.mjs";
import { draftUnits, unitCrosswalk, knowledgeSnapshot } from "./knowledge-catalog.mjs";
import { createStructuredMath } from "./structured-math.mjs";
import { createVerifiedLimits } from "./verified-limits.mjs";
import { createSchoolKnowledge } from "./knowledge-engine.mjs";
import { createOpenMathContract } from "./open-math-assistant.mjs";
import { createContextualTutor } from "./contextual-tutor.mjs";
import { createFoundationTutor, foundationTopics } from "./math-foundations.mjs";
import { createSchoolPractice, schoolThinkingLabel } from "./school-practice.mjs";
import { createSchoolIntent } from "./school-intent.mjs";
import { createCurriculumPageIndex } from "./curriculum-page-index.mjs";
import { createCurriculumTutor } from "./curriculum-tutor.mjs";
import { curriculumPilotBundles } from "./curriculum-pilot-data.mjs";
import { createSchoolGraphEngine } from "./school-graph-engine.mjs";
import { createSchoolMathFormatter } from "./school-chat-math.mjs";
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
  if(seed.medstep_lectures){
    const lessons=JSON.parse(seed.medstep_lectures);
    let changed=false;
    for(const lesson of lessons)if(typeof lesson.schoolText==="string"){
      const bytes=new TextEncoder().encode(lesson.schoolText);
      let binary="";for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      lesson.dataUrl="data:text/plain;charset=utf-8;base64,"+btoa(binary);delete lesson.schoolText;changed=true;
    }
    if(changed)seed.medstep_lectures=JSON.stringify(lessons);
  }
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

export function schoolLocalControls(knowledge,schoolServices=null,openContract=null,mathFormatter=null,foundationTutor=null,practiceTutor=null,thinkingLabel=null,schoolIntent=null,curriculumReady=null){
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
      let book=schoolIntent?.bookSession?.();
      let positionId=null,smartSession=null;
      let knowledgeChat=null,pending=null,memorySaving=null,lastTopics=[],lastGraph=null,exampleSequence=0;
      const selected=()=>typeof medStepAISelectedLectureIds==="undefined"?[]:medStepAISelectedLectureIds.slice();
      const selectionKey=()=>JSON.stringify(selected());
      const live=t=>t.selection===selectionKey()&&t.chat===medStepAICurrentLectureId&&t.conversation===medStepAIConversation&&t.tail===medStepAIConversation.at(-1)&&
        (typeof medStepAIConversationLoadToken==="undefined"||t.loadToken===medStepAIConversationLoadToken);
      const thinking=label=>{if(typeof medStepAISetThinkingState==="function")medStepAISetThinkingState(label);};
      const render=()=>{
        if(medStepAIConversation.length>30)medStepAIConversation.splice(0,medStepAIConversation.length-30);
        if(positionId&&book?.learning&&knowledgeChat===medStepAICurrentLectureId+"|"+selectionKey()&&medStepAIConversation.at(-1)?.role==="assistant"){
          const turns=[];
          for(const row of medStepAIConversation.slice(-30).reverse()){
            const text=String(row.text||"");
            if(/@|(?:[0-9٠-٩][ -]?){8}|password|bearer |token|كلمه المرور|كلمة السر|رمز التحقق/i.test(text))continue;
            const pair=[Number(row.role==="assistant"),text];
            if(JSON.stringify([pair,...turns]).length>6700)break;
            turns.unshift(pair);
          }
          const state=book.checkpoint()||[0,0,0,0,0,0];
          schoolServices.writeBook(positionId,[...state,{skills:book.learning(),topics:lastTopics.slice(0,4),practice:practiceTutor?.checkpoint?.()??null,turns}]);
        }
        medStepAIConversationsByLecture[medStepAICurrentLectureId]=medStepAIConversation.slice(-30);
        medStepAIRenderConversation();medStepAISyncSendButton();

      };
      const answerRow=(text,structured=false,sourceNote="",schoolLabel="")=>{
        const notes=[];
        let body=String(text??"").replace(/\n\nمرجع نطاق الدرس:[\s\S]*$/u,m=>{notes.push(m.trim());return "";})
          .replace(/ هذا حل حسابي آلي وليس حلاً وزارياً منقولاً\./gu,m=>{notes.push(m.trim());return "";})
          .replace(/(?:^|\n)(?:حُفظت المعطيات الرقمية والنتيجة في ذاكرة هذه الجلسة\.|استُرجعت النتيجة المحفوظة في هذه الجلسة\.|تم حفظ النتيجة الموثوقة في ذاكرة نُوى المركزية\.|استُرجعت النتيجة الموثوقة من ذاكرة نُوى المركزية\.|تعذّر تأكيد التخزين المركزي؛ النتيجة محققة محلياً فقط\.)/gu,m=>{notes.push(m.trim());return "";})
          .replace(/\nهذا شرح تعليمي أصلي قيد مراجعة مدرس\./gu,m=>{notes.push(m.trim());return "";})
          .replace(/ ما خزّنت خطواتك بالذاكرة المشتركة\./gu,m=>{notes.push(m.trim());return "";});
        return {role:"assistant",text:body.trim(),verbatim:!structured,sourceNote:[sourceNote,...notes].filter(Boolean).join(" · "),schoolLabel,savedAt:new Date().toISOString()};
      };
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
      inputField?.setAttribute?.("maxlength","1000");
      const results=document.getElementById("medstepAIResults");
      if(results&&mathFormatter){
        if(typeof medStepAIFormatInlineText==="function")window.medStepAIFormatInlineText=mathFormatter.format;
        const originalRender=medStepAIRenderConversation;
        const subjects=[{id:"math",label:"الرياضيات"}];let subjectId="math";
        if(typeof medStepAIUpdateLectureSourcePicker==="function")window.medStepAIUpdateLectureSourcePicker=function(){
          const button=document.getElementById("medstepAILectureSourceButton"),count=document.getElementById("medstepAILectureSourceCount"),panel=document.getElementById("medstepAILectureSourcePanel"),list=document.getElementById("medstepAILectureSourceList");
          if(!button||!panel||!list)return;
          const subject=subjects.find(s=>s.id===subjectId)||subjects[0];
          if(count)count.textContent=subject.label;
          button.title="اختيار المادة";button.setAttribute("aria-label","اختيار المادة: "+subject.label);
          button.setAttribute("aria-expanded",String(!panel.hidden));
          const heading=panel.querySelector(".medstep-ai-source-panel-head");
          if(heading){const title=document.createElement("strong");title.textContent="اختر المادة";heading.replaceChildren(title);}
          const footer=panel.querySelector(":scope > p");if(footer)footer.remove();
          list.replaceChildren();
          for(const item of subjects){
            const option=document.createElement("button");option.type="button";option.className="school-subject-option";option.textContent=item.label;
            option.setAttribute("aria-pressed",String(item.id===subjectId));
            option.addEventListener("click",()=>{
              if(item.id!==subjectId){subjectId=item.id;knowledge.resetContext();foundationTutor?.reset();practiceTutor?.reset();book=schoolIntent?.bookSession?.();lastGraph=null;lastTopics=[];exampleSequence=0;knowledgeChat=null;}
              panel.hidden=true;button.setAttribute("aria-expanded","false");button.focus();
            });list.append(option);
          }
        };
        window.medStepAIUpdateLectureSourcePicker?.();
        const avatar=()=>document.querySelector("#medstepAIDialog .medstep-ai-brand-avatar img")?.cloneNode(true);
        const updatePresentation=()=>{
          if(!medStepAIConversation.length){
            const welcome=document.createElement("section");welcome.className="school-nuwa-welcome";
            const image=avatar();if(image){image.alt="";welcome.append(image);}
            const title=document.createElement("h3");title.textContent="أهلاً! كيف فيني ساعدك تدرس؟";
            const note=document.createElement("p");note.textContent="شو حابب ندرس اليوم؟ بحسابك منحتفظ بآخر 30 رسالة كحد أقصى مع تقدّمك. تجنّب كتابة بيانات شخصية.";
            const prompts=document.createElement("div");prompts.className="school-nuwa-prompts";
            for(const [label,question] of [
              ["خلينا ندرس موضوع جديد","بدي ادرس موضوع جديد"],
              ["ساعدني بحل مسألة","ساعدني بحل مسألة"],
              ["اختبرني وشوف مستواي","اختبرني وشوف مستواي"]
            ]){
              const button=document.createElement("button");button.type="button";button.textContent=label;
              button.addEventListener("click",()=>{if(inputField){inputField.value=question;medStepAISyncSendButton();void window.medStepAISearchLecture();inputField.focus();}});
              prompts.append(button);
            }
            welcome.append(title,note,prompts);
            if(schoolServices?.features?.()?.openMath&&openContract){
              const smart=document.createElement("button");
              smart.type="button";smart.textContent="تفعيل الشرح الذكي لهالمحادثة";
              smart.addEventListener("click",()=>{if(inputField&&!inputField.value.trim()){inputField.value="فعل الشرح الذكي";void window.medStepAISearchLecture();}});
              welcome.append(smart);
            }results.append(welcome);return;
          }
          results.querySelectorAll(".medstep-ai-chat-row").forEach((row,i)=>{
            const message=medStepAIConversation[i];if(!message)return;
            const target=row.querySelector(".medstep-ai-chat-content"),label=row.querySelector(".medstep-ai-chat-label");
            if(!target)return;
            if(message.role==="assistant"){
              const image=avatar();if(image&&label){image.className="school-nuwa-message-avatar";image.alt="";label.prepend(image);}
              // Retain a single honest, compact status; full provenance is
              // still available on request, not repeated above every paragraph.
              // Disclose technical provenance only on request. An unverified
              // generated answer still has a compact, honest visible warning.
              const source=target.querySelector(".medstep-ai-chat-source");
              const details=target.querySelector(".nuwa-source-disclosure");
              const summary=details?.querySelector("summary");
              if(summary){summary.textContent="تفاصيل الإجابة";summary.classList.add("school-nuwa-source-summary");details.open=false;}
              if(source&&!summary)source.hidden=true;
              const labelText=message.schoolLabel||"";
              const unverified=/يحتاج مراجعة|قيد المراجعة|قيد مراجعة|غير متحقق/.test(labelText);
              const badgeText=unverified?"شرح غير متحقق منه":/حساب محقّق|مثال محسوب|رسم محسوب|شرح نُوى/.test(labelText)?"شرح نُوى":"";
              if(badgeText){
                const badge=document.createElement("span");badge.className="school-nuwa-source-label";badge.textContent=badgeText;
                badge.dataset.kind=unverified?"review":"verified";
                if(label)label.after(badge);else target.prepend(badge);
              }
              const figures=message.schoolGraph?[mathFormatter.graphForQuestion(message.schoolGraph)]:
                (Array.isArray(message.schoolGraphs)?message.schoolGraphs.slice(0,2).map(spec=>mathFormatter.graphSpec?.(spec)):[]);
              for(const graph of figures.filter(Boolean)){
                const figure=document.createElement("div");figure.className="school-graph-container";
                if(message.schoolExtraGraph){const heading=document.createElement("h5");heading.className="school-graph-heading";heading.textContent="مثال بياني إضافي";figure.append(heading);}
                const inner=document.createElement("div");inner.innerHTML=graph.html;
                const caption=inner.querySelector("figcaption");
                if(caption&&graph.spec?.expression){caption.innerHTML=mathFormatter.renderFormula("y="+graph.spec.expression);if(graph.spec.point){const note=document.createElement("small");note.textContent="قيمة خاصة عند النقطة ("+graph.spec.point.join(", ")+")";caption.append(note);}}
                figure.append(inner);target.append(figure);
              }
              // A reading-sheet table of contents is useful only for long replies.
              target.querySelectorAll(".nuwa-reading-sheet details").forEach(d=>{
                if(d.querySelector("summary")?.textContent.trim()==="محاور الرد"&&d.querySelectorAll("[data-reading-target]").length<4)d.hidden=true;
              });
            }
            if(message.role==="user"||message.verbatim){
              const bubble=row.querySelector(".medstep-ai-chat-bubble");
              if(bubble)bubble.innerHTML=String(message.text??"").split(/\r?\n/).map(mathFormatter.format).join("<br>");
            }
          });
        };
        window.medStepAIRenderConversation=function(){originalRender();updatePresentation();};
        window.medStepAIRenderConversation();
      }
      window.medStepAISearchLecture=async function(){
        const input=document.getElementById("medstepAIQuestion");let question=input?.value.trim();
        if(!question)return;
        if(pending&&live(pending))return;
        if(pending){pending=null;thinking("");}
        const chat=medStepAICurrentLectureId;
        const contextKey=chat+"|"+selectionKey();
        const entering=knowledgeChat!==contextKey||medStepAIConversation.length===0;
        if(entering){smartSession=null;positionId=null;knowledge.resetContext();foundationTutor?.reset();practiceTutor?.reset();book=schoolIntent?.bookSession?.();lastGraph=null;lastTopics=[];exampleSequence=0;}
        knowledgeChat=contextKey;
        const userRow={role:"user",text:question,savedAt:new Date().toISOString()};
        const features=schoolServices?.features()??{};
        const useMemory=features.memory===true&&!memorySaving&&!!knowledge.prepareProblem(question);
        // Offline/local responses stay synchronous up to rendering as before.
        // The remote path captures the exact chat and row; late responses
        // cannot be appended to a different or cleared conversation.
        input.value="";
        medStepAIConversation.push(userRow);
        const token={chat,selection:selectionKey(),conversation:medStepAIConversation,tail:userRow,loadToken:typeof medStepAIConversationLoadToken==="undefined"?null:medStepAIConversationLoadToken};
        if(curriculumReady){
          const ready=curriculumReady;pending=token;render();thinking("جاري فتح فهرس الكتب");
          try{await ready;}finally{curriculumReady=null;if(pending===token){pending=null;thinking("");}}
          if(!live(token))return;
        }
        let restoredTurns=false;
        if(entering&&schoolServices?.bookKey){
          pending=token;
          try{
            const id=await schoolServices.bookKey(contextKey);
            const state=await schoolServices.readBook(id);
            if(!live(token))return;
            positionId=id;
            book?.resume?.(state?.slice(0,6));
            const saved=state?.[6];
            if(saved&&book?.restoreLearning?.(saved.skills)){
              lastTopics=saved.topics.slice();
              practiceTutor?.resume?.(saved.practice);
              restoredTurns=medStepAIConversation.length===1&&saved.turns.length>0;
              if(restoredTurns)medStepAIConversation.unshift(...saved.turns.map(([role,text])=>({role:role?"assistant":"user",text,verbatim:true})));
            }
          }finally{if(pending===token)pending=null;}
        }
        // Interpret only a short acceptance of the immediately preceding offer.
        // Never replay assistant text or transmit it as part of a new request.
        const previous=medStepAIConversation.at(-2);
        const plain=x=>String(x||"").normalize("NFKC").replace(/[ً-ْـ*]/g,"").replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[،,!.؟?]+/g," ").trim().replace(/\s+/g," ");
        const reply=plain(question);
        const smart=()=>smartSession?.key===contextKey&&smartSession.conversation===medStepAIConversation&&features.openMath===true;
        const activate=/^(?:فعل|شغل) (?:الشرح الذكي|الذكاء|الذكاء الاصطناعي)$/.test(reply);
        if(activate||/^(?:اوقف|وقف|الغي|طفي) (?:الشرح الذكي|الذكاء|الذكاء الاصطناعي)$/.test(reply)){
          if(!activate)smartSession=null;
          else if(!smart()&&features.openMath&&openContract&&typeof window.medStepConfirm==="function"){
            pending=token;render();
            try{
              const ok=await confirmInOriginal("لهالمحادثة حتى تبديلها أو إعادة التحميل، هل تسمح بإرسال أسئلتك الرياضية وصفّك وسياق الدرس ومقتطف من الكتاب أو ردّ نُوى السابق عند المتابعة إلى Cloudflare أو Groq؟ تجنّب البيانات الشخصية. للإلغاء اكتب «أوقف الذكاء».","تفعيل الشرح الذكي");
              if(!live(token))return;
              if(ok===true)smartSession={history:[],key:contextKey,conversation:medStepAIConversation};
            }finally{if(pending===token)pending=null;}
          }
          medStepAIConversation.push(answerRow(smart()?"الشرح الذكي مفعّل لهالمحادثة. للإلغاء اكتب «أوقف الذكاء».":activate?"الشرح الذكي غير مفعّل. فيك تتابع محلياً.":"أوقفت الموافقة التلقائية. رح أطلب إذنك قبل أي إرسال جديد."));
          render();return;
        }
        if(previous?.role==="assistant"&&(!entering||restoredTurns)&&/^(?:لا|لا شكرا|لا شكرا الك|مو هلق|بعدين|(?:(?:نعم|اي|ايه|ايوه|تمام|اكيد|ماشي|يلا|طيب|موافق)(?: |$))*(?:(?:اعطيني|عطيني|هات|ابعتلي|بدي|بلش)(?: (?:ياهن|يلا|كمان|لو سمحت))?)?)$/.test(reply)&&reply){
          const offer=plain(String(previous.text).trim().split(/[\n.!؟?]+/).filter(x=>x.trim()).at(-1)).slice(-220);
          const drills=offer.match(/(?:تحب|بتحب|حابب|بدك|رايك|اعطيك|عطيك|نعمل|نجرب|نحل|نتدرب|نتمرن).*?(?:(\d{1,2}|ثلاثه?|تلاته?|خمسه?) )?(?:اسئله|تمارين|تدريبات|مسائل|تتمرن|تتدرب)/);
          if(drills){
            if(/^(?:لا|مو هلق|بعدين)/.test(reply)){
              medStepAIConversation.push(answerRow("تمام، منوقف هون. فيك ترجع للتمارين بأي وقت."));render();return;
            }
            if(/(?: او | ولا | ام |امثله|اعيد الشرح)/.test(offer)){
              medStepAIConversation.push(answerRow("أي خيار قصدك؟ اكتب «تمارين» أو سمّي الخيار التاني."));render();return;
            }
            const count=/^(ثلاث|تلات)/.test(drills[1])?3:Math.min(10,Number(drills[1])||5);
            question=book?.indexedTopic?"عطيني تمارين من الكتاب":"عطيني "+count+" تمارين "+(/مع الحلول|محلوله/.test(offer)?"مع الحلول":"بدون حلول");
          }
        }
        const oldGrade=book?.grade;
        const solvingPractice=practiceTutor?.checkpoint?.()&&/^حل(?:لي)?\s+(?:رقم\s*)?(?:الاول|الأول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|الكل|[0-9٠-٩]+)[؟!.]*$/.test(question);
        const link=smart()&&!solvingPractice&&!useMemory&&book?.dialogue?.(question,smartSession.history);
        const bookReply=link||solvingPractice?null:book?.turn(question);
        if(smart()&&oldGrade!==book?.grade)smartSession.history=[];

        if(oldGrade!==book?.grade||bookReply){
          knowledge.resetContext();foundationTutor?.reset();practiceTutor?.reset();
          lastGraph=null;lastTopics=book?.lesson?["foundation-fractions"]:[];exampleSequence=0;
        }
        // Prefer the consented tutor for explanations. Keep retrieval, exercises,
        // grading, graphs and exact arithmetic on their deterministic paths.
        const follow=book?.again?.(question)||/^(?:طيب |بس )?(?:ما فهمت|وضحلي|بسطلي|عيد الشرح|اشرحها|اشرحلي اكتر|ليش هيك|بطريقه تانيه|عطيني مثال|اعطيني مثال|فهمني اكتر)(?: |$)/.test(reply);
        const teach=/(?:^|[ ،])(?:اشرح|شرحلي|فهمني|شو يعني|كيف |شلون |ليش |ما هو |ما هي |بدي افهم)/.test(reply);
        const bookText=bookReply?.startsWith("## ")&&book?.indexedTopic&&!/المطلوب|### الحل/.test(bookReply)
          ?(follow?book.material?.():bookReply.split(/### للتدريب|كتاب رياضيات/)[0].trim()):"";
        const prior=smart()&&follow&&previous?.role==="assistant"&&previous.schoolLabel?.startsWith("شرح ذكي")?previous.text.slice(0,320):"";
        const retryLesson=follow&&bookText&&features.openMath&&openContract&&typeof window.medStepConfirm==="function";
        const eligible=link||(smart()||retryLesson)&&(teach||follow)&&(!bookReply||bookText)&&!useMemory&&!knowledge.prepareProblem(question)&&
          !/صفحه|تمرين|تمارين|اسئله|اختبرني|ارسم|حل |[=+*/]/.test(reply)&&!schoolIntent?.wantsGraph(question);
        if(eligible&&(link||!book?.indexedTopic||bookText||prior)){
          const source=(link?(link.reference??book.material()??""):bookText||(prior&&smart()&&smartSession.topic===book?.indexedTopic&&smartSession.reference)||"").slice(0,link?.context?180:490);
          const prefix="رياضيات؛ سؤال الطالب: ";
          const body=question+(link?" — "+link.task+"\nسياق سابق من نُوى: "+link.context:follow?" — غيّر أسلوب الشرح بمثال مبسط وخطوة واحدة وسؤال قصير. لا تكرر النص ولا تطلب اسم الدرس الموجود.":"")+(book?.grade?" (الصف "+book.grade+")":"")+
            (source?"\nمرجع الدرس الوحيد: "+source:"")+(prior?"\nمقتطف الرد السابق للمتابعة: "+prior:"");
          const request=prior?(prefix+body).slice(0,1000).trim():prefix+body;
          if(request.length<=1000&&openContract.validOpenMathRequest?.({question:request,consent:true})){
            pending=token;render();thinking("جاري إعداد الشرح");
            try{
              if(!smart()){
                const ok=await confirmInOriginal("أرسل طلب التوضيح ومقتطف الدرس إلى Cloudflare أو Groq لشرح مختلف؟ يمكنك الرفض للمتابعة محلياً.","شرح بطريقة ثانية");
                if(!live(token))return;
                if(ok!==true){medStepAIConversation.push(answerRow(bookReply,true));render();return;}
              }
              const data=await schoolServices.openMath(request,true);
              if(!live(token))return;
              if(data.kind==="draft"&&openContract.validOpenMathResponse(data,request)&&(!follow||plain(data.text)!==plain(previous?.text)&&!/شو (?:هو )?(?:الدرس|الموضوع)|ما وصلني اي موضوع|حدد (?:الدرس|الموضوع)/.test(plain(data.text)))){
                if(smart()){smartSession.history=[...smartSession.history.slice(-11),{text:data.text,reference:source}];smartSession.reference=source;smartSession.topic=book?.indexedTopic;}
                if(data.contextIds.length&&!source)lastTopics=data.contextIds;
                const note=(source?source.split("\n")[0].replace(/^## /,"")+" · ":"")+"شرح ذكي يحتاج مراجعة"+(smart()?" · للإلغاء اكتب «أوقف الذكاء»":"");
                medStepAIConversation.push(answerRow(data.text,true,note,"شرح ذكي"));
                render();return;
              }
            }catch{if(!live(token))return;}
            finally{if(pending===token){pending=null;thinking("");}}
            // Do not submit the same turn a second time after a provider failure.
            if(!bookReply){
              const fallback=foundationTutor?.reply(question,knowledge.ask(question),lastTopics);
              medStepAIConversation.push(answerRow(fallback?.text||"تعذّر الشرح الذكي حالياً. حدّد صفحة من كتابك لنشتغل عليها محلياً.",true,"تعذّر الشرح الذكي، المتابعة محلية."));render();return;
            }
          }
        }
        if(bookReply){
          medStepAIConversation.push(answerRow(bookReply,true));
          render();return;
        }
        const allowGraph=schoolIntent?.wantsGraph(question)??/^(?:ارسم|أرسم)/.test(question);
        const graph=allowGraph?mathFormatter?.graphForQuestion?.(question):null;
        // Execute well-defined multi-intent requests locally in order. If a
        // clause is not supported, keep the useful partial result and route
        // the entire original question through the existing consented path.
        const plan=schoolIntent?.plan(question);
        let compound=null;
        if(plan&&practiceTutor&&foundationTutor){
          compound=schoolIntent.executeLocal(question,{knowledge,foundationTutor,practiceTutor,lastGraph,lastTopics});
          if(compound?.complete){
            lastTopics=compound.contextIds;
            medStepAIConversation.push({...answerRow(compound.text,true,"شرح تدريبي أصلي وتمارين بمفاتيح محلية؛ لا تُنسب إلى الوزارة.","شرح من المقرر · قيد المراجعة"),...(compound.graphs.length?{schoolGraphs:compound.graphs}:{})});render();return;
          }
        }
        if(graph&&!compound&&!/(?:اشرح|فسر|فسّر|وضح|حلل|حلّل|ادرس|أدرس|ناقش|استنتج|احسب)/u.test(question)){
          lastGraph=graph.spec||null;
          lastTopics=[lastGraph?.expression?.includes("/")?"foundation-rational":/exp\(|e\^/.test(lastGraph?.expression||"")?"foundation-exp":"foundation-functions"];
          medStepAIConversation.push({...answerRow(graph.text,false,"","رسم محسوب"),schoolGraph:question});render();return;
        }
        let result;
        if(useMemory&&!compound){
          pending=token;render();thinking(thinkingLabel?.(question)||"جاري حساب الإجابة");
          try{result=await knowledge.askWithCentralMemory(question,p=>schoolServices.memory(p));}
          finally{if(pending===token){pending=null;thinking("");}}
          if(!live(token))return;
        }else result=compound?{kind:"unavailable",text:"ما قدرت نفّذ هذا الطلب المركب محلياً. خلينا نحدد الجزء الذي نبدأ به.",conceptId:null}:knowledge.ask(question);
        const priorTopics=lastTopics.slice();
        const foundation=!compound&&foundationTutor?.reply(schoolIntent?.kind(question)==="teach"&&!/بالتفصيل|برهان|طريقة ثانية|بطريقة جديدة|بأسلوب جديد|من الكتاب|صفحة/.test(question)?schoolIntent.teachingLookup(question):question,result,priorTopics);
        // Existing exact central calculations win, even if a broader local
        // topic matcher might otherwise interpret their text.
        const exact=["verified-calculation","cache-hit","central-saved","central-hit","step-review"].includes(result.kind);
        const practice=!compound&&!exact&&practiceTutor?.reply(question,priorTopics,lastGraph);
        if(practice){
          if(practice.contextIds.length)lastTopics=practice.contextIds;
          medStepAIConversation.push(answerRow(practice.text,true,"تمارين أصلية مولّدة محلياً؛ لا تُنسب إلى الوزارة.",practice.kind==="practice"?"شرح نُوى":""));render();return;
        }
        if(foundation&&!exact){
          lastTopics=foundation.contextIds.length?foundation.contextIds:(foundation.kind==="clarify"?[]:lastTopics);
          if(foundation.graph)lastGraph=foundation.graph;else if(foundation.contextIds.length&&priorTopics.join()!==lastTopics.join())lastGraph=null;
          const verified=foundation.kind==="verified",draft=foundation.kind==="course"||foundation.kind==="foundation";
          const note=verified?"حساب محلي محدد من المعطيات، لا تدقيق وزاري.":draft?"شرح تدريبي أصلي من أساسيات الرياضيات أو محتوى المقرر؛ ليس نقلاً وزارياً معتمداً.":"";
          const row={...answerRow(foundation.text,true,note,verified?"شرح نُوى":draft?"شرح من المقرر · قيد المراجعة":""),...(allowGraph&&foundation.graph?{schoolGraphs:[foundation.graph]}:{})};
          medStepAIConversation.push(row);token.tail=row;render();
          if(verified&&features.memory===true&&!memorySaving&&foundation.problem&&knowledge.verifyProblem(foundation.problem)){
            const problem=knowledge.canonicalProblem(foundation.problem);
            // The answer is already rendered. Shared storage is optional and
            // must never delay the learner or store raw prompts.
            const task=schoolServices.memory(problem).then(data=>{
              if(knowledge.validMemoryResult(problem,data)&&live(token)){
                row.sourceNote+=" · "+(data.source==="central-hit"?"استُرجعت نتيجة موثوقة من الذاكرة المركزية.":"تم حفظ النتيجة الموثوقة في الذاكرة المركزية.");render();
              }
            }).catch(()=>{}).finally(()=>{if(memorySaving===task)memorySaving=null;});
            memorySaving=task;
          }
          return;
        }
        // Only the canonical, bounded graph expression (not chat history) may
        // accompany a pronoun-based follow-up, and only through normal consent.
        const graphExpression=lastGraph?.expression;
        const graphFollowup=/مجال تعريفه|مقارب(?:ه|اته)|نهايت(?:ه|ها)|لهذا التابع|لهالتابع|منحناه|اشرحه|اشرحلي الرسم/.test(question);
        const scopedQuestion=graphFollowup&&typeof graphExpression==="string"&&graphExpression.length<=100&&/^[A-Za-z0-9+*/^(). -]+$/.test(graphExpression)?question+"؛ التابع السابق f(x)="+graphExpression:question;
        const gradeScope=book?.grade?" (الصف "+book.grade+")":"";
        const graded=scopedQuestion.length+gradeScope.length<=1000?scopedQuestion+gradeScope:scopedQuestion;
        const requestQuestion=features.openMath===true&&openContract?.tutoringQuestion(graded,result,priorTopics.length?[]:selected(),priorTopics);
        // A generic example should carry on in the chosen/last clear topic
        // even if the provider is unavailable or the learner declines consent.
        const localExample=!compound&&openContract?.contextualExample?.(question,priorTopics.length?[]:selected(),priorTopics,exampleSequence,result.conceptId);
        if(result.conceptId){if(!priorTopics.includes(result.conceptId))lastGraph=null;lastTopics=[result.conceptId];}
        else if(exact){lastGraph=null;const problem=knowledge.prepareProblem(question);if(problem)lastTopics=[problem.type==="rational-limit"?(typeof problem.point==="number"?"limits-finite-limit":"limits-infinite-limit"):"sequence-"+problem.type];}
        if(localExample){exampleSequence++;lastTopics=localExample.contextIds;}
        const localStructured=!compound&&["draft-knowledge","draft-comparison","catalog","verified-calculation","cache-hit","central-saved","central-hit","step-review"].includes(result.kind);
        const selectedDraft=!compound&&!localStructured&&!localExample&&openContract?.selectedExplanation(question,priorTopics.length?[]:selected(),lastTopics);
        const local=compound?.text?answerRow(compound.text,true,"أُنجزت الأجزاء المتاحة محلياً؛ بقيت أجزاء تحتاج مساعدة إضافية.","شرح جزئي · قيد المراجعة"):localExample?{...answerRow(localExample.text,true,localExample.kind==="computed-example"?"مثال تدريبي محسوب محلياً من شروط الاستمرار، وليس نقلاً من نص وزاري.":"مثال تدريبي أصلي من الدرس، قيد مراجعة مدرس.",localExample.kind==="computed-example"?"مثال محسوب من الدرس":"مثال من المقرر · قيد المراجعة"),...(allowGraph&&localExample.graph?{schoolGraphs:[localExample.graph]}:{})}:
          selectedDraft?answerRow(selectedDraft,true,"شرح أصلي من الدروس المحددة، قيد مراجعة مدرس.","محتوى الدروس المحددة · قيد المراجعة"):answerRow(result.text,localStructured,"",result.kind==="draft-knowledge"?"محتوى المقرر · قيد المراجعة":(["verified-calculation","cache-hit","central-saved","central-hit"].includes(result.kind)?"حساب محقّق":""));
        const append=row=>{
          if(compound?.text&&row.text===local.text&&compound.contextIds.length)lastTopics=compound.contextIds;
          const parsed=mathFormatter?.graphsFromAnswer?.(row.text);
          if(parsed){
            row.text=parsed.text||"انظر إلى الرسم البياني أدناه.";
            if(!allowGraph){delete row.schoolGraphs;delete row.schoolGraph;}
            else if(row.schoolGraphs?.length){/* The computed example carries its own exact plot. */}
            else if(graph){if(graph.spec)row.schoolGraphs=[graph.spec];else row.schoolGraph=question;}
            else if(parsed.specs.length)row.schoolGraphs=parsed.specs;
            else if(row.schoolLabel.startsWith("شرح")||row.schoolLabel.startsWith("محتوى")){
              const example=mathFormatter.teachingExample?.(question,row.text,selected());
              // The fallback example is explicitly labelled, never passed off
              // as the student's own function.
              if(example){row.schoolGraphs=[example];row.schoolExtraGraph=true;}
            }
          }
          if(!allowGraph){delete row.schoolGraphs;delete row.schoolGraph;delete row.schoolExtraGraph;}
          if(row.schoolGraphs?.[0])lastGraph=row.schoolGraphs[0];
          medStepAIConversation.push(row);token.tail=row;render();
        };
        if(localExample||localStructured||(selectedDraft&&(openContract?.genericIntent?.(question)||/^(?:اشرحلي|اشرح|شرح) الدروس المحددة[؟!]?$/.test(question)))||!requestQuestion||typeof window.medStepConfirm!=="function"){append(local);return;}
        // Display one final assistant message, never a canned fallback followed
        // by another answer. Consent and response belong to this exact chat/selection.
        pending=token;render();
        try{
          const consent=smart()||await confirmInOriginal("هل تسمح لنُوى بإرسال سؤالك وسياق الموضوع فقط إلى محرك الذكاء الاصطناعي (Cloudflare أو خدمة Groq البديلة إن لزم)؟ لا تدخل بيانات شخصية. لن تُرسل المحادثة أو تُحفظ المسودة في الذاكرة المشتركة.","شرح ذكي من نُوى");
          if(!live(token))return;
          if(consent!==true){append(local);return;}
          thinking(thinkingLabel?.(question)||"جاري إعداد الإجابة");
          if(memorySaving)await memorySaving;
          if(!live(token))return;
          const data=await schoolServices.openMath(requestQuestion,true);
          if(!live(token))return;
          if(!openContract.validOpenMathResponse(data,requestQuestion))throw Error("invalid draft");
          const titles=openContract.draftContextLabels(data.contextIds);
          if(compound){practiceTutor?.reset();}
          if(data.contextIds.length){if(lastTopics.join()!==data.contextIds.join())lastGraph=null;lastTopics=data.contextIds;}
          const draft=(data.kind==="draft"?data.text:data.text.split(/\r?\n/).filter(line=>!line.trim().startsWith("رسم_تابع:")).join("\n"))+
            (data.candidate?"\n\n### صياغة مقترحة للتحقق الحسابي\n"+data.candidate+"\nقارنها بسؤالك الأصلي؛ إذا تطابقت المعطيات أرسلها للتحقق.":"");
          const note=(data.kind==="draft"?"مسودة من الذكاء الاصطناعي — لم تُتحقق صحتها آلياً أو من مدرس":data.kind==="clarify"?"نُوى بحاجة لتوضيح":"السؤال خارج نطاق الرياضيات المدرسية")+
            (titles.length?" · سياق الدروس: "+titles.join("، "):" · لا يوجد شرح مجهز مطابق في قاعدة المحتوى.")+
            " · لم تُحفظ هذه الإجابة في الذاكرة المركزية.";
          if(smart()&&data.kind==="draft")smartSession.history=[...smartSession.history.slice(-11),{text:draft,reference:book?.material?.()||""}];
          append(answerRow(draft,true,note,data.kind==="draft"?"شرح ذكي · يحتاج مراجعة":""));
        }catch(e){if(live(token)){
          const notice=({
            open_ai_limited:"حصة الذكاء الاصطناعي محدودة مؤقتاً.",
            open_ai_daily_limit:"وصلت للحد اليومي الخاص بالتجربة. يتجدد تلقائياً عند بداية اليوم بتوقيت UTC؛ الدروس والتمارين المحلية ما زالت تعمل.",
            open_ai_cooldown:"انتظر ثانيتين أو ثلاثاً وأعد إرسال السؤال.",

            open_ai_provider_quota:"محركات الذكاء المتاحة وصلت لحد الاستخدام مؤقتاً. الدروس والتمارين المحلية ما زالت تعمل.",
            open_ai_timeout:"استغرق إعداد الإجابة وقتاً أطول من المتوقع.",
            school_timeout:"استغرق إعداد الإجابة وقتاً أطول من المتوقع.",
            open_ai_invalid_reply:"لم يصل شرح صالح للعرض هذه المرة.",
            open_ai_truncated:"لم تكتمل الإجابة؛ جرّب تقسيم السؤال.",
            open_ai_unconfigured:"خدمة الذكاء غير جاهزة حالياً.",
            invalid_open_question:"أحتاج صياغة أوضح للمسألة.",
            invalid_response:"لم تصل إجابة صالحة.",
            connection_unavailable:"تعذّر الاتصال بالشبكة."
          })[e?.code]||"تعذّر الحصول على إجابة من محرك الذكاء حالياً.";
          if(compound?.text||localStructured||selectedDraft||localExample)append({...local,schoolLabel:localExample?(["open_ai_limited","open_ai_daily_limit","open_ai_cooldown","open_ai_provider_quota"].includes(e?.code)?"مثال من المقرر · حصة الذكاء محدودة":"مثال من المقرر · الذكاء غير متاح"):(["open_ai_limited","open_ai_daily_limit","open_ai_cooldown","open_ai_provider_quota"].includes(e?.code)?"شرح من المقرر · حصة الذكاء محدودة":"شرح من المقرر · الذكاء غير متاح"),sourceNote:[notice,local.sourceNote].filter(Boolean).join(" · ")});
          else append(answerRow(notice+(["open_ai_daily_limit","open_ai_cooldown","open_ai_provider_quota"].includes(e?.code)?"":" جرّب مرة أخرى أو وضّح المسألة.")));
        }}
        finally{if(pending===token){pending=null;thinking("");}}
      };
      if(schoolServices&&typeof window.medStepConfirm==="function"){
        // School chats use a private account checkpoint. Keep the same
        // confirmation and clear controls, and do not call university sync.
        window.medStepAIClearConversation=async()=>{
          const chat=medStepAICurrentLectureId,conversation=medStepAIConversation,selection=selectionKey();
          if(!await confirmInOriginal("هل تريد مسح المحادثة الحالية مع نَوَى وتقدّم التدريب المحفوظ فيها؟ لن تُحذف المقررات أو البطاقات.","مسح المحادثة")||
             chat!==medStepAICurrentLectureId||conversation!==medStepAIConversation||selection!==selectionKey())return;
          if(schoolServices?.bookKey){
            const id=await schoolServices.bookKey(chat+"|"+selection);
            if(chat!==medStepAICurrentLectureId||conversation!==medStepAIConversation||selection!==selectionKey())return;
            schoolServices.writeBook(id,null);
          }
          positionId=null;smartSession=null;
          pending=null;thinking("");knowledge.resetContext();foundationTutor?.reset();practiceTutor?.reset();book=schoolIntent?.bookSession?.();lastGraph=null;knowledgeChat=null;lastTopics=[];exampleSequence=0;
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

// The authenticated fast frame keeps the same markup, styles, navigation and
// study logic. Optional focus photography and WebGL code are transported only
// on entering Focus; offline export remains a completely self-contained file.
export function wireSchoolFocusResources(services,placeholderPrefix){
  let promise=null,scriptsPromise=null,assets=null;
  const tokenPattern=new RegExp(placeholderPrefix.replace(/[.*+?^$\{\}()|[\]\\]/g,"\\$&")+"([a-z0-9-]+)","g");
  function replace(value){return String(value).replace(tokenPattern,(whole,id)=>assets?.images?.[id]||whole);}
  function updateImages(){
    for(const img of document.querySelectorAll("img")){
      for(const attr of ["onerror","data-focus-thumb","src"]){
        const value=img.getAttribute(attr);
        if(value&&value.includes(placeholderPrefix)){const next=replace(value);if(next!==value)img.setAttribute(attr,next);}
      }
    }
  }
  function ensure(){
    if(assets)return Promise.resolve(assets);
    if(promise)return promise;
    const focus=document.getElementById("focusView");
    if(focus)focus.dataset.schoolAssets="loading";
    promise=services.focus().then(data=>{
      if(!data||typeof data.images!=="object"||typeof data.scripts!=="object")throw Error("focus assets");
      assets=data;
      for(const [id,url] of Object.entries(data.images)){
        if(/^[a-z0-9-]+$/.test(id)&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url))
          document.documentElement.style.setProperty("--school-focus-"+id,'url("'+url+'")');
      }
      updateImages();
      if(focus)focus.dataset.schoolAssets="ready";
      return data;
    }).catch(error=>{promise=null;if(focus)focus.dataset.schoolAssets="unavailable";throw error;});
    return promise;
  }
  function loadScript(url){
    return new Promise((resolve,reject)=>{
      if(typeof url!=="string"||!url.startsWith("data:text/javascript;charset=utf-8;base64,")){reject(Error("focus script"));return;}
      const el=document.createElement("script");el.async=false;el.onload=resolve;el.onerror=reject;el.src=url;document.head.append(el);
    });
  }
  window.MedStepSchoolFocusScript=()=>scriptsPromise??=(ensure().then(async data=>{
    if(!window.THREE)await loadScript(data.scripts["three-studio"]);
    if(!window.createNawaLive)await loadScript(data.scripts["nawa-live"]);
  }).catch(error=>{scriptsPromise=null;throw error;}));
  function observe(){
    const focus=document.getElementById("focusView");if(!focus)return;
    const start=()=>{if(focus.classList.contains("active"))void ensure().catch(()=>{});};
    new MutationObserver(start).observe(focus,{attributes:true,attributeFilter:["class"]});
    new MutationObserver(()=>{if(assets)updateImages();}).observe(focus,{subtree:true,childList:true,attributes:true,attributeFilter:["src","data-focus-thumb","onerror"]});
    start();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",observe,{once:true});else observe();
}
export async function renderUniversitySchoolDesign({authenticated=false,fast=false,minifySchoolScript=null,compactOriginalSchoolScript=null}={}){
  if(fast&&!authenticated)throw Error("Fast school frame requires the isolated parent service");
  const source=await read("index.html");
  const schoolChatCss=await read("school-preview/school-chat.css");
  const mathRoot=process.env.MEDSTEP_SCHOOL_MATH_DEPS||join(root,"auth-preview");
  let mathEngine="",mathFont="";
  try{
    const dist=join(mathRoot,"node_modules","katex");
    const [source,license]=await Promise.all([readFile(join(dist,"dist","katex.min.js"),"utf8"),readFile(join(dist,"LICENSE"),"utf8")]);
    mathEngine="/*! KaTeX license: "+license.replace(/\*\//g,"* /")+" */\n"+source;
    const [font,fontLicense]=await Promise.all([readFile(join(mathRoot,"school-math.woff2")),readFile(join(mathRoot,"node_modules","@fontsource","stix-two-math","LICENSE"),"utf8")]);
    // A licensed, subsetted MATH font is embedded locally across platforms.
    mathFont="/* "+fontLicense.replace(/\*\//g,"* /")+" */\n@font-face{font-family:'MedStep Math';font-style:normal;font-weight:400;font-display:block;src:url("+dataUrl("font/woff2",font)+") format('woff2');}";

  }catch(error){
    if(process.env.MEDSTEP_REQUIRE_SCHOOL_MATH==="1")throw new Error("Pinned offline school math engine unavailable",{cause:error});
  }
  // Use the same embedded-account page builder as production, including its
  // original head styles and all original page markup. Only offline services
  // are disconnected and two school labels / medical translator nav adjusted.
  const {studyHtml}=studyPages(source,'<a class="btn btn-ghost" href="/library/">المكتبة العامة</a>','<span class="brand-kicker">SCHOOL LEARNING</span>',true,true);
  let html=studyHtml;
  const translator=/<button\b[^>]*class="main-nav-btn"[^>]*data-view="translator"[^>]*>[\s\S]*?<\/button>/;
  if(!translator.test(html))throw Error("University translator navigation changed");
  html=html.replace(translator,"").replace(/<span>المحاضرات<\/span>/g,"<span>المقررات</span>").replace("<h2>مكتبة المحاضرات</h2>","<h2>مكتبة المقررات</h2>");
  html=html.replace("<head>","<head><meta http-equiv=\"Content-Security-Policy\" content=\""+csp+"\">");
  html=html.replace("</head>",()=>'<style data-school-nuwa>'+mathFont+schoolChatCss+'</style></head>');
  // Declared project originals only, no downloaded assets. Photos only used
  // by Focus (and a superseded mascot background) are outside the boot frame.
  const imageMap=new Map(),deferredImages={},deferredScripts={};
  const placeholderPrefix="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==#school-focus-";
  const essential=new Set(["assets/cairo/cairo-arabic-wght-normal.woff2","assets/cairo/cairo-latin-wght-normal.woff2","assets/cairo/cairo-latin-ext-wght-normal.woff2","assets/medstep-wordmark-med.png","assets/medstep-wordmark-step.png","assets/nuwa-home-512.webp","assets/medstep-nuwa-thinking.webp"]);
  const allPaths=[...assetPaths,"./medStep%20AI%20Dostu%20T%C4%B1p%20Asistan%C4%B1.png.jpeg"];
  for(const [i,path] of allPaths.entries()){
    const file=path.startsWith("./medStep%")?"medStep AI Dostu Tıp Asistanı.png.jpeg":path;
    const ext=file.slice(file.lastIndexOf("."));
    const uri=dataUrl(mime[ext],await readFile(join(root,file)));
    imageMap.set(path,{uri,id:"asset-"+i,lazy:fast&&!essential.has(path)});
  }
  const embedAssets=text=>{
    for(const [path,{uri,id,lazy}] of imageMap){
      const escaped=path.replace(/[.*+?^$\{\}()|[\]\\]/g,"\\$&");
      const pattern=new RegExp("(?<![\\w-])/?"+escaped+"(?:\\?[^\\s\\\"'<>)]*)?","g");
      if(lazy){
        // CSS custom properties allow the original rules to remain in place.
        // They can also be used by the rig's inline backgroundImage assignment.
        const css=new RegExp(String.raw`url\(["']?/?${escaped}(?:\?[^\s"'<>)]*)?["']?\)`,"g");
        text=text.replace(css,()=>{deferredImages[id]=uri;return "var(--school-focus-"+id+", none)";});
        text=text.replace(pattern,()=>{deferredImages[id]=uri;return placeholderPrefix+id;});
      }else text=text.replace(pattern,()=>uri);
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
  if(fast)html=html.replace(/<link\b[^>]*rel="(?:icon|apple-touch-icon)"[^>]*>/g,"");
  html=html.replace(/<link\b[^>]*rel="(?:preload|manifest)"[^>]*>/g,"")
    .replace(/<script\b[^>]*src="(?:https?:[^"]+|pwa\.js[^"]*|\/account\/home\.js[^"]*|\/library\/view\.mjs[^"]*)"[^>]*>\s*<\/script>/g,"");
  const used=[];
  html=await replaceAsync(html,/<script\b[^>]*src="([^"]+)"[^>]*>\s*<\/script>/g,async(tag,url)=>{
    const path=url.replace(/^\//,"").split("?")[0];
    if(!localScripts.includes(path))throw Error("Unexpected script in university page: "+path);
    used.push(path);
    let source=await read(path);
    if(path==="app.js")source=source.replaceAll("محاضرات محددة","دروس محددة").replaceAll("اختر محاضراتك","اختر دروسك").replaceAll("مصادر المحاضرات:","مصادر الدروس:");
    const tagFor=async(file,script)=>{
      let embedded=embedAssets(script);
      if(fast&&compactOriginalSchoolScript&&embedded.length>4000)embedded=await compactOriginalSchoolScript(embedded);
      // Inline classic scripts execute in the same order without base64
      // inflation or nineteen separately parsed data-script resources.
      if(fast){if(/<\/script/i.test(embedded))throw Error("Unsafe inline script terminator: "+file);return '<script data-university-source="'+file+'">'+embedded+'</script>';}
      return '<script data-university-source="'+file+'" src="'+jsUrl(embedded)+'"></script>';
    };
    if(path==="medstep-focus-study-rig.js"){
      if(fast){
        deferredScripts["three-studio"]=jsUrl(await read("three-studio.js"));
        deferredScripts["nawa-live"]=jsUrl(await read("nawa-live.js"));
        const patched=source.replace('function script(file){','function script(file){if(window.MedStepSchoolFocusScript)return window.MedStepSchoolFocusScript(file);');
        if(patched===source)throw Error("Original Focus loader changed");
        return tagFor(path,patched);
      }
      return (await tagFor("three-studio.js",await read("three-studio.js")))+(await tagFor("nawa-live.js",await read("nawa-live.js")))+(await tagFor(path,source));
    }
    return tagFor(path,source);
  });
  if(JSON.stringify(used)!==JSON.stringify(localScripts))throw Error("University script order changed");
  // Inline HTML asset paths are original artwork / original fonts.
  html=embedAssets(html);
  let focusPayload=null,focusRevision=null,curriculumPayload=null;
  let curriculumScript="(()=>{const ix=("+createCurriculumPageIndex.toString()+")("+qjson(curriculumPilotBundles)+");window.MedStepSchoolCurriculumFactory=()=>("+createCurriculumTutor.toString()+")(ix);})();";
  if(fast){
    focusPayload=JSON.stringify({images:deferredImages,scripts:deferredScripts});
    focusRevision=createHash("sha256").update(focusPayload).digest("hex");
    html=html.replace("</head>",'<meta name="medstep-school-focus-revision" content="'+focusRevision+'"></head>');
    if(authenticated)html=html.replace("</head>",'<meta name="medstep-school-foundations" content="bridge"></head>');
    if(minifySchoolScript)curriculumScript=await minifySchoolScript(curriculumScript);
    if(Buffer.byteLength(curriculumScript)>512000)throw Error("Curriculum exceeds decoded size limit");
    curriculumPayload=JSON.stringify({gzip:gzipSync(curriculumScript,{level:9}).toString("base64")});
    const revision=createHash("sha256").update(curriculumPayload).digest("hex");
    html=html.replace("</head>",'<meta name="medstep-school-curriculum-revision" content="'+revision+'"></head>');
  }
  const fixture=schoolFixture();
  if(fast){
    const lessons=JSON.parse(fixture.medstep_lectures);
    for(const lesson of lessons){
      lesson.schoolText=Buffer.from(lesson.dataUrl.split(",")[1],"base64").toString("utf8");delete lesson.dataUrl;
    }
    fixture.medstep_lectures=JSON.stringify(lessons);
  }
  const seed=qjson(fixture);
  html=html.replace(/<body\b[^>]*>/,tag=>tag+"<script>("+memoryBootstrap.toString()+")("+seed+");</script>");
  const knowledge=qjson(knowledgeSnapshot());
  if(mathEngine){
    const engineTag=/<\/script/i.test(mathEngine)
      ? '<script data-school-math-engine="katex" src="'+jsUrl(mathEngine)+'"></script>'
      : '<script data-school-math-engine="katex">'+mathEngine+'</script>';
    html=html.replace("</body>",()=>engineTag+"</body>");
  }
  if(authenticated){
    // Same exact generated UI, same sandbox/CSP. Only a narrow postMessage
    // service is added; the parent substitutes a fresh nonce when authorized.
    let script="(()=>{const makeStructuredMath=("+createStructuredMath.toString()+");const snapshot="+knowledge+";"+(fast?"":curriculumScript)+"const curriculumFactory=()=>window.MedStepSchoolCurriculumFactory?.();const makeKernel=()=>("+createSchoolKnowledge.toString()+")(snapshot,undefined,("+createVerifiedLimits.toString()+")(makeStructuredMath()));const services=("+connectSchoolFrame.toString()+")(\"__MEDSTEP_SCHOOL_BRIDGE_NONCE__\");const init=foundations=>{const curriculumReady="+(fast?"services.curriculum().then(url=>new Promise((resolve,reject)=>{if(typeof url!==\"string\"||!url.startsWith(\"data:text/javascript;charset=utf-8;base64,\")){reject(Error(\"curriculum resource\"));return;}const el=document.createElement(\"script\");el.onload=resolve;el.onerror=reject;el.src=url;document.head.append(el);})).catch(()=>null)":"null")+";const contract=("+createOpenMathContract.toString()+")(snapshot,makeKernel,foundations);Object.assign(contract,("+createContextualTutor.toString()+")(snapshot,contract.selectedExplanation));const foundation=("+createFoundationTutor.toString()+")(foundations,makeStructuredMath(),snapshot);("+schoolLocalControls.toString()+")(makeKernel(),services,contract,("+createSchoolMathFormatter.toString()+")(makeStructuredMath().integerPolynomial,window.katex,("+createSchoolGraphEngine.toString()+")()),foundation,("+createSchoolPractice.toString()+")(foundations,snapshot),("+schoolThinkingLabel.toString()+"),("+createSchoolIntent.toString()+")(curriculumFactory),curriculumReady);"+(fast?"("+wireSchoolFocusResources.toString()+")(services,"+JSON.stringify(placeholderPrefix)+");":"")+"};"+(fast?"services.whenFoundations(init);":"init("+qjson(foundationTopics)+");")+"})();";
    if(minifySchoolScript){
      script=await minifySchoolScript(script);
      if(typeof script!=="string"||!script.includes("__MEDSTEP_SCHOOL_BRIDGE_NONCE__")||/<\/script/i.test(script))throw Error("Unsafe minified school script");
    }
    html=html.replace("</body>",()=>"<script>"+script+"</script></body>");
  }else html=html.replace("</body>",()=>"<script>("+schoolLocalControls.toString()+")(("+createSchoolKnowledge.toString()+")("+knowledge+",undefined,("+createVerifiedLimits.toString()+")(("+createStructuredMath.toString()+")())),null,null,("+createSchoolMathFormatter.toString()+")(("+createStructuredMath.toString()+")().integerPolynomial,window.katex,("+createSchoolGraphEngine.toString()+")()));</script></body>");
  // Hard isolation boundary: opaque frame, no same-origin access, no forms,
  // no popups, no top navigation, no network. File can be opened offline.
  if(authenticated)return {html,outer:null,used,focusPayload,focusRevision,curriculumPayload};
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
