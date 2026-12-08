import calendar from '../data/trade-dates.json' with {type: 'json'};
import {shanghai} from './daily-core.mjs';

const retryDelay = 10 * 60_000;
const headers = {'cache-control': 'no-store'};

function closingDate(now) {
  const clock = shanghai(now);
  const day = clock.slice(0, 10);
  const latest = clock.slice(11, 16) >= '16:10' ? day : shanghai(now - 86_400_000).slice(0, 10);
  if (Number(latest.slice(0, 4)) <= calendar.year) return calendar.dates.findLast(date => date <= latest);
  const date = new Date(latest);
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

async function fetchBreadth(date, token, fetcher) {
  const tradeDate = date.replaceAll('-', '');
  const response = await fetcher('https://api.tushare.pro', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({api_name: 'daily', token, params: {trade_date: tradeDate},
      fields: 'ts_code,trade_date,close,pre_close,vol'})
  });
  if (!response.ok) return null;
  const {code, data} = await response.json();
  if (code !== 0 || !Array.isArray(data?.items) || !Array.isArray(data.fields)) return null;
  const columns = ['ts_code', 'trade_date', 'close', 'pre_close', 'vol'].map(name => data.fields.indexOf(name));
  if (columns.includes(-1) || data.items.length >= 6000) return null;
  const seen = new Set();
  const breadth = {up: 0, down: 0, flat: 0};
  for (const row of data.items) {
    const [symbol, session, close, previous, volume] = columns.map(index => row[index]);
    if (session !== tradeDate) return null;
    if (!/^\d{6}\.(SH|SZ|BJ)$/.test(symbol) || seen.has(symbol) ||
        ![close, previous, volume].every(value => Number.isFinite(value) && value > 0)) continue;
    seen.add(symbol);
    breadth[close > previous ? 'up' : close < previous ? 'down' : 'flat']++;
  }
  return seen.size ? breadth : null;
}

export function createMarketClose({fetcher = (...args) => fetch(...args), clock = () => Date.now()} = {}) {
  let cached;
  let pending;
  return async function marketClose(request, token, db) {
    if (request.method !== 'GET') return new Response(null, {status: 405, headers: {allow: 'GET'}});
    const now = clock();
    const date = closingDate(now);
    const empty = {date, breadth: null};
    if (!date || !token) return Response.json(empty, {headers});
    if (cached?.date === date && (cached.breadth || now < cached.retryAt)) {
      return Response.json({date, breadth: cached.breadth}, {headers});
    }
    if (pending?.date !== date) {
      const read = async () => {
        const key = 'close-breadth';
        const asOf = Date.parse(date);
        try {
          if (db) {
            const saved = await db.prepare('SELECT snapshot_json, as_of FROM market_snapshots WHERE code=?').bind(key).first();
            if (saved?.as_of === asOf) {
              const {breadth} = JSON.parse(saved.snapshot_json);
              if (breadth) return breadth;
            }
            const claim = await db.prepare(`INSERT INTO market_snapshots(code,as_of,snapshot_json,fetched_at) VALUES (?,?,'{}',?)
              ON CONFLICT(code) DO UPDATE SET as_of=excluded.as_of,snapshot_json='{}',fetched_at=excluded.fetched_at
              WHERE market_snapshots.as_of<excluded.as_of OR (market_snapshots.as_of=excluded.as_of
                AND market_snapshots.snapshot_json='{}' AND market_snapshots.fetched_at<=?)`)
              .bind(key, asOf, now, now - retryDelay).run();
            if (!claim.meta.changes) return null;
          }
          const breadth = await fetchBreadth(date, token, fetcher);
          if (db && breadth) {
            await db.prepare('UPDATE market_snapshots SET snapshot_json=? WHERE code=? AND as_of=?')
              .bind(JSON.stringify({breadth}), key, asOf).run();
          }
          return breadth;
        } catch { return null; }
      };
      const job = read().then(breadth => {
        if (!cached || date >= cached.date) cached = {date, breadth, retryAt: now + retryDelay};
        return breadth;
      }).finally(() => { if (pending?.job === job) pending = undefined; });
      pending = {date, job};
    }
    return Response.json({date, breadth: await pending.job}, {headers});
  };
}
