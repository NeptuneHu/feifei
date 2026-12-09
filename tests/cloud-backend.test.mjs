import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleCloudAuth,reserveAI} from '../backend/cloud-auth.mjs';
import {runCloudDaily,archiveResponse,dailyStatusResponse} from '../backend/cloud-daily.mjs';
import worker from '../backend/worker.mjs';

function dbFixture({withThemes=true}={}){
  const conn=new DatabaseSync(':memory:');
  for(const name of ['0001_initial.sql','0002_request_limits.sql','0003_wardrobe.sql','0004_forum.sql','0005_brief_discussions.sql','0006_forum_moderation.sql'])conn.exec(readFileSync(new URL('../backend/migrations/'+name,import.meta.url),'utf8'));
  if(withThemes)conn.exec(readFileSync(new URL('../backend/migrations/0007_wardrobe_themes.sql',import.meta.url),'utf8'));
  const db={
    prepare(sql){return {bind(...args){return {
      async first(){return conn.prepare(sql).get(...args)||null;},
      async all(){return {results:conn.prepare(sql).all(...args)};},
      async run(){return {success:true,meta:conn.prepare(sql).run(...args)};}
    }}};},
    async batch(items){conn.exec('BEGIN');try{const out=[];for(const item of items)out.push(await item.run());conn.exec('COMMIT');return out;}catch(e){conn.exec('ROLLBACK');throw e;}}
  };return {db,conn};
}
const clock=Date.parse('2026-11-29T14:10:00+08:00'), origin='https://feifei.example.invalid';
const envFor=db=>({FEIFEI_DB:db,FEIFEI_AUTH_PEPPER:'test-only-pepper-not-production',DEEPSEEK_API_KEY:'mock-only'});
const req=(path,body,cookie='',headers={})=>new Request(origin+path,{method:body==null?'GET':'POST',headers:{'content-type':'application/json','cf-connecting-ip':'192.0.2.1',...(cookie?{cookie}:{}),...headers},...(body==null?{}:{body:JSON.stringify(body)})});
const cookieOf=res=>res.headers.get('set-cookie')?.split(';')[0]||'';
test('云端注册、会话、登录、进度隔离及持久数据库约束',async t=>{
  const {db,conn}=dbFixture();t.after(()=>conn.close());const env=envFor(db);
  const call=(action,body,cookie)=>handleCloudAuth(req('/api/auth/'+action,body,cookie),env,clock);
  const pass='fake-classroom-test-password';
  let r=await call('register',{username:'甲同学',password:pass,initialProgress:{completed:['stock','stock','bogus']}});assert.equal(r.status,201);const a=await r.json(),aCookie=cookieOf(r);
  assert.match(r.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
  assert.deepEqual(a.progress.completed,['stock']);
  r=await call('register',{username:'乙同学',password:pass});assert.equal(r.status,201);const b=await r.json(),bCookie=cookieOf(r);
  assert.equal((await call('progress',{accountId:a.user.id,progress:{completed:['index']}},bCookie)).status,409);
  r=await call('progress',{accountId:a.user.id,progress:{completed:['index','stock','bogus']}},aCookie);assert.equal(r.status,200);assert.equal((await r.json()).progress.completed.length,2);
  assert.deepEqual((await (await call('session',null,bCookie)).json()).progress.completed,[]);
  assert.equal(conn.prepare('SELECT COUNT(*) AS n FROM lesson_progress').get().n,2);
  assert.ok(!JSON.stringify(conn.prepare('SELECT * FROM accounts').all()).includes(pass));
  assert.ok(!JSON.stringify(conn.prepare('SELECT * FROM sessions').all()).includes(aCookie.split('=')[1]));
  await call('logout',{},aCookie);assert.equal((await (await call('session',null,aCookie)).json()).user,null);
  r=await call('login',{username:'甲同学',password:pass});assert.equal(r.status,200);assert.equal((await r.json()).progress.completed.length,2);
  assert.equal((await call('login',{username:'甲同学',password:'wrong-password'})).status,401);
  assert.equal((await call('register',{username:'甲同学',password:pass})).status,409);
  assert.equal((await handleCloudAuth(req('/api/auth/login',{username:'甲同学',password:pass},'',{origin:'https://other.invalid'}),env,clock)).status,403);
});
test('访客AI额度持久化且超额不触发上游',async t=>{
 const {db,conn}=dbFixture();t.after(()=>conn.close());const env=envFor(db);
 for(let i=0;i<20;i++)assert.equal(await reserveAI(req('/api/chat',{}),env,clock),null);
 assert.equal((await reserveAI(req('/api/chat',{}),env,clock)).status,429);
});
test('云端定时任务采集、生成、发布、重跑去重与归档接口',async t=>{
  const {db,conn}=dbFixture();t.after(()=>conn.close());const env=envFor(db);
  let modelCalls=0;const rows=Array.from({length:16},(_,i)=>({code:String(20261129000000+i),title:'测试样例 '+i,summary:'仅在测试数据库使用的虚构新闻材料，不得写入实际数据。',showTime:'2026-11-29 13:00:00'}));
  const fetcher=async url=>{
    if(new URL(url).hostname==='api.deepseek.com'){
      modelCalls++;return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:rows.map((_,i)=>({id:'N'+String(i+1).padStart(3,'0'),category:i%2?'人工智能与科技':'商业与财经',scope:i%2?'international':'domestic',insight:'理解相关财经知识。'}))})}}]});
    }
    return Response.json({data:{fastNewsList:rows,sortEnd:''}});
  };
  assert.equal((await runCloudDaily(env,{now:clock,fetcher})).phase,'published');
  assert.equal((await runCloudDaily(env,{now:clock,fetcher})).phase,'published');assert.equal(modelCalls,1);
  const archive=await (await archiveResponse(env)).json();assert.equal(archive.length,1);assert.equal(archive[0].editions.daily.digest.length,16);
  assert.equal((await(await dailyStatusResponse(env,clock)).json()).count,16);
});
test('云端入口回落静态网页并拒绝未配置的API',async()=>{
  const assets={fetch:async request=>new Response(new URL(request.url).pathname)};
  assert.equal(await(await worker.fetch(req('/'),{ASSETS:assets})).text(),'/index.html');
  assert.equal(await(await worker.fetch(req('/app'),{ASSETS:assets})).text(),'/app.html');
  assert.equal((await worker.fetch(req('/api/auth/session'),{ASSETS:assets})).status,503);
  assert.equal((await worker.fetch(req('/api/chat',{}),{ASSETS:assets})).status,503);
  assert.equal((await worker.fetch(req('/data/archive.json'),{ASSETS:assets})).status,503);
});

