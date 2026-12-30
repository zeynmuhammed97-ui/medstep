import test from "node:test";
import assert from "node:assert/strict";
import {createSchoolMathFormatter} from "./school-chat-math.mjs";
const {format,renderFormula}=createSchoolMathFormatter();
test("mixed Syrian Arabic and raw school formulas preserve order and English digits",()=>{
  const html=format("القانون: u_{n+1}=g(u_n)، إذن u_3 = 2(3)+٥ = 11.");
  assert.match(html,/القانون:\s*<span class="school-math" dir="ltr">/);
  assert.match(html,/<msub><mi>u<\/mi><mrow><mi>n<\/mi><mo>\+<\/mo><mn>1<\/mn><\/mrow><\/msub>/);
  assert.match(html,/<msub><mi>u<\/mi><mn>3<\/mn><\/msub><mo>=<\/mo><mn>2<\/mn>/);
  assert.match(html,/<mn>5<\/mn>/);assert.doesNotMatch(html,/٥/);
  assert.match(format("u₃ = 11"),/<msub>/);
  assert.equal(format("دورة 2025 في الصف الثالث"),"دورة 2025 في الصف الثالث");
  assert.equal(format("a plain English label"),"a plain English label");
});
test("simple TeX uses native fraction root power and limit markup",()=>{
  const html=format(String.raw`$$\frac{x^2-4}{x-2}$$ ثم \(\sqrt{x}\) و \(\lim_{x\to 2}\)`);
  assert.match(html,/school-math-block/);assert.match(html,/<mfrac>/);assert.match(html,/<msup>/);
  assert.match(html,/<msqrt>/);assert.match(html,/<msub><mi>lim<\/mi>/);
  assert.match(html,/<mo>→<\/mo>/);
  assert.match(format("**القانون** $x^2+1$"),/<strong>القانون<\/strong>/);
});
test("unsupported math and malicious HTML are safely visible without active markup",()=>{
  assert.match(renderFormula(String.raw`\unknown{x}`),/school-math-fallback/);
  const output=format('<img src=x onerror=evil> $$<script>alert(1)</script>$$');
  assert.doesNotMatch(output,/<(?:script|img)\b/i);
  assert.match(output,/&lt;img/);
  assert.match(output,/school-math-fallback/);
  assert.match(renderFormula("{".repeat(20)+"x"+"}".repeat(20)),/school-math-fallback/);
});
test("the screenshot expressions stay complete and left-to-right, including signed subscripts and powers",()=>{
  for(const formula of ["uₙ₊₁ − uₙ = −2","5ᵏ⁺¹ − 1 = 5(5ᵏ − 1) + 4 = 4(5m + 1)","E(n₀) ∧ (E(k) ⇒ E(k+1)), k ≥ n₀","uₙ₊₁/uₙ = (n + 2)/(n + 3) < 1","f(x) = √(x + 4)"]){
    const html=format("الانتقال: "+formula+"، إذن تتحقق الخاصية.");
    assert.doesNotMatch(html,/school-math-fallback/);
    assert.equal((html.match(/<math /g)||[]).length,1);
    assert.match(html,/dir="ltr"/);
  }
  assert.match(format("uₙ₊₁/uₙ = (n + 2)/(n + 3) < 1"),/<mfrac>/);
  assert.match(format("f(x) = √(x + 4)"),/<msqrt>/);
  const matrix=renderFormula(String.raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`);
  assert.match(matrix,/<mtable>/);assert.equal((matrix.match(/<mtd>/g)||[]).length,4);
});
test("draws a polynomial or coordinate triangle from supplied values, never invented geometry or executable text",async()=>{
  const {createStructuredMath}=await import("./structured-math.mjs");
  const formatter=createSchoolMathFormatter(createStructuredMath().integerPolynomial);
  const plot=formatter.graphForQuestion("ارسم التابع f(x)=x^2-4");
  assert.match(plot.html,/<svg.*aria-label="y = x\^2-4"/);
  assert.match(plot.html,/M.*L/);
  const triangle=formatter.graphForQuestion("ارسم المثلث A(0,0) B(3,0) C(0,4)");
  assert.match(triangle.html,/المثلث ABC/);assert.equal((triangle.html.match(/<circle/g)||[]).length,3);
  assert.equal(formatter.graphForQuestion("ارسم مثلث بدون إحداثيات"),null);
  assert.equal(formatter.graphForQuestion("ارسم المثلث A(0,0) B(1,1) C(2,2)"),null);
  assert.equal(formatter.graphForQuestion("ارسم y=alert(1)"),null);
});

test("pinned complete KaTeX engine renders the continuity screenshot and advanced TeX safely",async t=>{
  const {createRequire}=await import("node:module");
  const {resolve}=await import("node:path");
  const require=createRequire(import.meta.url);
  let katex;
  try{katex=require(resolve(process.env.MEDSTEP_SCHOOL_MATH_DEPS||"auth-preview","node_modules/katex/dist/katex.js"));}
  catch(error){if(process.env.MEDSTEP_REQUIRE_SCHOOL_MATH==="1")throw error;return t.skip("offline dependency not installed locally");}
  assert.equal(katex.version,"0.16.22");
  const {format}=createSchoolMathFormatter(null,katex);
  const cases=String.raw`f(x)=\begin{cases}\frac{x^2-1}{x-1}&\text{if }x\neq 1\\ k&\text{if }x=1\end{cases}`;
  const html=format("$$"+cases+"$$ ثم "+String.raw`$$f(1)=k\implies k=2$$`+" ومجموعة "+String.raw`\mathbb{R}`);
  assert.match(html,/<mtable/);assert.match(html,/<mfrac>/);
  assert.match(html,/<math dir="ltr"/);assert.match(html,/⟹|⇒/);
  assert.match(html,/mathvariant="double-struck"|ℝ/);
  assert.doesNotMatch(html,/school-math-fallback/);
  assert.match(format(String.raw`\begin{cases}1&x=0\\2&x>0\end{cases}`),/<mtable/);
  assert.match(format(String.raw`$$\lim_{x\to 1}\frac{x^2-1}{x-1}=\lim_{x\to 1}(x+1)=2$$`),/<mfrac>/);
  assert.doesNotMatch(format(String.raw`$\href{javascript:alert(1)}{x}$`),/<a\s|href="/i);
});
