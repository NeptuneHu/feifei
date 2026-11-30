import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../market-data.js';

const {indexFeeds, marketMood, marketOverview, parseSnapshot, readingSample, snapshotIssue} = globalThis.FEIFEI_MARKET;
const endpoint = 'https://feifei.example/api/market-explain';
const clock = new Date('2026-11-23T06:02:00Z');
const env = {DEEPSEEK_API_KEY: 'test-key'};

function snapshot(feed, date = 20261123, time = 140000) {
  return JSON.stringify({date, time, snap: [feed.name, 1000, 1000, 1020, 980, 1010, 10, 1]});
}

async function request(test, options = {}) {
  const {default: worker} = await import(`../public/_worker.js?test=${encodeURIComponent(test.name)}`);
  return worker.fetch(new Request(`${endpoint}${options.query || ''}`, {method: options.method}), {...(options.env || {}), FEIFEI_LOCAL_PREVIEW: true});
}

function upstream(test, {stale = false, invalidModel = false, failModel = false, emptyNews = false, noStory = false} = {}) {
  const calls = [];
  test.mock.timers.enable({apis: ['Date'], now: clock});
  test.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = new URL(url);
    calls.push(target.hostname);
    if (target.hostname === 'yunhq.sse.com.cn') {
      const feed = indexFeeds.find(item => target.pathname.endsWith(`/${item.code}`));
      return new Response(snapshot(feed, stale && feed.code === '399006' ? 20261120 : undefined));
    }
    if (target.hostname === 'np-weblist.eastmoney.com') {
      return Response.json({data: {fastNewsList: emptyNews ? [] : [
        {title: '测试政策公布实施安排', summary: '安排包含实施时间和适用范围。', showTime: '2026-11-23 13:00:00', code: '1234'},
        {title: '重复抓取的同一条快讯', showTime: '2026-11-23 13:00:00', code: '1234'},
        {title: '另一条报道解读同一测试政策', summary: '介绍了适用范围。', showTime: '2026-11-23 13:30:00', code: '4567'},
        {title: '用于测试的旧快讯', showTime: '2026-11-20 13:00:00', code: '5678'},
        {title: '超过当前时间的快讯', showTime: '2026-11-23 15:00:00', code: '6789'}
      ]}});
    }
    assert.equal(target.href, 'https://api.deepseek.com/chat/completions');
    assert.equal(options.headers.authorization, 'Bearer test-key');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'deepseek-flash');
    const input = JSON.parse(payload.messages[1].content);
    assert.deepEqual(input.map(item => item.title), ['测试政策公布实施安排', '另一条报道解读同一测试政策']);
    assert.ok(input.every(item => item.publishedAt.startsWith('2026-11-23') && !('url' in item)));
    if (failModel) return new Response(null, {status: 429});
    const content = JSON.stringify({
      story: noStory ? null : {
        summary: '测试政策已公布实施安排，明确了实施时间和适用范围。',
        whyRead: '了解哪些对象受政策覆盖，以及何时开始实施。',
        sourceIds: [invalidModel ? 'unknown' : 'news-1', 'news-2']
      }
    });
    return Response.json({choices: [{finish_reason: 'stop', message: {content}}]});
  });
  return calls;
}

test('共享计算对分化和旧行情给出不同结果', () => {
  const {quotes, now} = readingSample('mixed');
  assert.equal(snapshotIssue(quotes, now), '');
  assert.equal(marketMood(quotes).label, '冷');
  assert.equal(marketOverview(quotes), '三大指数涨跌分化');
  assert.equal(marketOverview(quotes.map(quote => ({...quote, changePercent: 0}))), '三大指数均持平');
  assert.equal(marketMood(quotes).average.toFixed(2), '-0.35');
  assert.match(snapshotIssue(readingSample('stale').quotes, now), /非当日/);
  assert.match(snapshotIssue(quotes, now + 6 * 60_000), /超过五分钟/);
});

