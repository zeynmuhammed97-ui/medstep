import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {renderSchoolShell} from "./medstep-shell.mjs";
const source=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const generated=renderSchoolShell(source);
test("school shell is generated from the actual university markup and uses its shared stylesheet",()=>{
  assert.equal(readFileSync(new URL("index.html",import.meta.url),"utf8"),generated);
  assert.match(generated,/class="card-panel top-header"/);
  assert.match(generated,/class="medstep-wordmark"/);
  assert.match(generated,/class="workspace-layout"/);
  assert.match(generated,/href="\.\.\/style\.css"/);
  assert.match(generated,/data-palette="vibrant"/);
  assert.match(generated,/src="\.\.\/assets\/nuwa-home-512\.webp"/);
  const originalNav=source.slice(source.indexOf('<nav class="main-navigation"'),source.indexOf('<main class="workspace-main">'));
  const ids=[...originalNav.matchAll(/data-view="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual([...generated.matchAll(/data-view="([^"]+)"/g)].map(m=>m[1]),ids);
  assert.match(generated,/data-view="lectures" data-school-view="subjects"/);
  assert.match(generated,/data-view="planner" data-school-view="plan"/);
  assert.match(generated,/data-view="translator" data-school-view="tutor"/);
  assert.doesNotMatch(generated,/المترجم الطبي|MEDICAL LEARNING|onclick=|app\.js|smart-planner\.js|medstep-site-guide\.js/);
});
test("authenticated build links the existing account and only loads isolated school entry",()=>{
  const built=renderSchoolShell(source,{account:true});
  assert.match(built,/data-school-account/);
  assert.match(built,/href="\/account\/"/);
  assert.match(built,/src="account-entry\.js"/);
  assert.doesNotMatch(built,/src="student\.mjs"|onclick=|data-school-action="account"/);
});
test("upstream markup drift fails closed instead of silently producing a different design",()=>{
  assert.throws(()=>renderSchoolShell(source.replace('<!-- student-account-header -->','missing')));
  assert.throws(()=>renderSchoolShell(source.replace("MEDICAL LEARNING","other")));
});
