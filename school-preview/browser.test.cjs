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
    await page.getByRole("heading",{name:"أهلاً بك في مساحتك الدراسية"}).waitFor();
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
    await page.getByRole("heading",{name:"أهلاً بك في مساحتك الدراسية"}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:"/tmp/medstep-school-mobile.png",fullPage:true});
    await page.getByRole("button",{name:"المقررات",exact:true}).click();
    assert.match(await page.locator("main h1").textContent(),/المقررات/);
    await page.getByRole("button",{name:"خطتي",exact:true}).click();
    assert.match(await page.locator("main h1").textContent(),/مساري الدراسي/);
    await page.getByRole("button",{name:"تحديد المستوى",exact:true}).click();
    assert.equal(await page.locator(".option").count(),4);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole("button",{name:"الرئيسية",exact:true}).first().click();
    assert.match(await page.locator("main h1").textContent(),/أهلاً بك/);
  } finally {await browser.close();}
});
