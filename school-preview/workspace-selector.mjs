// Staging pilot only. The server authenticates the existing designated tester;
// no UID or permanent school/university preference is persisted in the browser.
export const workspaceUniversity = "/?workspace=university";
export const workspaceSchool = "/school-original-preview/";
export function isWorkspaceChooser(location) {
  const query = new URLSearchParams(location.search);
  return ["/", "/index.html"].includes(location.pathname) && !query.has("view") && query.get("workspace") !== "university";
}
export async function mayChooseWorkspace({auth, user, staging, fetcher=fetch}) {
  if(staging?.production!==false || staging.schoolOriginalInterfaceEnabled!==true || !user?.emailVerified || auth.currentUser!==user)return false;
  const controller=new AbortController();
  let timer;
  try {
    return await Promise.race([
      (async()=>{
        const token=await user.getIdToken();
        if(controller.signal.aborted || auth.currentUser!==user)return false;
        const response=await fetcher("/api/student/school/workspace-access",{method:"GET",headers:{Authorization:"Bearer "+token},credentials:"same-origin",cache:"no-store",redirect:"error",signal:controller.signal});
        if(!response.ok)return false;
        const data=await response.json();
        return !controller.signal.aborted && auth.currentUser===user && user.emailVerified===true && data?.allowed===true;
      })(),
      new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(false);},6500);})
    ]);
  }catch{return false;}finally{clearTimeout(timer);controller.abort();}
}
const chooserCss=`
#medstepWorkspaceChooser{position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;border:0;padding:clamp(20px,5vw,56px);box-sizing:border-box;background:#101a2c;color:#f7f9ff;font-family:Cairo,Arial,sans-serif;overflow:auto;text-align:center;direction:rtl}
#medstepWorkspaceChooser[open]{display:grid;place-items:center}#medstepWorkspaceChooser::backdrop{background:#101a2c}
#medstepWorkspaceChooser .workspace-content{width:min(100%,720px);margin:auto}
#medstepWorkspaceChooser .workspace-brand{font-size:clamp(38px,7vw,54px);font-weight:900;direction:ltr;letter-spacing:-1.5px;line-height:1.3}
#medstepWorkspaceChooser .workspace-brand span{color:#ff9448}
#medstepWorkspaceChooser h1{font:800 clamp(24px,4vw,32px)/1.5 Cairo,Arial,sans-serif;margin:24px 0 28px;color:inherit}
#medstepWorkspaceChooser .workspace-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
#medstepWorkspaceChooser .workspace-option{display:flex;flex-direction:column;gap:12px;text-align:right;justify-content:center;min-height:180px;padding:24px;box-sizing:border-box;text-decoration:none;background:#192942;color:#f7f9ff;border:1px solid #40506a;border-radius:22px;transition:background .15s,border-color .15s}
#medstepWorkspaceChooser .workspace-option:hover,#medstepWorkspaceChooser .workspace-option:focus-visible{background:#223650;border-color:#ff9448;outline:2px solid #ff9448;outline-offset:3px}
#medstepWorkspaceChooser .workspace-option strong{font-size:23px;line-height:1.5;color:inherit}
#medstepWorkspaceChooser .workspace-option small{font-size:15px;color:#d2daeb;line-height:1.8}
#medstepWorkspaceChooser .workspace-school{border-color:#bc713f}
#medstepWorkspaceChooser .workspace-arrow{color:#ff9448;font-size:24px}
#medstepWorkspaceChooser .workspace-note{font-size:14px;margin:20px 0 0;color:#c9d2e2}
#medstepWorkspaceChooser .workspace-logout{font:700 14px Cairo,Arial,sans-serif;margin:20px auto 0;padding:9px 15px;border:1px solid #40506a;border-radius:10px;background:#192942;color:#f7f9ff;cursor:pointer}
@media(max-width:520px){#medstepWorkspaceChooser .workspace-options{grid-template-columns:1fr}#medstepWorkspaceChooser .workspace-option{min-height:128px;padding:20px}}
`;
export function showWorkspaceChooser(doc=document,{signedIn=true,onSignOut}={}) {
  const style=doc.createElement("style");style.textContent=chooserCss;doc.head.append(style);
  const dialog=doc.createElement("dialog");
  dialog.id="medstepWorkspaceChooser";dialog.setAttribute("aria-labelledby","medstepWorkspaceTitle");
  dialog.innerHTML='<div class="workspace-content"><div class="workspace-brand">Med<span>Step</span></div><h1 id="medstepWorkspaceTitle">اختر مساحتك الدراسية</h1><div class="workspace-options"><a class="workspace-option" href="'+workspaceUniversity+'"><strong>القسم الجامعي</strong><small>مساحة الجامعة ومقرراتها وأدوات الدراسة</small><span class="workspace-arrow" aria-hidden="true">←</span></a><a class="workspace-option workspace-school" href="'+workspaceSchool+'"><strong>القسم المدرسي</strong><small>مساحة المدرسة ونُوى المساعد الدراسي</small><span class="workspace-arrow" aria-hidden="true">←</span></a></div><p class="workspace-note">نسخة تجريبية خاصة — يمكنك التبديل بين القسمين متى أردت.</p></div>';
  if(!signedIn){
    const links=dialog.querySelectorAll(".workspace-option");
    links[0].href="/account/?workspace=university";links[1].href="/account/?workspace=school";
    dialog.querySelector(".workspace-note").textContent="اختر القسم ثم سجّل الدخول أو أنشئ حسابك.";
  }
  if(signedIn&&onSignOut){
    const button=doc.createElement("button");button.type="button";button.className="workspace-logout";button.textContent="تسجيل الخروج";button.addEventListener("click",onSignOut);dialog.querySelector(".workspace-content").append(button);
  }
  dialog.addEventListener("cancel",event=>event.preventDefault());
  doc.body.append(dialog);dialog.showModal();
  return dialog;
}
export function addWorkspaceSwitch(doc=document) {
  const nav=doc.querySelector(".student-account-actions");
  if(!nav||doc.getElementById("medstepWorkspaceSwitch"))return;
  const link=doc.createElement("a");link.id="medstepWorkspaceSwitch";link.href="/";link.className="btn btn-ghost";link.textContent="تبديل القسم الدراسي";nav.prepend(link);
}
