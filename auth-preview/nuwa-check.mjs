// Explicit staging-only smoke test. Uses the same verified student endpoint
// with a fixed synthetic question, without reading or updating study records.
export const CHECK_HOST = "medstep-staging.zeynmuhammed97.workers.dev";
export const CHECK_QUESTION = "ما الفرق بين الخلية النباتية والخلية الحيوانية؟";
export function checkEnabled(location) {
  return location?.hostname === CHECK_HOST && new URLSearchParams(location.search).get("nuwa-check") === "1";
}
export async function runNuwaCheck(access, request = fetch) {
  if (!access?.token) throw new Error("Account not ready");
  const token = await access.token();
  if (!token) throw new Error("Account not ready");
  const started = performance.now();
  const response = await request("/api/student/assistant", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(45000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ question: CHECK_QUESTION, context: "", history: [], evidenceCoverage: null, subject: "", mode: "study" })
  });
  const body = await response.json().catch(() => null);
  return { http: response.status, model: response.headers.get("X-MedStep-AI-Model") || "—",
    route: response.headers.get("X-MedStep-ZAI-Status") || "—", code: typeof body?.code === "string" && /^[a-z_]{1,60}$/.test(body.code) ? body.code : "—", elapsedMs: Math.round(performance.now() - started),
    answer: response.ok && typeof body?.answer === "string" ? body.answer : "" };
}
function mount() {
  if (!checkEnabled(window.location)) return;
  const panel = document.createElement("section");
  panel.dir = "rtl"; panel.setAttribute("aria-label", "فحص مزودي نَوى التجريبي");
  Object.assign(panel.style, {position:"fixed",inset:"16px",zIndex:"100000",overflow:"auto",background:"#fff",color:"#182737",padding:"24px",border:"1px solid #cbd5df",borderRadius:"16px",boxShadow:"0 20px 60px #0003",fontFamily:"system-ui,sans-serif"});
  const append = (tag, value) => {const node=document.createElement(tag);node.textContent=value;panel.append(node);return node;};
  append("h1","فحص مزودي نَوى");
  append("p","اختبار تجريبي بسؤال ثابت، مستقل عن محادثات الطالب ومحاضراته.");
  append("p",CHECK_QUESTION);
  const button=append("button","تشغيل الاختبار");button.type="button";
  const exit=append("a","العودة إلى MedStep");exit.href="/";exit.style.marginInlineStart="16px";
  const result=append("pre","جاهز للاختبار.");result.dir="ltr";result.style.whiteSpace="pre-wrap";result.setAttribute("role","status");
  const answer=append("p","");answer.style.whiteSpace="pre-wrap";
  button.addEventListener("click",async()=>{
    button.disabled=true;answer.textContent="";result.textContent="جاري الاختبار…";
    try {
      const report=await runNuwaCheck(window.MedStepStudentAccess);
      result.textContent=["HTTP: "+report.http,"Model: "+report.model,"Z.ai: "+report.route,"Code: "+report.code,"Time: "+report.elapsedMs+" ms"].join("\n");
      answer.textContent=report.answer;
    } catch {
      result.textContent="تعذر الاختبار. تأكد من جلسة الحساب والاتصال ثم أعد المحاولة.";
    } finally {button.disabled=false;}
  });
  append("hr", "");
  append("h2", "مقارنة المزودين");
  append("p", "اختبار اصطناعي ثابت للإجابة والتلخيص والاختبارات والبطاقات. محاولة واحدة لكل مزود دون احتياطيات.");
  const benchmarkButton=append("button","قارن المزودين");benchmarkButton.type="button";
  const longButton=append("button","اختبار تلخيص 7 صفحات");longButton.type="button";longButton.style.marginInlineStart="12px";
  const expansionButton=append("button","اختبار الحصص الإضافية");expansionButton.type="button";expansionButton.style.marginInlineStart="12px";
  const comparison=append("pre","");comparison.dir="auto";comparison.style.whiteSpace="pre-wrap";comparison.setAttribute("role","status");
  const compare=async(kind)=>{
    benchmarkButton.disabled=longButton.disabled=expansionButton.disabled=true;comparison.textContent="جاري مقارنة المزودين…";
    try{
      const token=await window.MedStepStudentAccess?.token();if(!token)throw Error();
      const response=await fetch("/api/student/nuwa-benchmark",{method:"POST",cache:"no-store",signal:AbortSignal.timeout(55000),headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(kind==="short"?{}:{kind})});
      const body=await response.json();
      if(!response.ok||!Array.isArray(body.results)){comparison.textContent="تعذر المقارنة (HTTP "+response.status+"). الفحص متاح للحساب المؤكد في النسخة التجريبية، مرة مشتركة كل عشر دقائق.";return;}
      comparison.textContent=(body.cached?"نتيجة مقارنة محفوظة حديثاً\n\n":"")+body.results.map(row=>[row.provider+" | "+row.model+" | "+row.status+" | "+row.ms+" ms",row.structure?"Structure: "+row.structure+" | Tokens: "+(row.tokens??"—"):"",row.expectedPages?"Pages: "+row.coverage+"/"+row.expectedPages+" | Anchors: "+row.anchorsFound+"/"+row.anchorsTotal+" | Branding: "+row.branding:"",row.text||""].filter(Boolean).join("\n")).join("\n\n────────\n\n");
    }catch{comparison.textContent="تعذرت المقارنة. تحقق من جلسة الحساب أو الاتصال.";}
    finally{benchmarkButton.disabled=longButton.disabled=expansionButton.disabled=false;}
  };
  benchmarkButton.addEventListener("click",()=>compare("short"));
  longButton.addEventListener("click",()=>compare("long"));
  expansionButton.addEventListener("click",()=>compare("expansion"));
  document.body.append(panel);
}
if(typeof window!=="undefined"&&typeof document!=="undefined"){
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
}
