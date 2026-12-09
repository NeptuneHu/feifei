import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// Minimal DOM contract for UI state regression, not a visual browser test.
class Element {
  constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.events = {}; this.value = ''; this.textContent = ''; this.hidden = false; }
  append(...children) { for (const child of children) this.children.push(...(child.tagName === '#FRAGMENT' ? child.children : [child])); }
  prepend(child) { this.children.unshift(child); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, fn) { (this.events[name] ||= []).push(fn); }
  fire(name, event = {}) { for (const fn of this.events[name] || []) fn({target: this, preventDefault() {}, ...event}); }
  focus() {}
  showModal() { this.open = true; }
  close() { this.open = false; }
  get text() { return this.textContent + this.children.map(child => child.text || '').join(''); }
}

const source = await readFile(new URL('../chat.js', import.meta.url), 'utf8');
async function mount(responses, learning = null, native = false, core = null) {
  const ids = ['chat-thread', 'chat-messages', 'chat-welcome', 'chat-selection', 'chat-selection-title', 'chat-selection-time', 'chat-send', 'chat-input', 'chat-new', 'chat-clear-selection', 'chat-status', 'chat-form', 'chat-length',
    'chat-notes-open','chat-note-status','chat-notes','chat-notes-status','chat-notes-list'];
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  const prompt = new Element('button'); prompt.dataset.chatPrompt = '什么是指数？';
  const requests = [];
  const storage = new Map();
  const events = [];
  const winEvents = {};
  const window = {FEIFEI_LEARN: learning, FEIFEI_LEARNING_CORE:core,
    dispatchEvent: event => events.push(event),addEventListener:(type,fn)=>(winEvents[type]||=[]).push(fn)};
  if (native) {
    window.webkit = {messageHandlers: {pet: {postMessage(message) {
      requests.push(message);
      const response = responses.shift();
      queueMicrotask(() => window.onNativeChat(message.id, response.status || 200, response.body));
    }}}};
  }
  const context = {
    window, document: {getElementById: id => elements[id], createElement: tag => new Element(tag), createDocumentFragment: () => new Element('#fragment'), querySelectorAll: selector => selector === '[data-chat-prompt]' ? [prompt] : []},
    sessionStorage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)},
    requestAnimationFrame: fn => fn(), location: {protocol: native ? 'file:' : 'http:'}, URL, TextEncoder, AbortSignal, setTimeout, clearTimeout, crypto,
    CustomEvent: class {constructor(type,{detail} = {}) {this.type=type;this.detail=detail;}},
    fetch: async (url, options) => { requests.push({url, payload: JSON.parse(options.body)}); const response = responses.shift(); return Response.json(response.body, {status: response.status || 200}); }
  };
  vm.runInNewContext(source, context);
  window.FEIFEI_CHAT.init();
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
  return {elements, prompt, requests, chat: window.FEIFEI_CHAT, settle, storage, events,changeAccount:user=>{for(const fn of winEvents['feifei:auth-change']||[])fn({detail:{user}});}};
}

test('快捷提问、连续对话、回复及来源在界面中正确渲染', async () => {
  const ui = await mount([{body: {ok: true, answer: '指数是一组股票表现的综合指标。', sources: [{title: '上证指数', provider: '交易所行情接口', publishedAt: '2026-11-23 14:00:00'}]}}, {body: {ok: true, answer: '成交量是交易数量。', sources: []}}]);
  assert.equal(ui.elements['chat-welcome'].hidden, false);
  ui.prompt.fire('click');
  await ui.settle();
  assert.equal(ui.requests[0].url, '/api/chat');
  assert.equal(ui.requests[0].payload.messages[0].content, '什么是指数？');
  assert.match(ui.elements['chat-messages'].text, /指数是一组股票/);
  assert.match(ui.elements['chat-messages'].text, /参考依据/);
  assert.equal(ui.elements['chat-welcome'].hidden, true);
  ui.elements['chat-input'].value = '成交量呢？';
  ui.elements['chat-input'].fire('input');
  ui.elements['chat-form'].fire('submit');
  await ui.settle();
  assert.equal(ui.requests[1].payload.messages.length, 3);
  assert.equal(ui.requests[1].payload.messages.at(-1).content, '成交量呢？');
  assert.match(ui.elements['chat-messages'].text, /成交量是交易数量/);
  ui.elements['chat-new'].fire('click');
  assert.equal(ui.elements['chat-welcome'].hidden, false);
  assert.equal(ui.elements['chat-messages'].children.length, 0);
});

