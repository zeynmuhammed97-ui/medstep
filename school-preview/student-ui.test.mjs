import test from "node:test";
import assert from "node:assert/strict";
// Minimal DOM harness for DOM-content and navigation assertions only; not a layout test.
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.dataset={};this.style={};this.className="";this.listeners={};this._text="";}
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text + this.children.map(x=>x.textContent).join(" ");}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this._text="";this.children=[...nodes];}
  setAttribute(k,v){this.attributes[k]=v;}
  removeAttribute(k){delete this.attributes[k];}
  addEventListener(k,v){this.listeners[k]=v;}
  click(){if(!this.disabled)this.listeners.click?.();}
  focus(){}
}
const root=new Element("main"), nav=["home","subjects","diagnostic","plan"].map(view=>Object.assign(new Element("button"),{dataset:{view}}));
globalThis.document={createElement:t=>new Element(t),querySelector:s=>s==="#content"?root:null,querySelectorAll:s=>s==="[data-view]"?nav:[]};
const nodes=(element=root)=>[element,...element.children.flatMap(child=>nodes(child))];
const button=(label,element=root)=>nodes(element).find(x=>x.tagName==="button" && x.textContent===label);
const options=()=>nodes().filter(x=>x.className.split(" ").includes("option"));
const opt=i=>options()[i].click();
const text=()=>root.textContent;
test("student experience works through navigation, diagnostic, recommendation and independent practice",async()=>{
  await import("./student.mjs");
  assert.match(text(),/أهلاً بك/);
  nav[1].click();assert.match(text(),/المقررات/);
  nav[0].click();button("ابدأ تحديد المستوى").click();
  for (let [i,choice] of [0,2,0,1].entries()){
    opt(choice);assert.match(text(),/تم تسجيل إجابتك/);assert.doesNotMatch(text(),/إجابة صحيحة/);
    button(i===3?"عرض النتيجة":"السؤال التالي").click();
  }
  assert.match(text(),/2 من 4/);
  assert.match(text(),/مراجعة الإجابات/);
  button("عرض المسار الدراسي").click();
  const firstPanel=root.children[1];
  assert.match(firstPanel.textContent,/حل معادلة من الدرجة الأولى/);
  button("افتح الدرس",firstPanel).click();button("ابدأ التدريب المستقل").click();
  for(let [i,choice] of [0,2].entries()){
    opt(choice);assert.match(text(),/إجابة صحيحة/);
    button(i===1?"عرض النتيجة":"السؤال التالي").click();
  }
  assert.match(text(),/2 من 2/);
  button("عرض المسار الدراسي").click();
  assert.match(root.children[1].textContent,/حساب قيمة تابع/);
  nav[1].click();assert.match(text(),/نجح في تدريب مستقل/);
  assert.doesNotMatch(text(),/ولي الأمر/);
});
