let playwright; try { playwright = require("playwright"); } catch { playwright = require("../auth-preview/node_modules/playwright"); }
const { chromium } = playwright;
const launch = () => chromium.launch({headless:true, ...process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH}: {},args:["--no-sandbox"]});
const url=process.env.SCHOOL_PREVIEW_URL || "http://127.0.0.1:8765/school-preview/";
const test = require("node:test");
const assert = require("node:assert/strict");
test("desktop diagnostic -> recommended lesson -> distinct independent practice", async()=>{
  const browser=await launch();
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900},colorScheme:"light"}),errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(url);
    await page.getByRole("heading",{name:"أهلاً بك في MedStep"}).waitFor();
    await page.screenshot({path:"/tmp/medstep-school-desktop.png",fullPage:true});
    await page.getByRole("button",{name:"ابدأ تحديد المستوى"}).click();
    for(const [i,choice] of [0,2,0,1].entries()){
      await page.locator(".option").nth(choice).click();
      assert.match(await page.locator(".feedback").textContent(),/تم تسجيل إجابتك/);
      await page.getByRole("button",{name:i===3?"عرض النتيجة":"السؤال التالي"}).click();
    }
    assert.match(await page.locator(".stat").textContent(),/2 من 4/);
    await page.getByRole("button",{name:"عرض المسار الدراسي"}).click();
    const next=page.locator(".panel").first();
    assert.match(await next.textContent(),/حل معادلة من الدرجة الأولى/);
    await next.getByRole("button",{name:"افتح الدرس"}).click();
    await page.getByRole("button",{name:"ابدأ التدريب المستقل"}).click();
    for(const [i,choice] of [0,2].entries()){
      await page.locator(".option").nth(choice).click();
      assert.match(await page.locator(".feedback").textContent(),/إجابة صحيحة/);
      await page.getByRole("button",{name:i===1?"عرض النتيجة":"السؤال التالي"}).click();
    }
    assert.match(await page.locator(".stat").textContent(),/2 من 2/);
    await page.getByRole("button",{name:"عرض المسار الدراسي"}).click();
    assert.match(await page.locator(".panel").first().textContent(),/حساب قيمة تابع/);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});