test('切换账户不会混入其他账号或游客的聊天上下文', async()=>{
  const ui=await mount([{body:{ok:true,answer:'游客回答',sources:[]}},{body:{ok:true,answer:'甲回答',sources:[]}}]);
  ui.prompt.fire('click');await ui.settle();
  assert.match(ui.elements['chat-messages'].text,/游客回答/);
  ui.changeAccount({id:'a'});assert.equal(ui.elements['chat-messages'].children.length,0);
  ui.chat.ask('甲的提问');await ui.settle();
  assert.equal(ui.requests[1].payload.messages.length,1);
  assert.match(ui.elements['chat-messages'].text,/甲回答/);
  ui.changeAccount({id:'b'});assert.equal(ui.elements['chat-messages'].children.length,0);
  ui.changeAccount(null);assert.match(ui.elements['chat-messages'].text,/游客回答/);
  ui.changeAccount({id:'a'});assert.match(ui.elements['chat-messages'].text,/甲回答/);
});

test('AI 回答可推荐相关课程，课程提问会清除原新闻上下文', async () => {
  const learning = {findRelated: () => [{id:'pmi',title:'PMI：经济景气的信号'}], getState: () => ({completed: []})};
  const ui = await mount([{body:{ok:true,answer:'PMI 是一个景气指标。',sources:[]}},{body:{ok:true,answer:'这里是对 PMI 的例子。',sources:[]}}],learning);
  ui.chat.selectNews({title:'测试 PMI 报道',summary:'测试文字',url:'https://finance.eastmoney.com/a/1234.html'});
  await ui.settle();
  const assistant=ui.elements['chat-messages'].children.find(turn=>turn.className==='chat-turn chat-assistant');
  const bubble=assistant.children.find(child=>child.className==='chat-bubble');
  const related=bubble.children.find(child=>child.className==='chat-related');
  assert.match(related.text,/PMI/);
  related.children.find(child=>child.tagName==='BUTTON').onclick();
  assert.equal(ui.events[0].type,'feifei:open-learning');
  assert.equal(ui.events[0].detail.lessonId,'pmi');
  assert.equal(ui.chat.ask('请给我一个 PMI 例子。'),true);
  await ui.settle();
  assert.equal(ui.requests[1].payload.selectedNews,null);
  assert.equal(ui.requests[1].payload.messages.at(-1).content,'请给我一个 PMI 例子。');
});

test('选择新闻会自动发送解读请求，失败可重试而不重复增加用户消息', async () => {
  const ui = await mount([{status: 502, body: {ok: false, message: '暂时不可用'}}, {body: {ok: true, answer: '按摘录解释政策。', sources: [{title: '原文', url: 'https://finance.eastmoney.com/a/1234.html', publishedAt: '2026-11-23 13:00:00'}]}}]);
  assert.equal(ui.chat.selectNews({title: '政策新闻', summary: '已公布安排。', published_at: '2026-11-23 13:00:00', url: 'https://finance.eastmoney.com/a/1234.html'}), true);
  await ui.settle();
  assert.equal(ui.elements['chat-selection'].hidden, false);
  assert.equal(ui.elements['chat-selection-title'].textContent, '政策新闻');
  assert.equal(ui.requests[0].payload.selectedNews.url, 'https://finance.eastmoney.com/a/1234.html');
  const error = ui.elements['chat-messages'].children.find(child => child.className === 'chat-error');
  assert.ok(error);
  error.children.find(child => child.tagName === 'BUTTON').onclick();
  await ui.settle();
  assert.equal(ui.requests[1].payload.messages.length, 1);
  assert.match(ui.elements['chat-messages'].text, /按摘录解释政策/);
  ui.elements['chat-clear-selection'].fire('click');
  assert.equal(ui.elements['chat-selection'].hidden, true);
});

