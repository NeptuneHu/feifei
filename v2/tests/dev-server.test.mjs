import assert from 'node:assert/strict';
import {test} from 'node:test';
import {handleDevRequest} from '../scripts/dev-server.mjs';

function request(path, options) {
  return handleDevRequest(new Request(`http://127.0.0.1:8765${path}`, options), '');
}

test('本地网页与线上静态入口一致', async () => {
  const response = await request('/app');
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.match(page, /data-view="reading">看盘/);
  assert.match(page, /id="chat-form"/);
  assert.match(page, /chat\.js\?v=/);
  const script = await request('/market-data.js');
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /javascript/);
});

test('介绍页和产品页是独立网页，介绍页链接跳转且产品页不设返回网站入口', async () => {
  const landing=await (await request('/')).text();
  const product=await (await request('/app')).text();
  assert.match(landing,/href="app\.html"/);
  assert.doesNotMatch(landing,/演示视频待补充/);
  assert.doesNotMatch(product,/回到网站|href="index\.html"/);
  assert.match(product,/id="learn-preview-range"/);
});

test('本地预览使用相同的读盘接口并支持固定回放', async () => {
  const result = await (await request('/api/market-explain?sample=mixed')).json();
  assert.equal(result.status, 'sample');
  assert.equal(result.overview, '三大指数涨跌分化');
  const stale = await (await request('/api/market-explain?sample=stale')).json();
  assert.equal(stale.status, 'data_unavailable');
});

test('本地预览不公开项目密钥、服务端源码或任意外部主机', async () => {
  for (const path of ['/.env', '/.env.example', '/.tushare-token', '/_worker.js', '/chat-api.js', '/functions/api/snap.js', '/%2eenv']) {
    assert.equal((await request(path)).status, 404);
  }
  const badHost = await handleDevRequest(new Request('http://example.invalid/app'), '');
  assert.equal(badHost.status, 403);
  const crossSite = await request('/api/market-explain?sample=mixed', {headers: {'sec-fetch-site': 'cross-site'}});
  assert.equal(crossSite.status, 403);
});
