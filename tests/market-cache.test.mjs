import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cachedMarketResponse} from '../scripts/market-cache.mjs';

const {indexFeeds, parseSnapshot} = globalThis.FEIFEI_MARKET;
const feed = indexFeeds[0];
const request = new Request('http://127.0.0.1/api/snap?channel=sh1&code=000001');
const payload = (date = 20261102) => JSON.stringify({code:feed.code,date,time:150000,snap:[feed.name,1000,1000,1020,980,1010,10,1,123,[0,0]]});

test('解析交易所带嵌套盘口数组的真实格式', () => {
  assert.equal(parseSnapshot(payload(),feed)?.asOf,'2026-11-02 15:00:00');
  assert.equal(parseSnapshot(payload(20261131),feed),null);
});
test('最新有效快照落盘，上游故障或回传旧快照时明确标记缓存', async t => {
  const directory=await mkdtemp(join(tmpdir(),'feifei-quote-cache-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  // Use historical fixture dates, never write test data into the project cache.
  const body = JSON.stringify({date:20200102,time:150000,snap:[feed.name,1000,1000,1020,980,1010,10,1,[0]]});
  const fetchGood = () => Promise.resolve(new Response(body));
  let result = await cachedMarketResponse(request, fetchGood, directory);
  assert.equal(result.headers.get('x-feifei-cache'),null);
  assert.equal(await result.text(),body);
  for (const response of [new Response(null,{status:502}),new Response('bad'),new Response(body.replace('20200102','20200101'))]) {
    result=await cachedMarketResponse(request,async()=>response,directory);
    assert.equal(result.status,200);
    assert.equal(result.headers.get('x-feifei-cache'),'1');
    assert.equal(await result.text(),body);
  }
});
