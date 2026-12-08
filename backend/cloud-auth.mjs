// Cloudflare-compatible identity and course-progress API. Credentials stay server-side.
import '../public/learning-data.js';
import '../public/learning-core.js';
const core = globalThis.FEIFEI_LEARNING_CORE;
const encode = s => new TextEncoder().encode(s);
const TTL = 7*86400000, COOKIE='feifei_session', ITERATIONS=100000;
const hex = bytes => [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
const unhex = value => Uint8Array.from(value.match(/.{2}/g)||[],v=>parseInt(v,16));
const random = count => crypto.getRandomValues(new Uint8Array(count));
const digest = async value => hex(await crypto.subtle.digest('SHA-256',encode(value)));
const hmac = async (secret,value) => {
  const key=await crypto.subtle.importKey('raw',encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC',key,encode(value)));
};
const same = (a,b) => {let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a[i]||0)^(b[i]||0);return d===0;};
async function verifier(password, salt, pepper) {
  const prehash=await hmac(pepper,'password:'+password);
  const key=await crypto.subtle.importKey('raw',prehash,'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITERATIONS},key,256));
}
export const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'cache-control':'no-store',...headers}});
const fail=(message,status=400)=>json({ok:false,message},status);
const token = request => {
  const value=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  return /^[a-f0-9]{64}$/.test(value||'')?value:'';
};
const cookie = (value,age=TTL/1000) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
const username = value => {
  if(typeof value!=='string')return null;
  const name=value.trim().normalize('NFKC');
  return /^[\p{L}\p{N}_-]{2,24}$/u.test(name)?{name,key:name.toLowerCase()}:null;
};
const validPassword = p=>typeof p==='string'&&p.length>=8&&p.length<=128;
export const sameOrigin = request => {
  const url=new URL(request.url),origin=request.headers.get('origin');
  return !url.search && request.headers.get('sec-fetch-site')!=='cross-site' && (!origin||origin===url.origin);
};
export async function readJson(request,max=16000){
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new Error('type');
  if(Number(request.headers.get('content-length'))>max)throw new Error('size');
  const reader=request.body?.getReader();if(!reader)throw new Error('body');
  let size=0,raw='';const decoder=new TextDecoder();
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw new Error('size');}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
  finally{reader.releaseLock();}
  const value=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('body');return value;
}
const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
async function reserve(db,key,limit,expires){
  return !!(await stmt(db,`INSERT INTO request_limits(bucket,count,expires_at) VALUES (?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<? RETURNING count`,key,expires,limit).first());
}
async function pseudonym(request,pepper){
  // Cloudflare supplies this header; never persist a raw client address.
  return hex(await hmac(pepper,'ip:'+(request.headers.get('cf-connecting-ip')||'unknown'))).slice(0,32);
}
export async function currentAccount(request,db,now=Date.now()){
  const t=token(request);if(!t)return null;
  return stmt(db,`SELECT a.id,a.username FROM sessions s JOIN accounts a ON s.account_id=a.id
     WHERE s.token_digest=? AND s.expires_at>? AND a.disabled_at IS NULL`,await digest(t),now).first();
}
async function appearance(db,id){
  const row=await stmt(db,'SELECT selected_pet FROM learning_state WHERE account_id=?',id).first();
  return core.petStyles.some(p=>p.id===row?.selected_pet)?row.selected_pet:'small';
}
async function progress(db,id){
  const rows=(await stmt(db,'SELECT lesson_id FROM lesson_progress WHERE account_id=? ORDER BY completed_at,lesson_id',id).all()).results||[];
  const state=await stmt(db,'SELECT last_lesson_id FROM learning_state WHERE account_id=?',id).first();
  return core.normalizeState({completed:rows.map(r=>r.lesson_id),lastLesson:state?.last_lesson_id});
}
function progressStatements(db,id,input,now){
  const p=core.normalizeState(input);
  const queries=p.completed.map(lesson=>stmt(db,'INSERT INTO lesson_progress(account_id,lesson_id,completed_at) VALUES (?,?,?) ON CONFLICT(account_id,lesson_id) DO NOTHING',id,lesson,now));
  if(p.lastLesson)queries.push(stmt(db,'INSERT INTO learning_state(account_id,last_lesson_id,updated_at) VALUES (?,?,?) ON CONFLICT(account_id) DO UPDATE SET last_lesson_id=excluded.last_lesson_id,updated_at=excluded.updated_at',id,p.lastLesson,now));
  return queries;
}
async function sessionStatements(db,request,id,now){
  const t=hex(random(32)),old=token(request),queries=[];
  if(old)queries.push(stmt(db,'DELETE FROM sessions WHERE token_digest=?',await digest(old)));
  queries.push(stmt(db,'INSERT INTO sessions(token_digest,account_id,created_at,expires_at) VALUES (?,?,?,?)',await digest(t),id,now,now+TTL));
  return {t,queries};
}
export async function handleCloudAuth(request,env,now=Date.now()){
  const db=env.FEIFEI_DB,pepper=env.FEIFEI_AUTH_PEPPER;
  if(!db||!pepper)return fail('账户服务尚未配置。',503);
  if(!sameOrigin(request))return fail('请求来源不正确。',403);
  const action=new URL(request.url).pathname.slice('/api/auth/'.length);
  if(!['session','register','login','logout','progress','appearance'].includes(action))return fail('账户接口不存在。',404);
  if(request.method!==(action==='session'?'GET':'POST'))return fail('请求方式不正确。',405);
  let body={};
  if(request.method==='POST')try{body=await readJson(request);}catch(e){return fail(e.message==='size'?'请求内容过长。':'需要有效 JSON 请求。',e.message==='size'?413:400);}
  try{
    if(action==='session'){
      const user=await currentAccount(request,db,now);
      return json({ok:true,user,progress:user?await progress(db,user.id):null,...(user?{appearance:await appearance(db,user.id)}:{})});
    }
    if(action==='logout'){
      const t=token(request);if(t)await stmt(db,'DELETE FROM sessions WHERE token_digest=?',await digest(t)).run();
      return json({ok:true,user:null,progress:null},200,{'set-cookie':cookie('',0)});
    }
    if(action==='appearance'){
      const user=await currentAccount(request,db,now);if(!user)return fail('请先登录。',401);
      if(body.accountId!==user.id)return fail('当前会话已切换，请重新登录。',409);
      if(!core.canChoosePet(await progress(db,user.id),body.pet))return fail('该小猪尚未解锁。',403);
      await stmt(db,'INSERT INTO learning_state(account_id,selected_pet,updated_at) VALUES (?,?,?) ON CONFLICT(account_id) DO UPDATE SET selected_pet=excluded.selected_pet,updated_at=excluded.updated_at',user.id,body.pet,now).run();
      return json({ok:true,appearance:body.pet});
    }
    if(action==='progress'){
      const user=await currentAccount(request,db,now);if(!user)return fail('请先登录。',401);
      if(body.accountId!==user.id)return fail('当前会话已切换，请重新同步账号。',409);
      if(!Array.isArray(body.progress?.completed))return fail('学习进度格式不正确。');
      const queries=progressStatements(db,user.id,body.progress,now);if(queries.length)await db.batch(queries);
      return json({ok:true,user,progress:await progress(db,user.id)});
    }
    const name=username(body.username),password=body.password;
    if(!name||!validPassword(password))return fail('请输入 2–24 位用户名及 8–128 位密码。');
    const slot=Math.floor(now/900000),until=(slot+1)*900000;
    const ip=await pseudonym(request,pepper),nameKey=hex(await hmac(pepper,'name:'+name.key)).slice(0,32);
    if(!await reserve(db,'auth:ip:'+slot+':'+ip,18,until)||!await reserve(db,'auth:name:'+slot+':'+nameKey,8,until))return fail('操作过于频繁，请稍后再试。',429);
    const existing=await stmt(db,'SELECT id,username,password_verifier,disabled_at FROM accounts WHERE username_key=?',name.key).first();
    if(action==='register'){
      if(existing)return fail('该用户名已被使用。',409);
      const id=crypto.randomUUID(),salt=random(16),hash=await verifier(password,salt,pepper);
      const created=await sessionStatements(db,request,id,now);
      try{await db.batch([stmt(db,'INSERT INTO accounts(id,username,username_key,password_verifier,created_at) VALUES (?,?,?,?,?)',id,name.name,name.key,`v1:${hex(salt)}:${hash}`,now),...progressStatements(db,id,body.initialProgress,now),...created.queries]);}
      catch{if(await stmt(db,'SELECT id FROM accounts WHERE username_key=?',name.key).first())return fail('该用户名已被使用。',409);throw new Error('register');}
      return json({ok:true,user:{id,username:name.name},progress:await progress(db,id),appearance:await appearance(db,id)},201,{'set-cookie':cookie(created.t)});
    }
    const matched=/^v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(existing?.password_verifier||'');
    const expected=matched?unhex(matched[2]):new Uint8Array(32);
    const actual=unhex(await verifier(password,matched?unhex(matched[1]):new Uint8Array(16),pepper));
    if(!same(actual,expected)||!existing||!matched||existing.disabled_at!==null)return fail('用户名或密码不正确。',401);
    const created=await sessionStatements(db,request,existing.id,now);await db.batch(created.queries);
    return json({ok:true,user:{id:existing.id,username:existing.username},progress:await progress(db,existing.id),appearance:await appearance(db,existing.id)},200,{'set-cookie':cookie(created.t)});
  }catch{return fail('账户服务暂时不可用，请稍后重试。',503);}
}
export async function reserveAI(request,env,now=Date.now()){
  const db=env.FEIFEI_DB,pepper=env.FEIFEI_AUTH_PEPPER;
  if(!db||!pepper||!env.DEEPSEEK_API_KEY?.trim())return fail('AI 服务尚未配置。',503);
  try{
    const day=new Date(now+8*3600000).toISOString().slice(0,10);
    const until=Date.parse(day+'T00:00:00+08:00')+86400000;
    const account=await currentAccount(request,db,now);
    const key=account?'account:'+account.id:'guest:'+await pseudonym(request,pepper);
    // Classroom demo safety: generous but bounded; no billing surprises.
    if(!await reserve(db,'ai:'+day+':'+key,account?60:20,until))return fail('今天的 AI 体验次数已用完，明天再来吧。',429);
    if(!await reserve(db,'ai:global:'+day,500,until))return fail('今天的 AI 服务已达演示额度，明天再试。',429);
    return null;
  }catch{return fail('AI 额度服务暂时不可用。',503);}
}
