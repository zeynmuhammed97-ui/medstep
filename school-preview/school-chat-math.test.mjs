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
