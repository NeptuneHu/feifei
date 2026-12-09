import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const [markup, data, core, ui] = await Promise.all(['app.html','learning-data.js','learning-core.js','learning.js'].map(file => readFile(new URL(`../${file}`, import.meta.url), 'utf8')));

class Element {
  constructor(tag='div') {
    this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.events = {}; this.textContent = ''; this.hidden = false; this.className = '';
    this.style = {setProperty: (key, value) => { this.style[key] = value; }};
    this.classList = {
      contains: key => this.className.split(/\s+/).includes(key),
      add: key => { if (!this.classList.contains(key)) this.className = `${this.className} ${key}`.trim(); },
      remove: key => { this.className = this.className.split(/\s+/).filter(word => word && word !== key).join(' '); },
      toggle: (key, on) => { const next = on ?? !this.classList.contains(key); next ? this.classList.add(key) : this.classList.remove(key); return next; }
    };
  }
  append(...children) { for (const child of children) this.children.push(...(child.tagName === '#FRAGMENT' ? child.children : [child])); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  setAttribute(key, value) { this[key] = value; }
  addEventListener(key, fn) { (this.events[key] ||= []).push(fn); }
  fire(key) { for (const fn of this.events[key] || []) fn({target:this, preventDefault(){}}); }
  scrollIntoView() {}
  getBoundingClientRect() { return {width:240,height:200,left:0,top:0}; }
  get text() { return this.textContent + this.children.map(child => child.text).join(''); }
}

function mount({stored = new Map(), reduced = true} = {}) {
  const ids = [...markup.matchAll(/id="(learn-[^"]+|view-learning)"/g)].map(match => match[1]);
  const els = Object.fromEntries(ids.map(id => [id,new Element()]));
  const timers = new Map(); let nextTimer=0;
  const events = [];
  const synced = [];
  const winEvents = {};
  const context = {
    document: {getElementById:id=>els[id],createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),createDocumentFragment:()=>new Element('#fragment')},
    localStorage: {getItem:key=>stored.get(key),setItem:(key,val)=>stored.set(key,val)},
    requestAnimationFrame:fn=>fn(),matchMedia:()=>({matches:reduced}),
    setTimeout:fn=>{const id=++nextTimer;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),
    CustomEvent:class{constructor(type,{detail}={}){this.type=type;this.detail=detail;}},
    dispatchEvent:event=>{events.push(event);for(const fn of winEvents[event.type]||[]) fn(event);},
    addEventListener:(name,fn)=>{(winEvents[name]||=[]).push(fn);}
  };
  context.window=context;
  context.FEIFEI_AUTH={saveProgress:state=>synced.push(JSON.parse(JSON.stringify(state)))};
  const v=vm.createContext(context);
  for (const source of [data,core,ui]) vm.runInContext(source,v);
  context.FEIFEI_LEARN.activate();
  return {els,stored,events,synced,lessons:context.FEIFEI_LEARNING_DATA.lessons,learn:context.FEIFEI_LEARN,changeAccount:(user,progress)=>context.dispatchEvent({type:'feifei:auth-change',detail:{user,progress}}),flush:()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn();}}};
}

function completeQuiz(inst,id,start=0) {
  const {els,lessons}=inst;
  const questions=lessons.find(x=>x.id===id).questions;
  for(let i=start;i<questions.length;i++){
    els['learn-quiz-options'].children[questions[i].correct].fire('click');
    els['learn-submit'].fire('click');
    if(i<questions.length-1)els['learn-submit'].fire('click');
  }
}
test('课程地图、答错重试、首次奖励、复习与浏览器进度保存完整运行', () => {
  const inst=mount(); const {els,learn}=inst;
  assert.equal(els['learn-chapters'].children.length,5);
  assert.equal(els['learn-coins'].textContent,'0');
  els['learn-continue'].fire('click');
  assert.match(els['learn-lesson-title'].textContent,/股票/);
  assert.equal(els['learn-map'].hidden,true);
  els['learn-quiz-options'].children[0].fire('click');
  els['learn-submit'].fire('click');
  assert.match(els['learn-feedback'].text,/再试一次/);
  assert.equal(els['learn-coins'].textContent,'0');
  els['learn-quiz-options'].children[1].fire('click');
  els['learn-submit'].fire('click');
  assert.equal(learn.getGrowth().coins,0);
  assert.match(els['learn-feedback'].text,/下一题/);
  els['learn-submit'].fire('click');
  completeQuiz(inst,'stock',1);
  assert.match(els['learn-feedback'].text,/吃掉了 1 枚/);
  assert.equal(els['learn-coins'].textContent,'1');
  assert.equal(els['learn-progress'].value,1);
  assert.equal(learn.getGrowth().coins,1);
  els['learn-submit'].fire('click');
  assert.equal(learn.getGrowth().coins,1);
  learn.openLesson('stock');
  completeQuiz(inst,'stock');
  assert.match(els['learn-feedback'].text,/不重复发放/);
  assert.equal(learn.getGrowth().coins,1);
  const restored=mount({stored:inst.stored});
  assert.equal(restored.els['learn-coins'].textContent,'1');
  assert.equal(restored.learn.getGrowth().coins,1);
});