test('拒绝无效日期或涨跌与现价不一致的行情', () => {
  const [feed] = indexFeeds;
  assert.equal(parseSnapshot(snapshot(feed), feed).asOf, '2026-11-23 14:00:00');
  assert.equal(parseSnapshot(snapshot(feed, 20261131), feed), null);
  assert.equal(parseSnapshot(snapshot(feed, 20261123, 246000), feed), null);
  assert.equal(parseSnapshot(snapshot(feed).replace('1010,10', '1010,12'), feed), null);
});

test('课堂回放直接给出分化结论，且无需调用接口', async (t) => {
  const calls = upstream(t);
  const response = await request(t, {query: '?sample=mixed', env});
  const result = await response.json();
  assert.equal(result.status, 'sample');
  assert.equal(result.temperature.label, '冷');
  assert.equal(result.overview, '三大指数涨跌分化');
  assert.deepEqual(calls, []);
});

test('实时行情含有旧快照时拦截模型调用', async (t) => {
  const calls = upstream(t, {stale: true});
  const response = await request(t, {env});
  const result = await response.json();
  assert.equal(result.status, 'data_unavailable');
  assert.match(result.message, /非当日/);
  assert.equal(result.temperature, undefined);
  assert.deepEqual(calls, Array(3).fill('yunhq.sse.com.cn'));
});

test('合并同一事件并引用服务端提供的两条原文', async (t) => {
  const calls = upstream(t);
  const response = await request(t, {env});
  const result = await response.json();
  assert.equal(result.status, 'generated');
  assert.equal(result.temperature.label, '暖');
  assert.equal(result.overview, '三大指数集体上涨');
  assert.match(result.story.summary, /公布实施安排/);
  assert.match(result.story.whyRead, /政策覆盖/);
  assert.deepEqual(result.story.sources, [
    {title: '测试政策公布实施安排', url: 'https://finance.eastmoney.com/a/1234.html', publishedAt: '2026-11-23 13:00:00'},
    {title: '另一条报道解读同一测试政策', url: 'https://finance.eastmoney.com/a/4567.html', publishedAt: '2026-11-23 13:30:00'}
  ]);
  assert.equal(calls.at(-1), 'api.deepseek.com');
  assert.equal(JSON.stringify(result).includes('test-key'), false);
});

for (const [name, scenario] of [['模型返回未知来源', {invalidModel: true}], ['模型接口限流', {failModel: true}]]) {
  test(`${name}时保留计算结果`, async (t) => {
    upstream(t, scenario);
    const response = await request(t, {env});
    const result = await response.json();
    assert.equal(result.status, 'model_unavailable');
    assert.equal(result.temperature.label, '暖');
    assert.equal(result.overview, '三大指数集体上涨');
    assert.equal(result.story, undefined);
  });
}

test('API 仅接收当前行情和固定课堂场景', async (t) => {
  const calls = upstream(t);
  const [unknown, posted, stale] = await Promise.all([
    request(t, {query: '?prompt=hello', env}),
    request(t, {method: 'POST', env}),
    request(t, {query: '?sample=stale', env})
  ]);
  assert.equal(unknown.status, 400);
  assert.equal(posted.status, 405);
  assert.equal((await stale.json()).status, 'data_unavailable');
  assert.deepEqual(calls, []);
});

test('未配置密钥时保留盘面结论并跳过新闻请求', async (t) => {
  const calls = upstream(t);
  const result = await (await request(t)).json();
  assert.equal(result.status, 'model_unavailable');
  assert.equal(result.overview, '三大指数集体上涨');
  assert.deepEqual(calls, Array(3).fill('yunhq.sse.com.cn'));
});

test('没有候选新闻时保留盘面结论并跳过模型', async (t) => {
  const calls = upstream(t, {emptyNews: true});
  const result = await (await request(t, {env})).json();
  assert.equal(result.status, 'no_news');
  assert.equal(result.overview, '三大指数集体上涨');
  assert.equal(result.story, undefined);
  assert.equal(calls.includes('api.deepseek.com'), false);
});

test('模型可以整期不选新闻', async (t) => {
  const calls = upstream(t, {noStory: true});
  const result = await (await request(t, {env})).json();
  assert.equal(result.status, 'no_news');
  assert.equal(result.story, undefined);
  assert.equal(calls.at(-1), 'api.deepseek.com');
});
