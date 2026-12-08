import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import '../learning-data.js';
import '../graph-core.js';
import {handleDevRequest} from '../scripts/dev-server.mjs';
const g=globalThis.FEIFEI_GRAPH_CORE;
const lessons=globalThis.FEIFEI_LEARNING_DATA.lessons;
test('图谱完整对应30节课程，关联有效、去重且连通',()=>{
  assert.equal(g.nodes.length,30);assert.equal(g.links.length,51);
  assert.deepEqual(g.nodes.map(n=>n.id).sort(),lessons.map(l=>l.id).sort());
  const edges=new Set();
  for(const e of g.links){assert.ok(g.byId.has(e.from)&&g.byId.has(e.to)&&e.from!==e.to&&e.type&&e.explanation);const key=[e.from,e.to].sort().join(':');assert.ok(!edges.has(key));edges.add(key);}
  const seen=new Set(['stock']),queue=['stock'];
  while(queue.length)for(const e of g.neighbors(queue.shift()))if(!seen.has(e.other.id)){seen.add(e.other.id);queue.push(e.other.id);}
  assert.equal(seen.size,30);
});
test('关键词匹配有可解释依据、支持英文边界及章节搜索',()=>{
  const matches=g.match('国家统计局公布CPI同比上涨，市场关注利率预期');
  assert.equal(matches[0].node.id,'cpi');assert.ok(matches.some(x=>x.node.id==='interest'&&x.terms.includes('利率')));
  assert.ok(!g.match('open technology',30).some(x=>x.node.id==='pe'));
  assert.ok(g.search('ETF').some(x=>x.id==='etf'));
  assert.equal(g.search('', 'news').length,6);
  assert.equal(g.search('不存在的概念').length,0);
});
test('图谱前端交互：节点详情、全图、搜索、学习及真实简报回链',async()=>{
  class Element{
    constructor(tag='div'){this.tag=tag;this.children=[];this.attrs={};this.events={};this.style={setProperty(){}};this.classList={toggle(){}};this.textContent='';this.hidden=false;}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;}
    setAttribute(k,v){this.attrs[k]=String(v);}
    getBoundingClientRect(){return {left:0,top:0,width:1800,height:1240};}
    addEventListener(k,f){(this.events[k]||=[]).push(f);}
    fire(k,detail={}){for(const f of this.events[k]||[])f({target:this,preventDefault(){},...detail});}
  }
  const ids=['graph-svg','graph-zoom-in','graph-zoom-out','graph-zoom-reset','graph-expand','graph-canvas-card','graph-detail-jump','graph-zoom-label','graph-visual-caption','graph-results','graph-result-count','graph-node-detail','graph-search','graph-chapter','graph-count','view-graph'];
  const els=Object.fromEntries(ids.map(id=>[id,new Element()]));
  const events=[],winEvents={};
  const ctx=vm.createContext({FEIFEI_GRAPH_CORE:g,FEIFEI_LEARN:{getState:()=>({completed:['stock']})},
    FEIFEI_GRAPH_CONTEXT:()=>[{date:'2026-11-29',title:'CPI与利率观察',text:'居民消费价格'}],
    document:{getElementById:id=>els[id],createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)},
    CustomEvent:class{constructor(type,{detail}={}){this.type=type;this.detail=detail;}},
    dispatchEvent:event=>events.push(event),addEventListener:(k,f)=>{(winEvents[k]||=[]).push(f);}
  });ctx.window=ctx;
  vm.runInContext(await readFile(new URL('../graph.js',import.meta.url),'utf8'),ctx);
  ctx.FEIFEI_GRAPH.activate();
  assert.equal(els['graph-node-detail'].children[1].textContent,'股票');
  const [branches,lessons]=els['graph-svg'].children;
  assert.equal(lessons.children.length,30);
  assert.ok(branches.children.some(el=>el.textContent==='肥肥财经'));
  assert.equal(branches.children.filter(el=>el.tag==='path').length,35);
  assert.equal(lessons.children.filter(el=>el.attrs.transform.startsWith('translate(469 ')).length,18);
  for(const n of lessons.children){
    assert.equal(n.children.filter(el=>el.tag==='line').length,2);
    assert.equal(n.children.filter(el=>el.tag==='text').length,3);
  }
  assert.equal(els['graph-zoom-label'].textContent,'100%');
  els['graph-expand'].fire('click');assert.equal(els['graph-expand'].attrs['aria-pressed'],'true');
  els['graph-detail-jump'].fire('click');assert.equal(els['graph-expand'].attrs['aria-pressed'],'false');
  els['graph-zoom-in'].fire('click');assert.equal(els['graph-zoom-label'].textContent,'125%');
  const zoomed=els['graph-svg'].attrs.viewBox.split(' ').map(Number);assert.equal(zoomed[2],1440);
  els['graph-svg'].fire('pointerdown',{button:0,pointerId:1,clientX:900,clientY:620});
  els['graph-svg'].fire('pointermove',{pointerId:1,clientX:850,clientY:600});
  els['graph-svg'].fire('pointerup',{pointerId:1});
  assert.ok(Number(els['graph-svg'].attrs.viewBox.split(' ')[0])>zoomed[0]);
  els['graph-zoom-out'].fire('click');assert.equal(els['graph-zoom-label'].textContent,'100%');
  els['graph-zoom-reset'].fire('click');assert.equal(els['graph-svg'].attrs.viewBox,'0 0 1800 1240');
  els['graph-svg'].fire('wheel',{deltaY:-100,clientX:900,clientY:620});
  assert.ok(parseInt(els['graph-zoom-label'].textContent)>100);
  els['graph-zoom-reset'].fire('click');
  els['graph-svg'].fire('pointerdown',{button:0,pointerType:'touch',pointerId:3,clientX:700,clientY:620});
  els['graph-svg'].fire('pointerdown',{button:0,pointerType:'touch',pointerId:4,clientX:1100,clientY:620});
  els['graph-svg'].fire('pointermove',{pointerType:'touch',pointerId:4,clientX:1300,clientY:620});
  assert.equal(els['graph-zoom-label'].textContent,'150%');
  els['graph-svg'].fire('pointerup',{pointerId:3});
  els['graph-svg'].fire('pointerup',{pointerId:4});
  ctx.FEIFEI_GRAPH.setNode('cpi');ctx.FEIFEI_GRAPH.activate();
  assert.equal(els['graph-node-detail'].children[1].textContent,'CPI');
  els['graph-node-detail'].children[3].children[0].fire('click');
  assert.equal(events.at(-1).type,'feifei:open-learning');assert.equal(events.at(-1).detail.lessonId,'cpi');
  const news=els['graph-node-detail'].children.at(-1);assert.equal(news.children[0].textContent,'CPI与利率观察');
  news.children[0].fire('click');assert.equal(events.at(-1).detail.date,'2026-11-29');
  els['graph-search'].value='PMI';els['graph-search'].fire('input');const result=els['graph-results'].children.find(x=>x.textContent==='PMI');assert.ok(result);result.fire('click');assert.equal(els['graph-node-detail'].children[1].textContent,'PMI');assert.equal(els['graph-zoom-label'].textContent,'170%');
});
test('图谱页面、资源和部署入口完整',async()=>{
  const page=await(await handleDevRequest(new Request('http://127.0.0.1:8765/app?view=graph'),'')).text();
  assert.match(page,/探索知识图谱/);assert.match(page,/id="view-graph"/);assert.doesNotMatch(page,/<button class="nav-link"[^>]+data-view="graph"/);assert.match(page,/id="graph-zoom-reset"/);
  for(const f of ['graph-core.js','graph.js','graph.css']){
    assert.equal(await readFile(new URL('../'+f,import.meta.url),'utf8'),await readFile(new URL('../public/'+f,import.meta.url),'utf8'));
    assert.equal((await handleDevRequest(new Request('http://127.0.0.1:8765/'+f),'')).status,200);
  }
});