test('金币飞行动效在普通模式触发，结束后更新体型并发出学习进度事件', () => {
  const inst=mount({reduced:false});const {els,learn,events}=inst;
  learn.openLesson('stock');completeQuiz(inst,'stock');
  assert.equal(els['learn-flight-coin'].hidden,false);
  assert.ok(els['learn-flight-coin'].classList.contains('flying'));
  assert.ok(els['learn-pig-stage'].classList.contains('is-feeding'));
  assert.equal(els['learn-count-text'].textContent,'0 / 30');
  assert.equal(learn.getGrowth().coins,1);
  inst.flush();
  assert.equal(els['learn-flight-coin'].hidden,true);
  assert.equal(els['learn-count-text'].textContent,'1 / 30');
  assert.ok(events.some(event=>event.type==='feifei:learning-progress'&&event.detail.coins===1));
  els['learn-ask'].fire('click');
  assert.match(events.at(-1).detail.question,/股票/);
});

test('游客、甲账户、乙账户的学习进度分开保存，退出恢复原游客进度', () => {
  const inst=mount();const {els,learn,synced}=inst;
  learn.openLesson('stock');completeQuiz(inst,'stock');
  assert.equal(learn.getGrowth().coins,1);
  inst.changeAccount({id:'account-a',username:'甲'},{completed:['pmi','cpi']});
  assert.equal(els['learn-coins'].textContent,'2');
  learn.openLesson('index');completeQuiz(inst,'index');
  assert.equal(learn.getGrowth().coins,3);
  assert.ok(synced.at(-1).completed.includes('index'));
  inst.changeAccount({id:'account-b',username:'乙'},{completed:[]});
  assert.equal(learn.getGrowth().coins,0);
  inst.changeAccount(null,null);assert.equal(learn.getGrowth().coins,1);
  assert.ok(learn.getState().completed.includes('stock'));
  inst.changeAccount({id:'account-a',username:'甲'},{completed:['pmi','cpi']});
  assert.equal(learn.getGrowth().coins,3);
});

test('拖动成长预览只改变展示体型，不改变实际金币、课程状态及保存记录', () => {
  const inst=mount();const {els,learn,stored}=inst;
  learn.openLesson('stock');completeQuiz(inst,'stock');
  const saved=stored.get('feifei-learning-v1');
  assert.match(els['learn-growth-pig'].src,/growth-small\.png/);
  els['learn-preview-range'].value='5';els['learn-preview-range'].fire('input');
  assert.match(els['learn-growth-pig'].src,/growth-round\.png/);
  els['learn-preview-range'].value='15';els['learn-preview-range'].fire('input');
  assert.match(els['learn-growth-pig'].alt,/大肥猪.*预览/);
  assert.match(els['learn-growth-pig'].src,/growth-large\.png/);
  assert.equal(els['learn-stage-name'].textContent,'小小猪');
  assert.equal(els['learn-count-text'].textContent,'1 / 30');
  assert.equal(learn.getGrowth().coins,1);
  assert.equal(stored.get('feifei-learning-v1'),saved);
  els['learn-preview-reset'].fire('click');
  assert.equal(els['learn-growth-pig'].alt,'小小猪');
  assert.match(els['learn-growth-pig'].src,/growth-small\.png/);
  assert.equal(els['learn-preview-range'].value,'1');
});

test('衣柜锁定阶段不可选择，已解锁形象可切换且刷新后保留',()=>{
  const first=mount();
  assert.equal(first.learn.getSelectedPet(),'small');
  assert.equal(first.learn.selectPet('flower'),true);
  assert.equal(first.learn.selectPet('orange'),false);
  assert.equal(first.learn.selectPet('large'),false);
  const progress={completed:['stock','index','etf','change','volume','candle']};
  first.changeAccount({id:'wardrobe-user'},progress);
  assert.equal(first.learn.selectPet('large'),false);
  assert.equal(first.learn.selectPet('small'),true);
  const state=first.learn.getState();
  assert.ok(state.completed.length>=5);
  {
    assert.equal(first.learn.selectPet('orange'),true);
    assert.equal(first.learn.getSelectedPet(),'orange');
    assert.equal(first.learn.selectPet('lion'),false);
    const second=mount({stored:first.stored});
    second.changeAccount({id:'wardrobe-user'},progress);
    assert.equal(second.learn.getSelectedPet(),'orange');
    second.changeAccount(null,null);
    assert.equal(second.learn.getSelectedPet(),'flower');
  }
});
