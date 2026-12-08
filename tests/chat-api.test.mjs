import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createDevServer, handleDevRequest} from '../scripts/dev-server.mjs';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';

const baseUrl = 'http://127.0.0.1:8765/api/chat';
const testKey = 'mock-key-not-a-real-secret';
const current = new Date('2026-11-23T06:02:00Z');
const newsUrl = 'https://finance.eastmoney.com/a/1234.html';
const names = {'000001': '上证指数', '399001': '深证成指', '399006': '创业板指'};

function request(body, {key = testKey, method = 'POST', headers = {}, url = baseUrl} = {}) {
  return handleDevRequest(new Request(url, {method, headers: {'content-type': 'application/json', ...headers}, ...(['GET', 'HEAD'].includes(method) ? {} : {body: typeof body === 'string' ? body : JSON.stringify(body)})}), key);
}
const question = (content, selectedNews) => ({messages: [{role: 'user', content}], ...(selectedNews ? {selectedNews} : {})});

function mockUpstream(t, {clock = current, stale = false, unavailable = false, modelStatus = 200, answer, closeRows} = {}) {
  const calls = [];
  const received = [];
  t.mock.timers.enable({apis: ['Date'], now: clock});
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = new URL(url);
    calls.push(target.hostname);
    if (target.hostname === 'api.tushare.pro') {
      assert.equal(JSON.parse(options.body).params.trade_date, '20261120');
      return Response.json({code:0,data:{fields:['ts_code','trade_date','close','pre_close','vol'],items:closeRows}});
    }
    if (target.hostname === 'yunhq.sse.com.cn') {
      if (unavailable) throw new Error('offline');
      const code = target.pathname.split('/').at(-1);
      return Response.json({date: stale ? 20261127 : 20261123, time: stale ? 150000 : 140000, snap: [names[code], 1000, 1000, 1020, 980, 1010, 10, 1]});
    }
    if (target.hostname === 'np-weblist.eastmoney.com') {
      if (unavailable) return new Response(null, {status: 502});
      return Response.json({data: {fastNewsList: [
        {title: '测试资讯：公布政策安排', summary: '适用范围与实施时间已经公布。', showTime: stale ? '2026-11-28 12:00:00' : '2026-11-23 13:00:00', code: '1234'},
        {title: '失效时间测试', summary: '不能当作有效消息', showTime: '2026-11-31 10:00:00', code: '1235'}
      ]}});
    }
    assert.equal(target.href, 'https://api.deepseek.com/chat/completions');
    assert.equal(options.headers.authorization, `Bearer ${testKey}`);
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'deepseek-flash');
    assert.equal(payload.response_format.type, 'json_object');
    const input = JSON.parse(payload.messages[1].content);
    received.push(input);
    if (modelStatus !== 200) return new Response(null, {status: modelStatus});
    const output = answer ? answer(input) : {answer: '这是用于验证对话流程的模拟回答。', sourceIds: []};
    return Response.json({choices: [{finish_reason: 'stop', message: {content: JSON.stringify(output)}}]});
  });
  return {calls, received};
}

test('收盘解读复用服务端同日统计，隔离其他交易日行情和客户端数字', async t => {
  const previous = process.env.TUSHARE_TOKEN;
  process.env.TUSHARE_TOKEN = 'mock-close';
  t.after(() => {
    if (previous === undefined) delete process.env.TUSHARE_TOKEN;
    else process.env.TUSHARE_TOKEN = previous;
  });
  const {calls, received} = mockUpstream(t, {
    closeRows:[['600001.SH','20261120',12,10,100],['000001.SZ','20261120',8,10,100]],
    answer:()=>({answer:'上涨一家、下跌一家。',sourceIds:['market-close']})
  });
  const chat = {...question('解释收盘家数。'),closeDate:'2026-11-20',breadth:{up:999}};
  const result = await request(chat);
  assert.equal(result.status,200);
  assert.deepEqual(received[0].close,{id:'market-close',date:'2026-11-20',up:1,down:1,flat:0});
  assert.deepEqual(received[0].quotes,[]);
  assert.equal((await result.json()).sources[0].provider,'Tushare');
  assert.equal((await request({...chat,closeDate:'2026-11-19'})).status,409);
  assert.equal(calls.filter(host=>host==='api.tushare.pro').length,1);
  assert.equal(calls.filter(host=>host==='api.deepseek.com').length,1);
});

test('看盘对话读取校验过的三大指数并返回服务端对应出处', async t => {
  const {received} = mockUpstream(t, {answer: () => ({answer: '三大指数当前快照均上涨1%。', sourceIds: ['quote-000001', 'quote-399001', 'quote-399006']})});
  const response = await request(question('今天市场怎么样？'));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.sources.length, 3);
  assert.equal(data.sources[0].title, '上证指数');
  assert.equal(data.sources[0].publishedAt, '2026-11-23 14:00:00');
  assert.equal(data.sources[0].note, '当日快照');
  assert.equal(received[0].quotes.length, 3);
  assert.equal(received[0].news.length, 1);
  assert.match(received[0].quoteStatus, /当日/);
  assert.ok(!JSON.stringify(data).includes(testKey));
});

