// Exercise the real protected asset transport and sandbox handshake in the
// deployed browser, without accessing Firebase or rendering student content.
import {loadSchoolEntryFrame,frameNonceMarker} from "../school-preview/school-frame-loader.mjs";
const status=document.getElementById("schoolAssetHealthStatus");
const mount=document.getElementById("schoolAssetHealthMount");
const staging=__MEDSTEP_STAGING__;
async function check(){
  if(staging?.production!==false||staging.schoolOriginalInterfaceEnabled!==true||location.origin!==staging.origin)throw Error("wrong environment");
  const start=Date.now();
  let count=0;
  const expectedRevision=document.querySelector('meta[name="medstep-school-frame-revision"]')?.content;
  const source=await loadSchoolEntryFrame(undefined,(done,total)=>{count=total;status.textContent="جارٍ فحص الملفات المنشورة… "+done+" / "+total;},undefined,undefined,{expectedRevision});
  status.textContent="اكتمل التحقق من الملفات. جارٍ فحص تشغيل الواجهة المعزولة…";
  const nonce=[...crypto.getRandomValues(new Uint8Array(16))].map(v=>v.toString(16).padStart(2,"0")).join("");
  const frame=document.createElement("iframe");
  frame.setAttribute("sandbox","allow-scripts allow-downloads");
  frame.setAttribute("referrerpolicy","no-referrer");
  frame.setAttribute("title","فحص معزول دون بيانات حساب");
  await new Promise((resolve,reject)=>{
    let timer;
    const dispose=()=>{clearTimeout(timer);window.removeEventListener("message",ready);frame.remove();};
    function ready(event){
      if(event.source!==frame.contentWindow||event.origin!=="null"||event.data?.type!=="medstep-school-ready"||event.data?.nonce!==nonce||event.ports?.length!==1)return;
      event.ports[0].close();dispose();resolve();
    }
    window.addEventListener("message",ready);
    timer=setTimeout(()=>{dispose();reject(Error("isolated frame handshake timeout"));},45000);
    frame.srcdoc=source.replace(frameNonceMarker,nonce);mount.append(frame);
  });
  status.dataset.result="ok";
  status.textContent="نجح فحص القسم المدرسي: "+(count===1?"الحزمة المضغوطة":"الملفات "+count)+"، وتحقّق سلامة الملفات وتشغيل الواجهة بنجاح ("+Math.round((Date.now()-start)/1000)+" ثانية).";
}
check().catch(error=>{
  status.dataset.result="failed";
  status.textContent="تعذّر فحص الواجهة المدرسية. ";
  // Fixed safe error categories, never URLs, credentials, or account details.
  status.textContent+=error?.message==="isolated frame handshake timeout"?"لم يكتمل تشغيل الواجهة المعزولة.":"تعذّر تحميل الملفات أو التحقق من سلامتها."+(error?.diagnostic?" ("+error.diagnostic+")":"");
});
