import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {dailyWindow, normalizeNews, mergeNews, windowNews, collectNews, validateSelection, buildIssue, createDailyBrief, createPublishedBriefSync} from '../scripts/daily-brief.mjs';

const now = Date.parse('2026-11-29T14:10:00+08:00');
const sample = (i, time='2026-11-29 13:00:00') => ({code:String(20261129000000+i),title:'测试样例 '+i,summary:'仅用于测试的虚构新闻材料，不得发布为真实财经报道。',showTime:time});
const response = (rows,cursor='') => Response.json({data:{fastNewsList:rows,sortEnd:cursor}});
const select = (id,i=0) => ({id,category:i%2?'人工智能与科技':'商业与财经',scope:i%2?'international':'domestic',insight:'了解新闻涉及的基本概念。'});
test('北京时间14点切换期次，严格保留24小时窗口且排除未来、重复新闻',()=>{
  assert.equal(dailyWindow(now-11*60000).date,'2026-11-28');
  const window=dailyWindow(now);
  assert.equal(window.date,'2026-11-29');
  const rows=mergeNews([sample(1),sample(1),sample(2,'2026-11-28 14:00:00'),sample(3,'2026-11-29 14:00:00'),sample(4,'2026-11-29 14:01:00'),sample(5,'2026-11-29 15:00:00')],now);
  assert.deepEqual(windowNews(rows,window).map(x=>x.id),[sample(3).code,sample(1).code]);
  assert.equal(normalizeNews(sample(6,'2026-11-31 12:00:00'),now),null);
});
test('只使用接口返回的分页游标，抵达窗口开始后停止',async()=>{
  const cursors=[];
  const result=await collectNews({now,pages:12,fetcher:async url=>{
    const cursor=new URL(url).searchParams.get('sortEnd');cursors.push(cursor);
    if (!cursor) return response([sample(1)],'12345');
    return response([sample(2,'2026-11-28 13:59:00')],'54321');
  }});
  assert.equal(result.complete,true);
  assert.deepEqual(cursors,['','12345']);
  assert.equal(result.rows.length,2);
});
test('模型只能选已存在的候选ID，原文、时间和URL均由程序补回',()=>{
  const candidates=mergeNews([sample(1),sample(2)],now);
  const items=validateSelection({items:[{...select(sample(1).code),title:'模型伪造标题',url:'https://example.invalid/'}]},candidates);
  assert.equal(items[0].title,sample(1).title);
  assert.equal(items[0].url,'https://finance.eastmoney.com/a/'+sample(1).code+'.html');
  assert.throws(()=>validateSelection({items:[select('fake')]},candidates));
  assert.throws(()=>validateSelection({items:[select(sample(1).code),select(sample(1).code)]},candidates));
  const issue=buildIssue(dailyWindow(now),items,{now,complete:false,candidateCount:2});
  assert.match(issue.editions.daily.limitations,/仅收录 1 条/);
  assert.match(issue.editions.daily.limitations,/未逐页独立核验/);
});
async function tempRoot(t) {
  const root=await mkdtemp(join(tmpdir(),'feifei-daily-test-'));t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'data/issues'),{recursive:true});return root;
}
test('每日生成一次，服务重启不重复付费生成，测试数据不写入真实项目',async t=>{
  const root=await tempRoot(t);let calls=0;
  const sampleRows=Array.from({length:16},(_,i)=>sample(i));
  const fetcher=async url=>{
    if(new URL(url).hostname==='api.deepseek.com'){
      calls++;
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:sampleRows.map((row,i)=>select('N'+String(i+1).padStart(3,'0'),i))})}}]});
    }
    return response(sampleRows);
  };
  const publish=async issue=>writeFile(join(root,'data/issues',issue.date+'.json'),JSON.stringify(issue));
  const config={root,now:()=>now,key:()=> 'test-key',fetcher,publish};
  const a=createDailyBrief(config);
  assert.equal((await a.tick()).phase,'published');
  assert.equal((await createDailyBrief(config).tick()).phase,'published');
  assert.equal(calls,1);
  const issue=JSON.parse(await readFile(join(root,'data/issues/2026-11-29.json'),'utf8'));
  assert.equal(issue.editions.daily.itemCount,16);
});
test('API失败保持旧归档并设置重试时间，重试前不重复请求模型',async t=>{
  const root=await tempRoot(t);let calls=0,time=now;
  const fetcher=async url=>{
    if(new URL(url).hostname==='api.deepseek.com'){calls++;return new Response('',{status:429});}
    return response([sample(1)]);
  };
  const svc=createDailyBrief({root,now:()=>time,key:()=> 'test-key',fetcher,publish:()=>assert.fail('不应发布失败结果')});
  let r=await svc.tick();assert.equal(r.phase,'retry_wait');assert.equal(r.attempts,1);
  await svc.tick();assert.equal(calls,1);
  time+=600001;await svc.tick();assert.equal(calls,2);
});


test('本地同步已发布线上期次，保留已有期次并更新发布状态', async t => {
  const root = await tempRoot(t);
  const folder = join(root, 'public/data');
  await mkdir(folder, {recursive:true});
  const window = dailyWindow(now);
  const items = validateSelection({items:[select(sample(1).code)]}, mergeNews([sample(1)], now));
  const today = buildIssue(window, items, {now, complete:true});
  const older = {...today, date:'2026-11-28'};
  await writeFile(join(folder, 'archive.json'), JSON.stringify([older]));
  let calls = 0;
  const sync = createPublishedBriefSync('https://archive.example.test', {
    root, now:() => now,
    fetcher:async url => {
      calls++;
      assert.equal(url.pathname, '/data/archive.json');
      return Response.json([today, older, {...today, date:'2026-11-30'}]);
    },
    publish: async (rows, _root, args) => {
      assert.deepEqual(rows, [today]);
      assert.deepEqual(args, ['--sync-published']);
      await writeFile(join(folder, 'archive.json'), JSON.stringify([...rows, older]));
    }
  });
  assert.deepEqual(await Promise.all([sync(), sync()]), ['synced', 'synced']);
  assert.equal(await sync(), 'synced');
  assert.equal(calls, 1);
  const status = JSON.parse(await readFile(join(folder, 'daily-status.json'), 'utf8'));
  assert.equal(status.date, today.date);
  assert.equal(status.phase, 'published');
  assert.equal(status.count, 1);
});
