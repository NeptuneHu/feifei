import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMarketClose} from '../backend/market-close.mjs';

const request = new Request('http://localhost/api/market-close');
const fields = ['ts_code', 'trade_date', 'close', 'pre_close', 'vol'];
const payload = items => Response.json({code: 0, data: {fields, items}});

test('收盘统计按交易日校验，对并发请求只取一次行情', async () => {
  let calls = 0;
  const close = createMarketClose({
    clock: () => Date.parse('2026-12-08T10:00:00+08:00'),
    async fetcher(_url, options) {
      calls++;
      assert.equal(JSON.parse(options.body).params.trade_date, '20261207');
      return payload([
        ['600001.SH', '20261207', 12, 10, 5],
        ['600001.SH', '20261207', 12, 10, 5],
        ['000001.SZ', '20261207', 9, 10, 5],
        ['920001.BJ', '20261207', 10, 10, 5],
        ['000002.SZ', '20261207', 10, 10, 0]
      ]);
    }
  });
  const result = {date: '2026-12-07', breadth: {up: 1, down: 1, flat: 1}};
  for (const response of await Promise.all([close(request, 'key'), close(request, 'key')])) {
    assert.deepEqual(await response.json(), result);
  }
  assert.deepEqual(await (await close(request, 'key')).json(), result);
  assert.equal(calls, 1);
});

test('不发布日期不匹配的行情，等待重试后接受有效同日数据', async () => {
  let now = Date.parse('2026-12-08T16:11:00+08:00');
  let calls = 0;
  const close = createMarketClose({
    clock: () => now,
    async fetcher() {
      return payload([['600001.SH', ++calls === 1 ? '20261207' : '20261208', 12, 10, 5]]);
    }
  });
  for (let check = 0; check < 2; check++) {
    assert.deepEqual(await (await close(request, 'key')).json(), {date: '2026-12-08', breadth: null});
  }
  assert.equal(calls, 1);
  now += 10 * 60_000;
  assert.deepEqual(await (await close(request, 'key')).json(), {
    date: '2026-12-08', breadth: {up: 1, down: 0, flat: 0}
  });
});
