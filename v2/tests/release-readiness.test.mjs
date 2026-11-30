import assert from 'node:assert/strict';
import {test} from 'node:test';
import worker from '../public/_worker.js';
import {readFile, access} from 'node:fs/promises';
import {handleDevRequest} from '../scripts/dev-server.mjs';

test('正式账户和额度未接通时，线上 AI 默认关闭，不会发生模型费用', async t => {
  const calls=[];
  t.mock.method(globalThis,'fetch',async url=>{calls.push(url);throw new Error('unexpected call');});
  const env={DEEPSEEK_API_KEY:'test-key'};
  const origin='https://feifei.example.invalid';
  for(const [path,method] of [['/api/chat','POST'],['/api/market-explain','GET'],['/api/auth/session','GET']]){
    const res=await worker.fetch(new Request(origin+path,{method}),env);
    assert.equal(res.status,503);
    assert.ok(!(await res.text()).includes('test-key'));
  }
  assert.equal((await worker.fetch(new Request(origin+'/api/unknown'),env)).status,404);
  assert.equal((await worker.fetch(new Request(origin+'/api/brief',{method:'POST'}),env)).status,405);
  assert.deepEqual(calls,[]);
});
test('产品入口、所有共享前端和成长素材与预览目录一致',async()=>{
  for(const file of ['index.html','app.html','app.js','auth.js','chat.js','learning.js','learning-core.js','learning-data.js','market-data.js','v2.css','styles.css','landing.css','motion.css','learning.css','auth.css','assets/pig/good.png','assets/pig/bad.png','assets/pig/uncertain.png','assets/pig/growth-small.png','assets/pig/growth-round.png','assets/pig/growth-large.png']){
    const root=await readFile(new URL('../'+file,import.meta.url)),publicFile=await readFile(new URL('../public/'+file,import.meta.url));
    assert.ok(root.equals(publicFile),file);
  }
  const page=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  assert.match(page,/app\.html\?view=reading/);assert.match(page,/app\.html\?view=learning/);
  for(const path of ['/app','/app?view=learning','/app?view=history&date=2026-11-29','/data/archive.json','/data/daily-status.json']){
    const response=await handleDevRequest(new Request('http://127.0.0.1:8765'+path),'');
    assert.equal(response.status,200,path);
  }
  await access(new URL('../backend/migrations/0001_initial.sql',import.meta.url));
});
