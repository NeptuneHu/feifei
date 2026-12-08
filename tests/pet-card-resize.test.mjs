import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read = name => readFileSync(new URL('../'+name, import.meta.url), 'utf8');
const source = read('app.js');
const functions = source.slice(source.indexOf('function syncNative()'), source.indexOf('function toast(text)'));
const listeners = source.slice(source.indexOf('let cardDrag = null;'), source.indexOf('let drag = null;\nconst pig'));
function harness(native) {
  const events = {}, messages = [], saved = [], height = {value: 460};
  const prefs = {size:100,float:true,cardHeight:460};
  const card = {hidden:false,style:{setProperty(name,v){if(name==='--pet-card-height')height.value=parseFloat(v)}},getBoundingClientRect(){return {height:height.value}}};
  const handle = {addEventListener(name,fn){events[name]=fn},setPointerCapture(){}};
  const ctx = vm.createContext({native,prefs,window:{},$:(s)=>s==='#pet-card'?card:handle,
    bridge:(type,detail)=>messages.push({type,detail}),requestAnimationFrame:fn=>fn(),
    savePreferences:()=>saved.push(prefs.cardHeight),clampPet(){}});
  vm.runInContext(functions+listeners,ctx);
  const fire=(kind,extra={})=>events[kind]?.({button:0,pointerId:1,clientY:100,preventDefault(){},...extra});
  return {ctx,card,prefs,height,messages,saved,fire};
}
test('原生窗口使用独立请求高度，不依赖折叠视口的实测高度',()=>{
  const h=harness(true);
  h.height.value=80;
  h.ctx.syncNative();
  assert.equal(h.messages.at(-1).detail.cardHeight,460);
  h.ctx.window.onNativeCardHeight(380);
  assert.equal(h.height.value,380);
  assert.equal(h.prefs.cardHeight,460);
  h.ctx.window.onNativeCardHeight(500,true);
  assert.equal(h.prefs.cardHeight,500);
  assert.deepEqual(h.saved,[500]);
});
test('网页顶部拖动柄可增减高度、限幅和保存',()=>{
  const h=harness(false);
  h.fire('pointerdown');
  h.fire('pointermove',{clientY:20});
  assert.equal(h.height.value,540);
  h.fire('pointermove',{clientY:1000});
  assert.equal(h.height.value,220);
  h.fire('pointerup');
  assert.deepEqual(h.saved,[220]);
  h.fire('keydown',{key:'ArrowUp'});
  assert.equal(h.height.value,252);
});
test('原生拖动通过屏幕坐标桥接；CSS 不再受 WebView 高度反馈约束',()=>{
  const h=harness(true);
  h.fire('pointerdown');
  h.fire('pointermove',{clientY:10});
  h.fire('pointerup');
  assert.deepEqual(h.messages.map(m=>m.type),['cardResizeStart','cardResizeMove','cardResizeEnd']);
  assert.match(read('native/PigPet.swift'),/cardResizeStartHeight \+ NSEvent\.mouseLocation\.y - startY/);
  assert.match(read('native/PigPet.swift'),/resize\(save: false, preserveCardAnchor: true\)/);
  assert.match(read('v2.css'),/\.native \.pet-card\{height:var\(--pet-card-height,460px\);max-height:none/);
  for(const file of ['app.html','app.js','v2.css'])assert.equal(read(file),read('public/'+file));
});
