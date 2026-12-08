import {createServer} from 'node:http';
import {readFile, realpath, stat} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import worker, {selectNews} from '../public/_worker.js';
import {MAX_CHAT_BODY} from '../public/chat-api.js';
import {handleAuth} from './auth-server.mjs';
import {handleLocalForum} from './forum-local.mjs';
import {cachedMarketResponse} from './market-cache.mjs';
import {createMarketClose} from '../backend/market-close.mjs';
import {createDailyBrief, createPublishedBriefSync, publishedBriefOrigin} from './daily-brief.mjs';

const publicRoot = fileURLToPath(new URL('../public/', import.meta.url));
const marketClose = createMarketClose();
async function marketToken() {
  return process.env.TUSHARE_TOKEN?.trim() ||
    (await readFile(new URL('../.tushare-token', import.meta.url), 'utf8').catch(() => '')).trim().split(/\r?\n/, 1)[0];
}
const files = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.zip', 'application/zip']
]);

// Local-only AI acceptance replay. The deployed Worker never handles this sample.
let archiveCache = null;
let archivePending = null;
const archiveHosts = new Set(['www.stats.gov.cn', 'www.pbc.gov.cn', 'www.federalreserve.gov', 'www.szse.cn']);

async function archivedNews() {
  const issues = JSON.parse(await readFile(new URL('../public/data/archive.json', import.meta.url), 'utf8'));
  const stories = (Array.isArray(issues)?issues:[]).flatMap(issue=>issue?.editions?.daily?.stories || []);
  return stories.filter(story => {
    if (story.status !== '已与原文核对' || !story.text || story.text !== story.evidence) return false;
    try {
      const url = new URL(story.url);
      return url.protocol === 'https:' && archiveHosts.has(url.hostname) && !url.username && !url.password;
    } catch { return false; }
  }).map((story, i) => ({
    id: `news-${i + 1}`, title: String(story.title).slice(0, 160), summary: String(story.text).slice(0, 350),
    publishedAt: String(story.publishedAt), url: story.url
  }));
}

async function archiveReplay(key) {
  const base = {sample: 'archive', quotes: [], overview: '本地 AI 联调 · 往期资料'};
  if (!key) return {...base, status: 'model_unavailable', message: '尚未配置 DeepSeek 密钥。'};
  if (archiveCache && archiveCache.expires > Date.now()) return archiveCache.result;
  if (archivePending) return archivePending;
  archivePending = (async () => {
    try {
      const news = await archivedNews();
      const story = news.length ? await selectNews(key, news) : null;
      const result = story
        ? {...base, story, status: 'archive_generated', message: '历史资料回放；真实调用 DeepSeek，非今日新闻。'}
        : {...base, status: 'archive_no_story', message: '真实调用已完成，模型未选出合适的历史新闻。'};
      archiveCache = {result, expires: Date.now() + 180_000};
      return result;
    } catch {
      return {...base, status: 'model_unavailable', message: '历史资料 AI 联调暂未成功，请检查本地网络或密钥。'};
    }
  })().finally(() => { archivePending = null; });
  return archivePending;
}

async function asset(request) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, {status: 405});
  let path;
  try { path = decodeURIComponent(new URL(request.url).pathname); }
  catch { return new Response('Not found', {status: 404}); }
  if (path === '/') path = '/index.html';
  else if (path === '/app' || path === '/app/') path = '/app.html';
  if (path.split('/').some(part => part.startsWith('.')) ||
      path === '/_worker.js' || path === '/chat-api.js' || path.startsWith('/functions/')) {
    return new Response('Not found', {status: 404});
  }
  const type = files.get(extname(path));
  if (!type) return new Response('Not found', {status: 404});
  try {
    const root = await realpath(publicRoot);
    const target = await realpath(resolve(root, `.${path}`));
    if (!target.startsWith(root + sep) || !(await stat(target)).isFile()) {
      return new Response('Not found', {status: 404});
    }
    return new Response(request.method === 'HEAD' ? null : await readFile(target), {
      headers: {'content-type': type, 'cache-control': 'no-store'}
    });
  } catch {
    return new Response('Not found', {status: 404});
  }
}

