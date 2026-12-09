import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAuthHandler} from '../scripts/auth-server.mjs';
import {handleDevRequest} from '../scripts/dev-server.mjs';

const origin='http://127.0.0.1:8765';
function request(handler,action,body={},cookie='',extra={}) {
  const method=extra.method || (action==='session'?'GET':'POST');
  return handler(new Request(`${origin}/api/auth/${action}`,{method,headers:{'content-type':'application/json',...(cookie?{cookie}:{}),...(extra.headers||{})},...(method==='GET'?{}:{body:JSON.stringify(body)})}));
}
const cookieOf = response => response.headers.get('set-cookie')?.split(';')[0] || '';

test('本地注册登录持久化：加盐哈希、会话过期、账号进度隔离和注销', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'feifei-auth-test-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'accounts.json');let clock=1_800_000_000_000;
  const handler=createAuthHandler({storePath:path,now:()=>clock});
  const secret='fake-test-password-123';
  let response=await request(handler,'session');assert.deepEqual(await response.json(),{ok:true,user:null,progress:null});
  response=await request(handler,'register',{username:'甲同学',password:secret,initialProgress:{completed:['stock','stock','fake'],lastLesson:'stock'}});
  assert.equal(response.status,201);const aCookie=cookieOf(response);const a=await response.json();
  assert.ok(aCookie.startsWith('feifei_session='));assert.match(response.headers.get('set-cookie'),/HttpOnly/);assert.match(response.headers.get('set-cookie'),/SameSite=Strict/);
  assert.deepEqual(a.progress.completed,['stock']);assert.equal(a.user.username,'甲同学');
  assert.equal(a.password,undefined);assert.equal(a.user.passwordHash,undefined);
  response=await request(handler,'register',{username:'乙同学',password:secret,initialProgress:{completed:['pmi']}});
  assert.equal(response.status,201);const bCookie=cookieOf(response);const b=await response.json();assert.notEqual(a.user.id,b.user.id);
  const raw=await readFile(path,'utf8'),store=JSON.parse(raw);
  assert.ok(!raw.includes(secret));assert.ok(!raw.includes(aCookie.split('=')[1]));assert.ok(!raw.includes(bCookie.split('=')[1]));
  assert.notEqual(store.users[0].salt,store.users[1].salt);assert.notEqual(store.users[0].passwordHash,store.users[1].passwordHash);
  assert.equal((await stat(path)).mode & 0o777,0o600);
  response=await request(handler,'progress',{accountId:a.user.id,progress:{completed:['index','stock','fake'],lastLesson:'index'}},aCookie);
  assert.equal(response.status,200);assert.deepEqual((await response.json()).progress.completed,['stock','index']);
  response=await request(handler,'progress',{accountId:a.user.id,progress:{completed:['verify']}},bCookie);assert.equal(response.status,409);
  response=await request(handler,'session',{},bCookie);assert.deepEqual((await response.json()).progress.completed,['pmi']);
  response=await request(handler,'progress',{accountId:a.user.id,progress:{completed:['verify']}});assert.equal(response.status,401);
  response=await request(handler,'login',{username:'甲同学',password:'wrong-pass-123'});assert.equal(response.status,401);assert.match((await response.json()).message,/用户名或密码/);
  response=await request(handler,'register',{username:'甲同学',password:secret});assert.equal(response.status,409);
  response=await request(handler,'logout',{},aCookie);assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/Max-Age=0/);
  response=await request(handler,'session',{},aCookie);assert.equal((await response.json()).user,null);
  const reopened=createAuthHandler({storePath:path,now:()=>clock});
  response=await request(reopened,'login',{username:'甲同学',password:secret});assert.equal(response.status,200);const newCookie=cookieOf(response);assert.notEqual(aCookie,newCookie);
  assert.deepEqual((await response.json()).progress.completed,['stock','index']);
  clock+=8*24*60*60*1000;
  response=await request(reopened,'session',{},newCookie);assert.equal((await response.json()).user,null);
});

test('本地账户接口拒绝跨站、非法参数和无效方法；网页不提供账户文件',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'feifei-auth-invalid-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const handler=createAuthHandler({storePath:join(dir,'accounts.json')});
  const responses=await Promise.all([
    request(handler,'register',{username:'u',password:'short'}),
    request(handler,'login',{username:'test',password:'password123'},'',{headers:{origin:'https://example.invalid'}}),
    request(handler,'session',{},'',{method:'POST'}),
    request(handler,'unknown'),
    handleDevRequest(new Request(`${origin}/.feifei-local/accounts-v1.json`),'')
  ]);
  assert.deepEqual(responses.map(r=>r.status),[400,403,405,404,404]);
});

test('本地衣柜账号权限、解锁校验和重新读取账户持久化',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'feifei-wardrobe-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'accounts.json'),handler=createAuthHandler({storePath:path});
  const registration=await request(handler,'register',{username:'本地衣柜',password:'test-only-wardrobe'});
  assert.equal(registration.status,201);
  const {user,appearance}=await registration.json(),cookie=cookieOf(registration);
  assert.equal(appearance,'small');
  assert.equal((await request(handler,'appearance',{accountId:user.id,pet:'flower'},cookie)).status,200);
  assert.equal((await request(handler,'appearance',{accountId:user.id,pet:'orange'},cookie)).status,403);
  assert.equal((await request(handler,'appearance',{accountId:user.id,pet:'round'},cookie)).status,403);
  assert.equal((await request(handler,'progress',{accountId:user.id,progress:{completed:['stock','index','etf','change','volume'] }},cookie)).status,200);
  assert.equal((await request(handler,'appearance',{accountId:user.id,pet:'orange'},cookie)).status,200);
  const fresh=createAuthHandler({storePath:path});
  assert.equal((await(await request(fresh,'session',{},cookie)).json()).appearance,'orange');
  assert.equal((await request(fresh,'appearance',{accountId:'another',pet:'large'},cookie)).status,409);
});
