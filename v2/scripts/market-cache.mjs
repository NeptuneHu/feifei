import {readFile, mkdir, writeFile, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import '../public/market-data.js';

const {indexFeeds, parseSnapshot} = globalThis.FEIFEI_MARKET;
const quoteResponse = (body, cached = false) => new Response(body, {
  headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(cached ? {'x-feifei-cache': '1'} : {})}
});

export async function cachedMarketResponse(request, fetchLatest, directory) {
  const {searchParams} = new URL(request.url);
  const feed = indexFeeds.find(item => item.channel === searchParams.get('channel') && item.code === searchParams.get('code'));
  if (!feed || request.method !== 'GET') return fetchLatest();
  const file = join(directory, feed.code + '.json');
  const validate = body => {
    const q = parseSnapshot(body, feed);
    return q && Date.parse(q.asOf.replace(' ', 'T') + '+08:00') <= Date.now() + 60_000 ? q : null;
  };
  let savedBody = '', saved = null;
  try { savedBody = await readFile(file, 'utf8'); saved = validate(savedBody); } catch {}
  try {
    const response = await fetchLatest();
    if (response.ok) {
      const body = await response.text();
      const quote = validate(body);
      if (quote && (!saved || quote.asOf >= saved.asOf)) {
        try {
          await mkdir(directory, {recursive: true, mode: 0o700});
          const tmp = file + '.' + randomUUID() + '.tmp';
          await writeFile(tmp, body, {mode: 0o600});
          await rename(tmp, file);
        } catch { /* A disk failure must not prevent display of a valid quote. */ }
        return quoteResponse(body);
      }
    }
  } catch { /* The latest valid cache remains available if upstream fails. */ }
  return saved ? quoteResponse(savedBody, true) : Response.json({error: '行情暂不可用'}, {status: 502});
}