test('点击新闻后服务端按原文链接匹配快讯，并保留连续追问', async t => {
  const {received} = mockUpstream(t, {answer: () => ({answer: '依据这条快讯，可以先理解政策适用范围和实施时间。', sourceIds: ['news-1']})});
  const body = {messages: [{role: 'user', content: '政策是什么意思？'}, {role: 'assistant', content: '政策是公共管理安排。'}, {role: 'user', content: '那这条新闻怎么理解？'}], selectedNews: {title: '客户端标题不能覆盖服务端', summary: '客户端内容', publishedAt: '2026-11-23 13:00:00', url: newsUrl}};
  const response = await request(body);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(received[0].selectedNewsId, 'news-1');
  assert.equal(received[0].history.length, 2);
  assert.equal(received[0].question, '那这条新闻怎么理解？');
  assert.equal(received[0].news[0].title, '测试资讯：公布政策安排');
  assert.ok(!JSON.stringify(received[0]).includes('客户端标题不能覆盖服务端'));
  assert.deepEqual(data.sources[0], {kind: 'news', title: '测试资讯：公布政策安排', publishedAt: '2026-11-23 13:00:00', url: newsUrl, note: '当日东方财富快讯摘录（非全文）', provider: '东方财富'});
});

test('周末旧行情明确标记历史，而金融概念及新闻仍能对话', async t => {
  const {received} = mockUpstream(t, {clock: new Date('2026-11-28T05:00:00Z'), stale: true, answer: () => ({answer: '当前取得的是昨日收盘附近的历史快照，并非今天的交易行情。', sourceIds: ['quote-000001']})});
  const data = await (await request(question('今天行情怎么样？'))).json();
  assert.equal(data.ok, true);
  assert.match(data.sources[0].note, /历史快照/);
  assert.match(received[0].quoteStatus, /非当日/);
  assert.equal(received[0].news[0].publishedAt, '2026-11-28 12:00:00');
});

test('行情与快讯不可用时仍可解释基础金融概念', async t => {
  const {received, calls} = mockUpstream(t, {unavailable: true});
  const response = await request(question('什么是市场指数？'));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.ok, true);
  assert.deepEqual(received[0].quotes, []);
  assert.deepEqual(received[0].news, []);
  assert.match(received[0].quoteStatus, /尚未齐备/);
  assert.match(received[0].newsStatus, /暂未取得/);
  assert.equal(calls.at(-1), 'api.deepseek.com');
});

test('未匹配的历史或缓存新闻按未重新核对的摘录处理，并保留允许的原文', async t => {
  const {received} = mockUpstream(t, {unavailable: true, answer: () => ({answer: '按你所选的历史摘录，可以学习这个概念。', sourceIds: ['selected-excerpt']})});
  const selected = {title: '往期资料测试', summary: '一段历史摘录', publishedAt: '2026-10-31', url: 'https://www.stats.gov.cn/test'};
  const response = await request(question('请解释这条新闻', selected));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(received[0].selectedNewsId, 'selected-excerpt');
  assert.match(received[0].news[0].status, /未能重新核对/);
  assert.equal(data.sources[0].url, selected.url);
  assert.match(data.sources[0].note, /不能断言为事实/);
});

test('模型虚构来源ID或请求失败时不向前端返回假答案', async t => {
  mockUpstream(t, {answer: () => ({answer: '错误示例', sourceIds: ['nonexistent']})});
  const response = await request(question('解释今天行情'));
  assert.equal(response.status, 502);
  const data = await response.json();
  assert.equal(data.ok, false);
  assert.equal(data.answer, undefined);
});

test('模型限流时提供可重试错误且不泄露凭据', async t => {
  mockUpstream(t, {modelStatus: 429});
  const response = await request(question('解释今天行情'));
  assert.equal(response.status, 502);
  assert.ok(!(await response.text()).includes(testKey));
});

test('缺密钥、非法消息、跨站请求、非POST以及超长输入均不请求上游', async t => {
  const {calls} = mockUpstream(t);
  const responses = await Promise.all([
    request(question('什么是指数？'), {key: ''}),
    request({messages: [{role: 'system', content: '测试'}]}),
    request(question('问题'), {headers: {origin: 'https://example.invalid'}}),
    request(question('问题'), {method: 'GET'}),
    request(question('一'.repeat(601))),
    request('x'.repeat(25_000)),
    request('not-json')
  ]);
  assert.deepEqual(responses.map(r => r.status), [503, 400, 403, 405, 400, 413, 400]);
  assert.deepEqual(calls, []);
});

test('根目录与预览目录前端同步，且今日快讯具备AI解读入口', async () => {
  for (const file of ['app.html', 'app.js', 'chat.js', 'v2.css']) {
    assert.equal(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'), await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8'));
  }
  const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(app, /让肥肥解读/);
  assert.match(app, /window\.FEIFEI_CHAT\?\.selectNews/);
  assert.match(app, /往期财经资料/);
  assert.match(await readFile(new URL('../chat.js', import.meta.url), 'utf8'), /fetch\('\/api\/chat'/);
});

test('Node 本地 HTTP 适配器正确读取 POST JSON 并转发到聊天 Worker', async t => {
  const {received} = mockUpstream(t);
  const previous = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = testKey;
  t.after(() => { if (previous == null) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = previous; });
  const body = Buffer.from(JSON.stringify(question('通过本地服务器解释指数。')));
  const req = Readable.from([body.subarray(0, 12), body.subarray(12)]);
  Object.assign(req, {url: '/api/chat', method: 'POST', headers: {host: '127.0.0.1:8765', 'content-type': 'application/json', 'content-length': String(body.length)}});
  const result = {};
  const res = {headersSent: false, writeHead(status) { result.status = status; this.headersSent = true; return this; }, end(value) { result.body = value; return this; }};
  const server = createDevServer();
  await server.listeners('request')[0](req, res);
  assert.equal(result.status, 200);
  assert.equal(JSON.parse(result.body.toString()).ok, true);
  assert.equal(received[0].question, '通过本地服务器解释指数。');
});