test("mobile layout stays within screen and all four navigation items work",async()=>{
  const browser=await launch();
  try {
    const page=await browser.newPage({viewport:{width:360,height:800},colorScheme:"light"});
    await page.goto(url);
    await page.getByRole("heading",{name:"أهلاً بك في MedStep"}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:"/tmp/medstep-school-mobile.png",fullPage:true});
    await page.locator('.main-nav-btn[data-school-view="subjects"]').click();
    assert.match(await page.locator("main h2").first().textContent(),/المقررات/);
    await page.locator("#mainNavigationMore").click();
    await page.locator('.main-nav-btn[data-school-view="plan"]').click();
    assert.match(await page.locator("main h2").first().textContent(),/مساري الدراسي/);
    await page.locator('.main-nav-btn[data-school-view="quizzes"]').click();
    await page.getByRole("button",{name:/تحديد المستوى تقييم تأسيسي/}).click();
    assert.equal(await page.locator(".option").count(),4);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator("#content").getByRole("button",{name:"الرئيسية",exact:true}).first().click();
    assert.match(await page.locator("main h2").first().textContent(),/أهلاً بك/);
  } finally {await browser.close();}
});
test("first unit works in actual Chromium on desktop and mobile",async()=>{
  const browser=await launch();
  try{
    for(const width of [1280,360]){
      const page=await browser.newPage({viewport:{width,height:850},colorScheme:"light"}),errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.goto(url);
      await page.getByRole("button",{name:"افتح الوحدة الأولى"}).click();
      await page.getByRole("button",{name:"ابدأ الدرس"}).first().click();
      await page.getByRole("button",{name:"افتح المفهوم"}).nth(1).click();
      await page.getByText("مثال: حساب الأساس والمجموع").waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:"/tmp/medstep-sequence-"+width+".png",fullPage:true});
      await page.getByRole("button",{name:"ابدأ تدريب المفهوم"}).click();
      await page.getByRole("button",{name:"أحتاج تلميحاً"}).click();
      await page.locator(".option").nth(1).click();
      assert.match(await page.locator("main").textContent(),/لا تُحتسب إجابة مستقلة/);
      await page.getByRole("button",{name:"السؤال التالي"}).click();
      await page.locator(".option").nth(0).click();
      await page.getByRole("button",{name:"السؤال التالي"}).click();
      await page.locator(".option").nth(1).click();
      await page.getByRole("button",{name:"نتيجة المفهوم"}).click();
      assert.match(await page.locator("main").textContent(),/دون تلميح: 2 من 3/);
      await page.getByRole("button",{name:"المفهوم التالي"}).click();
      await page.getByText("المتتالية الهندسية",{exact:true}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close();}
});
test("structured written practice shows partial score and pending reasoning on desktop and mobile",async()=>{
  const browser=await launch();
  try{
    for(const width of [1280,360]){
      const page=await browser.newPage({viewport:{width,height:850},colorScheme:"light"}),errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.goto(url);
      await page.getByRole("button",{name:"تدريب المسائل الكتابية"}).click();
      await page.getByRole("button",{name:"ابدأ الحل"}).first().click();
      await page.locator(".written-input").nth(0).fill("4");
      await page.locator(".written-input").nth(1).fill("34");
      await page.locator(".written-input").nth(2).fill("100");
      await page.locator(".written-input").nth(3).fill("استعملت صيغة الحد العام");
      await page.screenshot({path:"/tmp/medstep-written-form-"+width+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.getByRole("button",{name:"سلّم الحل للتصحيح"}).click();
      assert.match(await page.locator("main").textContent(),/5 \/ 10/);
      assert.match(await page.locator("main").textContent(),/2 درجات بحاجة لمراجعة/);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:"/tmp/medstep-written-result-"+width+".png",fullPage:true});
      assert.deepEqual(errors,[]);await page.close();
    }
  }finally{await browser.close();}
});
test("guided tutor resumes help and checks a distinct question on desktop and mobile",async()=>{
  const browser=await launch();
  try{
    for(const width of [1280,360]){
      const page=await browser.newPage({viewport:{width,height:850},colorScheme:"light"}),errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.goto(url);
      await page.getByRole("button",{name:"تدرّب مع نُوى"}).click();
      await page.getByRole("button",{name:"ابدأ الجلسة المقترحة"}).click();
      await page.getByLabel("إجابتك الرياضية").fill("8");
      await page.getByRole("button",{name:"تحقق من إجابتي"}).click();
      await page.getByText("تلميح 1",{exact:true}).waitFor();
      await page.getByRole("button",{name:"حفظ الجلسة مؤقتاً والعودة"}).click();
      await page.getByRole("button",{name:"ابدأ الجلسة المقترحة"}).click();
      await page.getByText("تلميح 1",{exact:true}).waitFor();
      await page.getByRole("button",{name:"شرح إضافي من نُوى"}).click();
      await page.getByText("بطاقة شرح محلية محددة مسبقاً.",{exact:true}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:"/tmp/medstep-tutor-"+width+".png",fullPage:true});
      await page.getByLabel("إجابتك الرياضية").fill("3");
      await page.getByRole("button",{name:"تحقق من إجابتي"}).click();
      await page.getByRole("button",{name:"انتقل للتحقق المستقل"}).click();
      assert.equal(await page.getByRole("button",{name:"أحتاج تلميحاً"}).count(),0);
      assert.equal(await page.getByRole("button",{name:"شرح إضافي من نُوى"}).count(),0);
      await page.getByLabel("إجابتك الرياضية").fill("28");
      await page.getByRole("button",{name:"تحقق من إجابتي"}).click();
      await page.getByText(/إشارة فهم أولية/).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);await page.close();
    }
  }finally{await browser.close();}
});

test("university study components are present and readable on desktop and mobile in each theme",async()=>{
  const browser=await launch();
  try{
    for(const width of [1280,360]){
      const page=await browser.newPage({viewport:{width,height:850}}),errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.goto(url);
      await page.getByRole("heading",{name:"أهلاً بك في MedStep"}).waitFor();
      await page.locator(".home-minimal-links").getByRole("button",{name:"المقررات"}).click();
      assert.equal(await page.locator("#lecturesView .lecture-subject-group").count(),2);
      assert.equal(await page.locator("#lecturesView .lecture-subject-group .school-library-row").count(),14);
      await page.getByRole("searchbox",{name:"البحث في المقررات"}).fill("المتتاليات");
      assert.equal(await page.locator("#lecturesView .lecture-subject-group .school-library-row:visible").count(),1);
      await page.getByRole("searchbox",{name:"البحث في المقررات"}).fill("");
      await page.screenshot({path:"/tmp/medstep-university-library-"+width+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.locator(".main-nav-btn[data-school-view=home]").click();
      await page.locator(".home-minimal-links").getByRole("button",{name:"الاختبارات"}).click();
      assert.equal(await page.locator("#quizzesView .quiz-creation-choice").count(),3);
      await page.screenshot({path:"/tmp/medstep-university-quizzes-"+width+".png",fullPage:true});
      await page.locator("[data-school-action=settings]").click();
      await page.getByLabel("اختيار الهوية اللونية").selectOption("bold");
      assert.equal(await page.locator("body").getAttribute("data-palette"),"bold");
      await page.getByRole("button",{name:"تبديل المظهر"}).click();
      assert.equal(await page.locator("body").evaluate(b=>b.classList.contains("light-mode")),true);
      await page.getByLabel("نوع الخط").selectOption("cairo");
      await page.getByLabel("حجم النص").selectOption("18");
      assert.match(await page.locator("html").getAttribute("style"),/--medstep-reading-size:\s*18px/);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close();}
});