test('云端衣柜迁移保留旧选择，新主题按课程解锁并跨会话保存',async t=>{
  const {db,conn}=dbFixture({withThemes:false});t.after(()=>conn.close());const env=envFor(db);
  const call=(action,body,cookie)=>handleCloudAuth(req('/api/auth/'+action,body,cookie),env,clock);
  const password='classroom-wardrobe-test';
  const r=await call('register',{username:'衣柜测试',password});
  const a=await r.json(),c=cookieOf(r);
  assert.equal(a.appearance,'small');
  assert.equal((await call('appearance',{accountId:a.user.id,pet:'round'},c)).status,403);
  const lessons=globalThis.FEIFEI_LEARNING_DATA.lessons.slice(0,5).map(x=>x.id);
  assert.equal((await call('progress',{accountId:a.user.id,progress:{completed:lessons}},c)).status,200);
  assert.equal((await call('appearance',{accountId:'other',pet:'round'},c)).status,409);
  assert.equal((await call('appearance',{accountId:a.user.id,pet:'large'},c)).status,403);
  assert.equal((await call('appearance',{accountId:a.user.id,pet:'round'},c)).status,200);
  assert.equal((await(await call('session',null,c)).json()).appearance,'round');
  conn.exec(readFileSync(new URL('../backend/migrations/0007_wardrobe_themes.sql',import.meta.url),'utf8'));
  assert.equal((await(await call('session',null,c)).json()).appearance,'round');
  assert.equal((await call('appearance',{accountId:a.user.id,pet:'orange'},c)).status,200);
  assert.equal((await call('appearance',{accountId:a.user.id,pet:'lion'},c)).status,403);
  const more=globalThis.FEIFEI_LEARNING_DATA.lessons.slice(0,10).map(x=>x.id);
  assert.equal((await call('progress',{accountId:a.user.id,progress:{completed:more}},c)).status,200);
  assert.equal((await call('appearance',{accountId:a.user.id,pet:'lion'},c)).status,200);
  assert.equal((await(await call('login',{username:'衣柜测试',password})).json()).appearance,'lion');
  await call('logout',{},c);
  assert.equal((await call('appearance',{accountId:a.user.id,pet:'small'},c)).status,401);
});

test('云端 Worker 路由论坛，真实账号发帖及公开浏览',async t=>{
  const {db,conn}=dbFixture();t.after(()=>conn.close());const env=envFor(db);
  const registration=await handleCloudAuth(req('/api/auth/register',{username:'云端猪圈',password:'class-test-forum'}),env);
  const a=await registration.json(),cookie=cookieOf(registration);
  const call=(action,body,c='')=>worker.fetch(req('/api/forum/'+action,body,c),env);
  const response=await call('create',{accountId:a.user.id,title:'云端财经问题',category:'question',body:'请问指数与单只股票价格有什么不同？'},cookie);
  assert.equal(response.status,201);
  const id=(await response.json()).id;
  const feed=await(await call('feed',{})).json();assert.equal(feed.posts[0].id,id);assert.equal(feed.posts[0].author.username,'云端猪圈');
  assert.equal((await call('edit',{postId:id,accountId:'unknown',title:'无权编辑帖子',body:'未经授权的内容，不应该被写入。',category:'market'},cookie)).status,409);
  assert.equal((await call('comment',{postId:id,body:'未登录评论测试'})).status,401);
});

test('云端简报讨论引用已发布期次，禁止未发布日期',async t=>{
  const {db,conn}=dbFixture();t.after(()=>conn.close());const env=envFor(db);
  const date='2026-11-29';
  conn.prepare('INSERT INTO daily_issues(issue_date,source_kind,generated_at,payload_json) VALUES(?,?,?,?)').run(date,'test',clock,JSON.stringify({date,status:'published',editions:{daily:{status:'published'}}}));
  const registration=await handleCloudAuth(req('/api/auth/register',{username:'简报云端测试',password:'test-brief-discussion'}),env);
  const a=await registration.json(),cookie=cookieOf(registration);
  const payload={accountId:a.user.id,title:'本期简报观点',body:'希望了解本期简报涉及的财经知识。',category:'market',briefDate:date};
  const res=await worker.fetch(req('/api/forum/create',payload,cookie),env);assert.equal(res.status,201);
  assert.equal((await worker.fetch(req('/api/forum/create',{...payload,briefDate:'2099-01-01'},cookie),env)).status,404);
  const feed=await(await worker.fetch(req('/api/forum/feed',{briefDate:date}),env)).json();assert.equal(feed.posts.length,1);assert.equal(feed.posts[0].briefDate,date);
});
