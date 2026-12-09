import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,chmodSync,statSync} from 'node:fs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {handleForum} from '../backend/forum.mjs';
import {handleAuth} from './auth-server.mjs';
const core=globalThis.FEIFEI_LEARNING_CORE;
const root=fileURLToPath(new URL('../',import.meta.url));
const defaultPath=root+'.feifei-local/forum.sqlite3';
export function createLocalForum({storePath=defaultPath,authHandler=handleAuth,moderatorIds}={}){
  let conn,db,archiveStamp;
  function open(){
    if(db)return db;
    if(storePath!==':memory:')mkdirSync(dirname(storePath),{recursive:true,mode:0o700});
    conn=new DatabaseSync(storePath);
    if(storePath!==':memory:')chmodSync(storePath,0o600);
    conn.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000;');
    const version=conn.prepare('PRAGMA user_version').get().user_version;
    const migrations=['0001_initial.sql','0002_request_limits.sql','0003_wardrobe.sql','0004_forum.sql','0005_brief_discussions.sql','0006_forum_moderation.sql','0007_wardrobe_themes.sql'];
    for(let i=version;i<migrations.length;i++){
      conn.exec('BEGIN');
      try{conn.exec(readFileSync(new URL('../backend/migrations/'+migrations[i],import.meta.url),'utf8'));conn.exec('PRAGMA user_version='+String(i+1));conn.exec('COMMIT');}
      catch(e){conn.exec('ROLLBACK');conn.close();conn=null;throw e;}
    }
    db={prepare(sql){return {bind(...args){return {async first(){return conn.prepare(sql).get(...args)||null},async all(){return {results:conn.prepare(sql).all(...args)}},async run(){return {success:true,meta:conn.prepare(sql).run(...args)}}}}}}};
    return db;
  }
  function syncBriefs(){
    const archive=root+'public/data/archive.json';
    let stamp,rows;
    try{stamp=statSync(archive).mtimeMs;if(stamp===archiveStamp)return;rows=JSON.parse(readFileSync(archive,'utf8'));}
    catch{return;} // Keep the last valid issue cache; general forum remains usable.
    if(!Array.isArray(rows))return;
    const statement=conn.prepare(`INSERT INTO daily_issues(issue_date,source_kind,generated_at,payload_json) VALUES(?,?,?,?)
      ON CONFLICT(issue_date) DO UPDATE SET source_kind=excluded.source_kind,generated_at=excluded.generated_at,payload_json=excluded.payload_json
      WHERE excluded.generated_at>daily_issues.generated_at`);
    conn.exec('BEGIN');
    try{
      for(const row of rows){
        const time=Date.parse(row.generatedAt);
        if(typeof row.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(row.date)&&row.status==='published'&&row.editions?.daily?.status==='published'&&Number.isFinite(time))
          statement.run(row.date,typeof row.source==='string'?row.source:'local_archive',time,JSON.stringify(row));
      }
      conn.exec('COMMIT');archiveStamp=stamp;
    }catch(e){conn.exec('ROLLBACK');throw e;}
  }
  async function resolveActor(request,_db,now){
    const session=new Request(new URL('/api/auth/session',request.url),{headers:{cookie:request.headers.get('cookie')||''}});
    const res=await authHandler(session);if(!res.ok)return null;
    const profile=await res.json(),user=profile.user;if(!user)return null;
    // The local identity service authorizes the action; never copy passwords or session tokens.
    const progress=core.normalizeState(profile.progress);
    const pet=core.canChoosePet(progress,profile.appearance)?profile.appearance:'small';
    conn.exec('BEGIN');
    try{
      conn.prepare('INSERT INTO accounts(id,username,username_key,identity_subject,created_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username').run(user.id,user.username,'local:'+user.id,'local:'+user.id,now);
      const entry=conn.prepare('INSERT INTO lesson_progress(account_id,lesson_id,completed_at) VALUES(?,?,?) ON CONFLICT DO NOTHING');
      for(const lesson of progress.completed)entry.run(user.id,lesson,now);
      conn.prepare('INSERT INTO learning_state(account_id,selected_pet,updated_at) VALUES(?,?,?) ON CONFLICT(account_id) DO UPDATE SET selected_pet=excluded.selected_pet,updated_at=excluded.updated_at').run(user.id,pet,now);
      conn.exec('COMMIT');
    }catch(e){conn.exec('ROLLBACK');throw e;}
    return user;
  }
  return {async handle(request){try{const database=open();syncBriefs();return await handleForum(request,{
    FEIFEI_DB:database,FEIFEI_FORUM_MODERATOR_IDS:moderatorIds??process.env.FEIFEI_FORUM_MODERATOR_IDS
  },{resolveActor});}catch{return Response.json({ok:false,message:'本地养猪场数据库暂不可用。'},{status:503});}},close(){conn?.close();conn=null;db=null;archiveStamp=undefined;}};
}
export const handleLocalForum=createLocalForum().handle;