export async function handleDevRequest(request, key = process.env.DEEPSEEK_API_KEY?.trim() || '', authHandler = handleAuth) {
  // Bind to loopback only; reject cross-site API calls from browser pages.
  const url = new URL(request.url);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return new Response('Forbidden', {status: 403});
  if (url.pathname.startsWith('/api/')) {
    if (request.headers.get('sec-fetch-site') === 'cross-site') return new Response('Forbidden', {status: 403});
    if (url.pathname.startsWith('/api/auth/')) return authHandler(request);
    if (url.pathname.startsWith('/api/forum/')) return handleLocalForum(request);
    if (url.pathname === '/api/market-close') {
      return marketClose(request, await marketToken());
    }
    if (url.pathname === '/api/market-explain' && url.searchParams.size === 1 && url.searchParams.get('sample') === 'archive') {
      if (request.method !== 'GET') return new Response(null, {status: 405, headers: {allow: 'GET'}});
      return Response.json(await archiveReplay(key), {headers: {'cache-control': 'no-store'}});
    }
    const invoke = () => worker.fetch(request, {DEEPSEEK_API_KEY: key, FEIFEI_LOCAL_PREVIEW: true, ASSETS: {fetch: asset},
      FEIFEI_READ_MARKET_CLOSE: async () => (await marketClose(new Request(url), await marketToken())).json()});
    if (url.pathname === '/api/snap') return cachedMarketResponse(request, invoke, fileURLToPath(new URL('../data/cache/market/', import.meta.url)));
    return invoke();
  }
  return asset(request);
}

export function createDevServer({authHandler = handleAuth, syncPublishedBriefs = null} = {}) {
  return createServer(async (req, res) => {
    try {
      if (!req.url?.startsWith('/') || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) {
        res.writeHead(403).end();
        return;
      }
      const url = `http://${req.headers.host}${req.url}`;
      let body;
      if (!['GET', 'HEAD'].includes(req.method)) {
        if (Number(req.headers['content-length']) > MAX_CHAT_BODY) {
          res.writeHead(413, {'content-type': 'application/json; charset=utf-8', 'connection': 'close'}).end(JSON.stringify({ok: false, message: '对话内容过长。'}));
          return;
        }
        const chunks = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > MAX_CHAT_BODY) {
            res.writeHead(413, {'content-type': 'application/json; charset=utf-8', 'connection': 'close'}).end(JSON.stringify({ok: false, message: '对话内容过长。'}));
            return;
          }
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks);
      }
      const request = new Request(url, {method: req.method, headers: req.headers, ...(body ? {body} : {})});
      const syncStatus = syncPublishedBriefs && new URL(url).pathname === '/data/archive.json' &&
        ['GET', 'HEAD'].includes(request.method) ? await syncPublishedBriefs() : null;
      const response = await handleDevRequest(request, undefined, authHandler);
      if (syncStatus) response.headers.set('x-feifei-brief-sync', syncStatus);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(500, {'content-type': 'text/plain; charset=utf-8'});
      res.end('本地预览服务暂不可用。');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8765);
  const origin = await publishedBriefOrigin();
  const syncPublishedBriefs = origin ? createPublishedBriefSync(origin) : null;
  createDevServer({syncPublishedBriefs}).listen(port, '127.0.0.1', () => {
    console.log(`肥肥财经本地预览：http://127.0.0.1:${port}/app`);
    console.log(`AI 看盘：http://127.0.0.1:${port}/app?view=reading`);
    const localDaily = process.env.FEIFEI_DAILY_ENABLED;
    if (localDaily === '1' || (!origin && localDaily !== '0')) createDailyBrief().start();
    if (syncPublishedBriefs) {
      syncPublishedBriefs().then(status => console.log('线上简报归档：' + (status === 'synced' ? '已同步' : '暂不可用，保留本地归档')));
      setInterval(syncPublishedBriefs, 60_000).unref();
    }
    console.log(process.env.DEEPSEEK_API_KEY?.trim() ? 'DeepSeek 密钥已配置（尚未验证）。' : '尚未配置 DeepSeek 密钥；可使用课堂回放。');
  });
}