test('首屏解读以关联微课为目标，重试后仍可打开对应课程', async () => {
  const lesson = {id:'interest',title:'利率是什么意思？'};
  const learning = {findRelated:()=>[],getState:()=>({completed:[]})};
  const ui = await mount([{status:502,body:{ok:false,message:'暂时不可用'}},
    {body:{ok:true,answer:'它改变的是借钱的成本。'}}], learning, false, {byId:new Map([[lesson.id,lesson]])});
  ui.chat.selectNews({title:'美联储公布降息决定',summary:'新利率区间已经公布。',url:'https://finance.eastmoney.com/a/1234.html'}, lesson);
  await ui.settle();
  assert.match(ui.requests[0].payload.messages[0].content,/利率是什么意思/);
  assert.equal(ui.requests[0].payload.selectedNews.lessonId,undefined);
  ui.elements['chat-clear-selection'].fire('click');
  ui.elements['chat-messages'].children.find(child=>child.className==='chat-error').children.find(child=>child.tagName==='BUTTON').onclick();
  await ui.settle();
  const assistant = ui.elements['chat-messages'].children.find(turn=>turn.className==='chat-turn chat-assistant');
  assistant.children.find(child=>child.className==='chat-bubble')
    .children.find(child=>child.className==='chat-related').children[1].onclick();
  assert.equal(ui.events[0].detail.lessonId,'interest');
});


test('打包桌宠从 file 页面发起对话，HTML 内渲染回复并携带追问上下文', async () => {
  const ui = await mount([
    {body:{ok:true,answer:'指数反映一组证券的整体走势。'}},
    {body:{ok:true,answer:'例如，指数可以按不同规则选择样本。'}}
  ], null, true);
  assert.equal(ui.chat.ask('什么是指数？'), true);
  await ui.settle();
  assert.equal(ui.requests[0].type, 'chat');
  assert.match(ui.elements['chat-messages'].text, /整体走势/);
  ui.elements['chat-input'].value = '可以举例吗？';
  ui.elements['chat-form'].fire('submit');
  await ui.settle();
  assert.deepEqual(Array.from(ui.requests[1].payload.messages, m => m.role), ['user', 'assistant', 'user']);
  assert.match(ui.elements['chat-messages'].text, /选择样本/);
});

test('桌宠回答推荐课并通过本机桥接保存、读取学习笔记', async () => {
  const sources = [{title:'新闻原文',url:'https://finance.eastmoney.com/a/1234.html'}];
  const notes = [{id:'saved',content:{question:'什么是利率？',answer:'利率体现资金的价格。',sources},memo:'课后复习',createdAt:0}];
  const learning = {findRelated: () => [{id:'interest',title:'利率是什么意思？'}],getState:()=>({completed:[]})};
  const ui = await mount([{body:{ok:true,answer:'利率体现资金的价格。',sources}},
    {body:{ok:true,notes}}, {body:{ok:true,notes}}],learning,true);
  ui.chat.ask('什么是利率？');
  await ui.settle();
  const bubble = ui.elements['chat-messages'].children[1].children[1];
  bubble.children.find(child=>child.className==='chat-related').children[1].onclick();
  assert.equal(ui.events[0].detail.lessonId,'interest');
  const save = bubble.children.find(child=>child.textContent==='保存为笔记');
  save.fire('click',{currentTarget:save});
  await ui.settle();
  assert.equal(ui.requests[1].type,'notes');
  assert.equal(ui.requests[1].payload.content.question,'什么是利率？');
  assert.match(ui.elements['chat-note-status'].textContent,/已保存/);
  ui.elements['chat-notes-open'].fire('click');
  await ui.settle();
  assert.equal(ui.requests[2].payload.action,'list');
  assert.match(ui.elements['chat-notes-list'].text,/新闻原文/);
});
