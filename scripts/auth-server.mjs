// Local-only account storage. Do not deploy the file-backed store to a public server.
import {randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {readFile, writeFile, rename, mkdir, chmod} from 'node:fs/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import '../learning-data.js';
import '../learning-core.js';

const core = globalThis.FEIFEI_LEARNING_CORE;
const scrypt = promisify(scryptCallback);
const SESSION_COOKIE = 'feifei_session';
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const STORE = fileURLToPath(new URL('../.feifei-local/accounts-v1.json', import.meta.url));
const SCRYPT_OPTIONS = {N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024};
const DUMMY_SALT = randomBytes(16);
const DUMMY_HASH = randomBytes(32);
const tokenHash = token => createHash('sha256').update(token).digest('hex');
const emptyStore = () => ({version: 1, users: [], sessions: []});

function json(body, status = 200, cookie = null) {
  const headers = {'cache-control':'no-store', 'content-type':'application/json; charset=utf-8'};
  if (cookie) headers['set-cookie'] = cookie;
  return new Response(JSON.stringify(body), {status, headers});
}
const failure = (message, status = 400) => json({ok:false,message},status);
function username(value) {
  if (typeof value !== 'string') return null;
  const display = value.trim().normalize('NFKC');
  if (!/^[\p{L}\p{N}_-]{2,24}$/u.test(display)) return null;
  return {display, key:display.toLowerCase()};
}
function passwordValid(password) { return typeof password === 'string' && password.length >= 8 && password.length <= 128; }
async function derive(password, salt) { return scrypt(password, salt, 32, SCRYPT_OPTIONS); }
function cookieValue(request) {
  const pair = (request.headers.get('cookie') || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${SESSION_COOKIE}=`));
  const token = pair?.slice(SESSION_COOKIE.length + 1);
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : '';
}
function sessionCookie(token, request, age = SESSION_TTL / 1000) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
}
function profile(user) { return {user:{id:user.id,username:user.username},progress:core.normalizeState(user.progress),appearance:core.canChoosePet(user.progress,user.appearance)?user.appearance:'small'}; }

export function createAuthHandler({storePath = STORE, now = () => Date.now()} = {}) {
  let queue = Promise.resolve();
  const failures = new Map();
  let activeHashes = 0;
  const lock = action => {
    const result = queue.then(action, action);
    queue = result.catch(() => {});
    return result;
  };
  async function readStore() {
    try {
      const data = JSON.parse(await readFile(storePath,'utf8'));
      if (data?.version !== 1 || !Array.isArray(data.users) || !Array.isArray(data.sessions)) throw new Error('invalid account store');
      return data;
    } catch (error) { if (error.code === 'ENOENT') return emptyStore(); throw error; }
  }
  async function writeStore(store) {
    await mkdir(dirname(storePath), {recursive:true,mode:0o700});
    store.sessions = store.sessions.filter(item => item.expiresAt > now());
    const tmp = `${storePath}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(store), {encoding:'utf8',mode:0o600,flag:'wx'});
    await rename(tmp,storePath); await chmod(storePath,0o600);
  }
  function currentUser(request, store) {
    const token=cookieValue(request);
    if (!token) return null;
    const hash=tokenHash(token);
    const session=store.sessions.find(item=>item.hash===hash && item.expiresAt>now());
    return session ? store.users.find(user=>user.id===session.userId) || null : null;
  }
  function makeSession(request,store,user) {
    const old=cookieValue(request);
    if (old) store.sessions=store.sessions.filter(item=>item.hash!==tokenHash(old));
    const token=randomBytes(32).toString('base64url');
    store.sessions.push({hash:tokenHash(token),userId:user.id,expiresAt:now()+SESSION_TTL});
    return sessionCookie(token,request);
  }
  function failedLimit(key) {
    const time=now();
    for (const [id,record] of failures) if (record.until<=time) failures.delete(id);
    return (failures.get(key)?.count || 0)>=6;
  }
  function noteFailure(key) {
    const record=failures.get(key) || {count:0,until:now()+5*60_000};
    record.count++; failures.set(key,record);
  }

  return async function handleAuth(request) {
    const url=new URL(request.url);
    const action=url.pathname.slice('/api/auth/'.length);
    if (!['127.0.0.1','localhost'].includes(url.hostname)) return failure('本地账户服务仅允许本机访问。',403);
    if (url.search || request.headers.get('sec-fetch-site')==='cross-site' || (request.headers.get('origin') && request.headers.get('origin')!==url.origin)) return failure('请求来源不正确。',403);
    if (!['session','register','login','logout','progress','appearance'].includes(action)) return failure('账户接口不存在。',404);
    if (request.method!==(action==='session'?'GET':'POST')) return failure('请求方式不正确。',405);
    let body={};
    if (request.method==='POST') {
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return failure('需要 JSON 请求。',415);
      try {
        const raw=await request.text();
        if (Buffer.byteLength(raw)>16_000) return failure('请求内容过长。',413);
        body=JSON.parse(raw);
        if (!body || typeof body!=='object' || Array.isArray(body)) return failure('请求格式不正确。');
      } catch {return failure('请求格式不正确。');}
    }
    try {
      if (action==='session') return await lock(async()=>{
        const user=currentUser(request,await readStore());
        return json({ok:true,...(user?profile(user):{user:null,progress:null})});
      });
      if (action==='logout') return await lock(async()=>{
        const store=await readStore(), token=cookieValue(request);
        if (token) {store.sessions=store.sessions.filter(item=>item.hash!==tokenHash(token)); await writeStore(store);}
        return json({ok:true,user:null,progress:null},200,sessionCookie('',request,0));
      });
      if (action==='appearance') return await lock(async()=>{
        const store=await readStore(),user=currentUser(request,store);
        if (!user) return failure('请先登录。',401);
        if (body.accountId!==user.id) return failure('当前会话已切换。',409);
        if (!core.canChoosePet(user.progress,body.pet)) return failure('该小猪尚未解锁。',403);
        user.appearance=body.pet;await writeStore(store);
        return json({ok:true,appearance:body.pet});
      });
      if (action==='progress') return await lock(async()=>{
        const store=await readStore(), user=currentUser(request,store);
        if (!user) return failure('请先登录。',401);
        if (body.accountId !== user.id) return failure('当前会话已切换，请重新同步账号。',409);
        if (!Array.isArray(body.progress?.completed)) return failure('学习进度格式不正确。');
        user.progress=core.mergeStates(user.progress,body.progress);
        await writeStore(store); return json({ok:true,...profile(user)});
      });
      const name=username(body.username), password=body.password;
      if (!name || !passwordValid(password)) return failure('请输入 2–24 位用户名及 8–128 位密码。');
      const limitKey=`${action}:${name.key}`;
      if (failedLimit(limitKey) || activeHashes>=2) return failure('操作过于频繁，请稍后再试。',429);
      activeHashes++;
      try {
        return await lock(async()=>{
          const store=await readStore();
          const existing=store.users.find(user=>user.usernameKey===name.key);
          if (action==='register') {
            if (existing) {noteFailure(limitKey);return failure('该用户名已被使用。',409);}
            const salt=randomBytes(16), hash=await derive(password,salt);
            const user={id:randomUUID(),username:name.display,usernameKey:name.key,salt:salt.toString('hex'),passwordHash:hash.toString('hex'),algorithm:'scrypt-v1',progress:core.normalizeState(body.initialProgress),createdAt:now()};
            store.users.push(user);const cookie=makeSession(request,store,user);await writeStore(store); failures.delete(limitKey);
            return json({ok:true,...profile(user)},201,cookie);
          }
          const salt=existing?Buffer.from(existing.salt,'hex'):DUMMY_SALT;
          const expected=existing?Buffer.from(existing.passwordHash,'hex'):DUMMY_HASH;
          const actual=await derive(password,salt);
          if (expected.length!==actual.length || !timingSafeEqual(expected,actual) || !existing || existing.algorithm!=='scrypt-v1') {noteFailure(limitKey);return failure('用户名或密码不正确。',401);}
          const cookie=makeSession(request,store,existing);await writeStore(store);failures.delete(limitKey);
          return json({ok:true,...profile(existing)},200,cookie);
        });
      } finally {activeHashes--;}
    } catch { return failure('本地账户服务暂时不可用。原有学习进度不会删除。',503); }
  };
}

export const handleAuth = createAuthHandler();
