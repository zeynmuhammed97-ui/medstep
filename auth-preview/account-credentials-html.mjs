export const credentialPanels = `<form id="credentialsPanel" class="account-stack" method="post" hidden>
  <div class="account-field field-group">
    <label for="accountEmail">البريد الإلكتروني</label>
    <input id="accountEmail" name="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr" maxlength="254" required>
  </div>
  <div id="passwordField" class="account-field field-group">
    <label for="accountPassword">كلمة المرور</label>
    <div class="account-password-row">
      <input id="accountPassword" name="password" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" aria-describedby="passwordHint" required>
      <button id="accountPasswordToggle" class="account-password-toggle" type="button" aria-controls="accountPassword" aria-label="إظهار كلمة المرور" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/><path class="account-password-slash" d="m4 4 16 16"/></svg></button>
    </div>
    <p id="passwordHint" class="account-field-hint" hidden>استخدم 12 حرفًا أو رمزًا على الأقل.</p>
  </div>
  <button id="credentialsSubmit" class="btn btn-primary" type="submit"><span id="credentialsSubmitLabel">تسجيل الدخول</span></button>
  <div class="account-links">
    <button class="btn btn-ghost" id="showSignup" type="button">إنشاء حساب</button>
    <button class="btn btn-ghost" id="showResetRequest" type="button">نسيت كلمة المرور</button>
    <button class="btn btn-ghost" id="showLogin" type="button" hidden>العودة إلى تسجيل الدخول</button>
  </div>
</form>

<section id="verifyPanel" class="account-stack" hidden>
  <p>افتح رابط التأكيد المخصص للبريد <bdi id="pendingEmail"></bdi>، ثم ارجع إلى هذه الصفحة.</p>
  <button id="refreshVerification" class="btn btn-primary" type="button">تحقّقت من بريدي</button>
  <div class="account-links">
    <button id="resendVerification" class="btn btn-ghost" type="button">إعادة إرسال الرابط</button>
    <button class="btn btn-ghost" data-sign-out type="button">تسجيل الخروج</button>
  </div>
</section>`;
