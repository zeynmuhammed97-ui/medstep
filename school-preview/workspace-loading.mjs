// One Staging-only loading treatment for both workspaces. No account data.
export const workspaceLoadingCss=`
.medstep-workspace-loading{position:fixed;inset:0;z-index:2147483000;background:radial-gradient(ellipse at 50% 45%,#1c3049 0%,#101a2c 65%);color:#f7f9ff;display:grid;grid-template-rows:1fr auto;align-items:center;justify-items:center;font-family:Cairo,Arial,sans-serif;direction:rtl;padding:24px;box-sizing:border-box;overflow:auto}
.medstep-workspace-loading[hidden],.medstep-workspace-loading [hidden]{display:none!important}
.medstep-loading-center{align-self:center;text-align:center;display:flex;flex-direction:column;align-items:center;gap:20px;width:min(100%,420px)}
.medstep-loading-logo{font-size:clamp(38px,10vw,56px);font-weight:900;direction:ltr;letter-spacing:-2px;line-height:1.1;color:#fff}
.medstep-loading-logo span{color:#ff9147}
.medstep-loading-spinner{width:31px;height:31px;border:3px solid #40526b;border-top-color:#ff9147;border-right-color:#ff9147;border-radius:50%;animation:medstep-load-spin .85s linear infinite}
@keyframes medstep-load-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.medstep-loading-spinner{animation-duration:2.5s}}
.medstep-workspace-loading .medstep-loading-status{font-size:15px;font-weight:500;color:#c5d0e2;line-height:1.8;margin:0}
.medstep-loading-controls{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;align-items:center;padding-bottom:env(safe-area-inset-bottom,0px)}
.medstep-loading-controls a,.medstep-loading-controls button,.medstep-loading-center a,.medstep-loading-center button{font:700 14px/1.5 Cairo,Arial,sans-serif;color:#e8eef7;background:#1b2b43;border:1px solid #3b4e69;border-radius:10px;text-decoration:none;padding:10px 16px;cursor:pointer}
.medstep-loading-center button,.medstep-loading-center a{background:#ff9147;border-color:#ff9147;color:#1b263a}
.medstep-loading-controls a:focus-visible,.medstep-loading-controls button:focus-visible,.medstep-loading-center a:focus-visible,.medstep-loading-center button:focus-visible{outline:3px solid #ff9147;outline-offset:2px}
`;
export const schoolLoadingMarkup='<main id="schoolPilotGate" class="medstep-workspace-loading"><div class="medstep-loading-center"><div class="medstep-loading-logo">Med<span>Step</span></div><div id="schoolPilotSpinner" class="medstep-loading-spinner" aria-hidden="true"></div><p id="schoolPilotStatus" class="medstep-loading-status" role="status" aria-live="polite">جارٍ التحميل…</p><small id="schoolPilotElapsed" hidden></small><button id="schoolPilotEnroll" type="button" hidden>تهيئة مساحة الطالب التجريبية</button><button id="schoolPilotRetry" type="button" hidden>إعادة المحاولة</button><a id="schoolPilotSignIn" href="/account/?workspace=school" hidden>تسجيل الدخول</a></div><nav class="medstep-loading-controls"><a href="/">العودة إلى اختيار القسم</a><button id="schoolPilotLogout" type="button" hidden>تسجيل الخروج</button></nav></main>';
export const universityLoadingMarkup='<div id="medstepUniversityLoading" class="medstep-workspace-loading" role="status"><div class="medstep-loading-center"><div class="medstep-loading-logo">Med<span>Step</span></div><div id="medstepUniversitySpinner" class="medstep-loading-spinner" aria-hidden="true"></div><p id="medstepUniversityLoadStatus" class="medstep-loading-status">جارٍ التحميل…</p><button id="medstepUniversityRetry" type="button" hidden>إعادة المحاولة</button></div><nav class="medstep-loading-controls"><a href="/">العودة إلى اختيار القسم</a><button id="medstepUniversityLogout" type="button" hidden>تسجيل الخروج</button></nav></div>';
