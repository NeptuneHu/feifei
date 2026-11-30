import {readFile, writeFile, mkdir, rename} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
import {shanghai,dailyWindow,mergeNews,windowNews,collectNews,selectCandidates,generateSelection,buildIssue} from '../backend/daily-core.mjs';
export {dailyWindow,normalizeNews,mergeNews,windowNews,collectNews,selectCandidates,validateSelection,generateSelection,buildIssue} from '../backend/daily-core.mjs';
const TEN_MIN = 600_000;

async function readJSON(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}
async function writeJSON(path, value) {
  const temp = path + '.' + randomUUID() + '.tmp';
  await writeFile(temp, JSON.stringify(value, null, 2) + '\n', {mode: 0o600});
  await rename(temp, path);
}
async function publishIssue(issue, root) {
  await new Promise((yes, no) => {
    const child = spawn('python3', [join(root, 'scripts/publish-auto-brief.py')], {cwd: root, stdio: ['pipe', 'ignore', 'ignore']});
    child.once('error', no);
    child.once('close', code => code === 0 ? yes() : no(new Error('publish_failed')));
    child.stdin.on('error', no);
    child.stdin.end(JSON.stringify(issue));
  });
}

// All collection/model calls are server-only. One successful issue per date, no request-driven AI charges.
export function createDailyBrief({root = ROOT, fetcher = fetch, now = Date.now, key = () => process.env.DEEPSEEK_API_KEY?.trim() || '',
  publish = publishIssue, onStatus = () => {}} = {}) {
  const cache = join(root, 'data/cache'), publicData = join(root, 'public/data'), data = join(root, 'data');
  const cacheFile = join(cache, 'daily-news.json'), statusFile = join(cache, 'daily-brief-status.json');
  let running = null, lastCollect = 0;
  async function run(forceRetry = false) {
    const time = now(), window = dailyWindow(time);
    await Promise.all([mkdir(cache,{recursive:true}),mkdir(publicData,{recursive:true}),mkdir(data,{recursive:true})]);
    let rows = mergeNews(await readJSON(cacheFile, []), time);
    let status = await readJSON(statusFile, {});
    const existing = await readJSON(join(data,'issues',window.date+'.json'), null);
    const published = existing?.status === 'published';
    const publicStatus = async (phase, extras = {}) => {
      status = {...status, ...extras, date: window.date, phase, checkedAt: shanghai(now()) + '+08:00'};
      await writeJSON(statusFile,status);
      const visible = {date:status.date,phase:status.phase,checkedAt:status.checkedAt,attempts:status.attempts||0, nextRetryAt:status.nextRetryAt||null, count:status.count||0};
      await writeJSON(join(publicData,'daily-status.json'),visible);
      onStatus(visible);
      return visible;
    };
    if (status.date !== window.date) status = {date:window.date, attempts:0};
    if (time - lastCollect >= TEN_MIN || !lastCollect) {
      const result = await collectNews({now:time,window,pages:1,fetcher});
      rows = mergeNews([...rows,...result.rows],time);
      await writeJSON(cacheFile,rows);
      lastCollect = time;
    }
    if (published) return publicStatus('published',{count:existing.editions?.daily?.itemCount || existing.editions?.daily?.digest?.length || existing.editions?.daily?.stories?.length || 0,nextRetryAt:null});
    if (!key()) return publicStatus('missing_key',{nextRetryAt:null});
    if (!forceRetry && status.nextRetryAt && time < status.nextRetryAt) return status;
    // Bound repeated model spend: four attempts in one publication window, reset at next cutoff.
    if ((status.attempts||0) >= 4) return publicStatus('retry_exhausted',{nextRetryAt:null});
    await publicStatus('collecting');
    const full = status.coverageComplete ? {rows:[],complete:true} : await collectNews({now:time,window,pages:12,fetcher});
    rows = mergeNews([...rows,...full.rows],time);
    await writeJSON(cacheFile,rows);
    const eligible = windowNews(rows,window);
    if (!eligible.length) return publicStatus('news_unavailable',{nextRetryAt:time+TEN_MIN});
    const candidates = selectCandidates(eligible);
    const attempt = (status.attempts||0)+1;
    await publicStatus('generating',{attempts:attempt,nextRetryAt:time+TEN_MIN,coverageComplete:full.complete});
    try {
      const items = await generateSelection(key(),candidates,fetcher);
      const issue = buildIssue(window,items,{now:now(),candidateCount:eligible.length,complete:full.complete});
      await publish(issue,root);
      return publicStatus('published',{count:items.length,nextRetryAt:null});
    } catch (error) {
      const reason = /^(selection_(count|id|labels|insight)|model_http_\d+|incomplete_model|missing_input|publish_failed)$/.test(error?.message || '') ? error.message : (error?.name === 'TimeoutError' ? 'timeout' : 'request_or_parse_failed');
      console.warn('每日简报生成未完成：'+reason);
      return publicStatus(attempt >= 4 ? 'retry_exhausted' : 'retry_wait',{nextRetryAt:attempt >= 4 ? null : now()+TEN_MIN*Math.min(attempt,3)});
    }
  }
  function tick({forceRetry = false} = {}) {
    if (!running) running = run(forceRetry).finally(()=>{running=null;});
    return running;
  }
  function start() {
    const invoke = () => tick().catch(()=>console.warn('每日简报：本次任务未完成，稍后重试。'));
    invoke();
    const timer = setInterval(invoke,60_000);
    timer.unref();
    return ()=>clearInterval(timer);
  }
  return {tick,start};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const service = createDailyBrief({onStatus:s=>console.log('每日简报：',s.date,s.phase,s.count ? s.count+'条' : '')});
  await service.tick({forceRetry:process.argv.includes('--retry-now')});
}
