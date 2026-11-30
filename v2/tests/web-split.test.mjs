import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import web from '../backend/web-worker.mjs';
const base='https://feifei-finance-web.355343413.workers.dev';
test('independent web root routes to app, preserving deep links',async()=>{
  for(const path of ['/','/index.html?view=reading','/app?pet=1','/app/','/app.html?view=learning']){
    const req=new Request(base+path);
    const res=await web.fetch(req,{BACKEND:{fetch:r=>Response.json({url:r.url})}});
    const target=new URL((await res.json()).url);
    assert.equal(target.pathname,'/app.html');assert.equal(target.search,new URL(req.url).search);assert.equal(target.origin,base);
  }
});
test('API, assets, cookies, origin, and request body pass through existing backend unchanged',async()=>{
  for(const path of ['/api/auth/session','/api/chat','/data/archive.json','/styles.css?v=2']){
    const request=new Request(base+path,{...(path==='/api/chat'?{method:'POST',body:'{"message":"hi"}'}:{}),headers:{origin:base,cookie:'feifei_session=test'}});
    await web.fetch(request,{BACKEND:{fetch:async forwarded=>{
      assert.equal(forwarded,request);assert.equal(forwarded.headers.get('origin'),base);assert.equal(forwarded.headers.get('cookie'),'feifei_session=test');
      if(path==='/api/chat')assert.equal(await forwarded.text(),'{"message":"hi"}');
      return new Response('ok');
    }}});
  }
});
test('all local introduction links to the app open in new tabs and keep deep links',async()=>{
  for(const file of ['index.html','public/index.html']){
    const html=await readFile(new URL('../'+file,import.meta.url),'utf8');
    const links=[...html.matchAll(/<a\b[^>]*href="app\.html(?:\?[^"\s]+)?"[^>]*>/g)];
    assert.ok(links.length>=9);
    for(const [tag] of links){assert.match(tag,/target="_blank"/);assert.match(tag,/rel="noopener noreferrer"/);}
  }
  const config=await readFile(new URL('../wrangler.web.toml',import.meta.url),'utf8');
  assert.match(config,/service = "feifei-finance"/);assert.doesNotMatch(config,/\[triggers\]|\[\[d1_databases\]\]/);
});
