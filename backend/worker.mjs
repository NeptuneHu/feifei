// Production Worker: database-backed auth, guarded AI, durable daily issues, and static UI.
import original from '../public/_worker.js';
import {handleCloudAuth,reserveAI,json,sameOrigin} from './cloud-auth.mjs';
import {handleForum} from './forum.mjs';
import {archiveResponse,dailyStatusResponse,runCloudDaily} from './cloud-daily.mjs';
import {createMarketClose} from './market-close.mjs';
const marketClose = createMarketClose();
const {indexFeeds,parseSnapshot,shanghaiTime}=globalThis.FEIFEI_MARKET;
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
async function market(request,env){
  const url=new URL(request.url),feed=indexFeeds.find(f=>f.channel===url.searchParams.get('channel')&&f.code===url.searchParams.get('code'));
  if(!feed||!env.FEIFEI_DB)return original.fetch(request,env);
  const db=env.FEIFEI_DB,now=Date.now();
  let cached=null;
  try{cached=await q(db,'SELECT snapshot_json,as_of,fetched_at FROM market_snapshots WHERE code=?',feed.code).first();}catch{}
  const reply=(body,isCache)=>new Response(body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...(isCache?{'x-feifei-cache':'1'}:{})}});
  if(cached&&now-cached.fetched_at<12000)return reply(cached.snapshot_json,false);
  try{
    const response=await original.fetch(request,env);
    if(response.ok){
      const body=await response.text(),quote=parseSnapshot(body,feed);
      const time=quote?Date.parse(quote.asOf.replace(' ','T')+'+08:00'):NaN;
      if(Number.isFinite(time)&&time<=now+60000&&(!cached||time>=cached.as_of)){
        try{await q(db,`INSERT INTO market_snapshots(code,as_of,snapshot_json,fetched_at) VALUES (?,?,?,?)
          ON CONFLICT(code) DO UPDATE SET as_of=excluded.as_of,snapshot_json=excluded.snapshot_json,fetched_at=excluded.fetched_at WHERE excluded.as_of>=market_snapshots.as_of`,feed.code,time,body,now).run();}catch{}
        return reply(body,false);
      }
    }
  }catch{}
  return cached?reply(cached.snapshot_json,true):json({error:'行情暂不可用'},502);
}
async function flash(request,env,ctx){
  const cache=globalThis.caches?.default;
  const key=new Request(new URL('/api/brief',request.url).href);
  if(cache){const previous=await cache.match(key).catch(()=>null);if(previous)return previous;}
  const res=await original.fetch(request,env);
  if(cache&&res.ok)ctx?.waitUntil(cache.put(key,res.clone()).catch(()=>{}));
  return res;
}
export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url),path=url.pathname;
    if(path.startsWith('/api/auth/'))return handleCloudAuth(request,env);
    if(path.startsWith('/api/forum/'))return handleForum(request,env);
    if(path==='/api/market-close')return marketClose(request,env.TUSHARE_TOKEN,env.FEIFEI_DB);
    if(path==='/data/archive.json'||path==='/data/daily-status.json'){
      if(request.method!=='GET')return new Response(null,{status:405,headers:{allow:'GET'}});
      return path.endsWith('archive.json')?archiveResponse(env):dailyStatusResponse(env);
    }
    if(path==='/api/chat'){
      if(request.method!=='POST')return new Response(null,{status:405,headers:{allow:'POST'}});
      if(!sameOrigin(request))return json({ok:false,message:'请求来源不正确。'},403);
      const blocked=await reserveAI(request,env);if(blocked)return blocked;
      return original.fetch(request,{...env,FEIFEI_LOCAL_PREVIEW:true,
        FEIFEI_READ_MARKET_CLOSE:async () => (await marketClose(new Request(request.url),env.TUSHARE_TOKEN,env.FEIFEI_DB)).json()});
    }
    if(path==='/api/market-explain'&&!url.searchParams.has('sample')){
      // Legacy live route unused by the new app; keep it closed to avoid duplicate billing.
      return json({ok:false,status:'service_unavailable',message:'请使用看盘对话。'},410);
    }
    if(path==='/api/snap'&&request.method==='GET')return market(request,env);
    if(path==='/api/brief'&&request.method==='GET')return flash(request,env,ctx);
    if(path==='/'||path==='/app'||path==='/app/'){
      const target=new URL(path==='/'?'/index.html':'/app.html',url);target.search=url.search;
      return env.ASSETS.fetch(new Request(target,request));
    }
    return original.fetch(request,env);
  },
  async scheduled(controller,env,ctx){
    ctx.waitUntil(runCloudDaily(env,{now:controller.scheduledTime}).then(result=>console.log('daily brief',result.phase,result.date)));
  }
};
