import {dailyWindow, collectNews, mergeNews, windowNews, selectCandidates, generateSelection, buildIssue, shanghai} from './daily-core.mjs';
import {json} from './cloud-auth.mjs';
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const TEN=600000;
const parseTime=row=>Date.parse(row.publishedAt.replace(' ','T')+'+08:00');
async function saveNews(db,rows,now){
  if(!rows.length)return;
  // D1 batches are capped to small groups; each row is the actual provider item.
  for(let start=0;start<rows.length;start+=40){
    await db.batch(rows.slice(start,start+40).map(row=>q(db,`INSERT INTO news_items(provider,source_id,title,excerpt,source_url,published_at,fetched_at) VALUES ('eastmoney',?,?,?,?,?,?)
      ON CONFLICT(provider,source_id) DO UPDATE SET title=excluded.title,excerpt=excluded.excerpt,published_at=excluded.published_at,fetched_at=excluded.fetched_at`,row.id,row.title,row.summary,row.url,parseTime(row),now)));
  }
}
async function currentRows(db,window,now){
  const {results}=await q(db,`SELECT source_id,title,excerpt,source_url,published_at FROM news_items WHERE published_at>? AND published_at<=? ORDER BY published_at DESC LIMIT 4000`,window.start,window.end).all();
  return mergeNews((results||[]).map(row=>({id:row.source_id,title:row.title,summary:row.excerpt,publishedAt:shanghai(row.published_at).replace('T',' ')})),now);
}
async function setPhase(db,day,phase,now,next=null,attempts=null){
  await q(db,`UPDATE daily_runs SET phase=?,next_retry_at=?,lease_until=NULL,updated_at=?,attempts=COALESCE(?,attempts) WHERE issue_date=?`,phase,next,now,attempts,day).run();
}
export async function runCloudDaily(env,{now=Date.now(),fetcher=fetch}={}){
  const db=env.FEIFEI_DB;if(!db)return {phase:'missing_db'};
  const window=dailyWindow(now),day=window.date;
  const key=env.DEEPSEEK_API_KEY?.trim();
  try{
    const fresh=await collectNews({now,window,pages:1,fetcher});await saveNews(db,fresh.rows,now);
    // Periodic small cleanup; no account data or news bodies in logs.
    await db.batch([q(db,'DELETE FROM news_items WHERE published_at<?',now-4*86400000),q(db,'DELETE FROM sessions WHERE expires_at<=?',now),q(db,'DELETE FROM request_limits WHERE expires_at<=?',now)]);
    const existing=await q(db,'SELECT issue_date FROM daily_issues WHERE issue_date=?',day).first();
    if(existing)return {phase:'published',date:day};
    // One lease per date; simultaneous invocations cannot charge the model twice.
    const lease=await q(db,`INSERT INTO daily_runs(issue_date,phase,attempts,next_retry_at,lease_until,updated_at) VALUES (?,'collecting',0,NULL,?,?)
      ON CONFLICT(issue_date) DO UPDATE SET phase='collecting',lease_until=excluded.lease_until,updated_at=excluded.updated_at
      WHERE daily_runs.phase!='published' AND daily_runs.attempts<4 AND COALESCE(daily_runs.next_retry_at,0)<=? AND COALESCE(daily_runs.lease_until,0)<=?
      RETURNING attempts`,day,now+5*TEN,now,now,now).first();
    if(!lease)return {phase:'waiting',date:day};
    if(!key){await setPhase(db,day,'missing_key',now,now+TEN);return {phase:'missing_key',date:day};}
    let attempts=lease.attempts;
    try{
      const full=await collectNews({now,window,pages:12,fetcher});
      await saveNews(db,full.rows,now);
      const eligible=windowNews(await currentRows(db,window,now),window);
      if(!eligible.length){await setPhase(db,day,'news_unavailable',now,now+TEN);return {phase:'news_unavailable',date:day};}
      attempts++;
      await q(db,"UPDATE daily_runs SET phase='generating',attempts=?,updated_at=? WHERE issue_date=?",attempts,now,day).run();
      const items=await generateSelection(key,selectCandidates(eligible),fetcher);
      const generated=Math.max(now,Date.now()),issue=buildIssue(window,items,{now:generated,candidateCount:eligible.length,complete:full.complete});
      await db.batch([q(db,'INSERT INTO daily_issues(issue_date,source_kind,window_start,window_end,generated_at,payload_json) VALUES (?,?,?,?,?,?) ON CONFLICT(issue_date) DO NOTHING',day,issue.source,window.start,window.end,generated,JSON.stringify(issue)),
        q(db,"UPDATE daily_runs SET phase='published',next_retry_at=NULL,lease_until=NULL,updated_at=? WHERE issue_date=?",generated,day)]);
      return {phase:'published',date:day,count:items.length};
    }catch{const phase=attempts>=4?'retry_exhausted':'retry_wait';await setPhase(db,day,phase,now,attempts>=4?null:now+TEN*Math.max(1,attempts),attempts);return {phase,date:day};}
  }catch{return {phase:'unavailable',date:day};}
}
export async function archiveResponse(env){
  if(!env.FEIFEI_DB)return json({ok:false},503);
  try{
    const {results}=await q(env.FEIFEI_DB,'SELECT payload_json FROM daily_issues ORDER BY issue_date DESC').all();
    return json((results||[]).map(row=>JSON.parse(row.payload_json)));
  }catch{return json({ok:false},503);}
}
export async function dailyStatusResponse(env,now=Date.now()){
  if(!env.FEIFEI_DB)return json({ok:false},503);
  try{
    const day=dailyWindow(now).date;
    const issue=await q(env.FEIFEI_DB,'SELECT payload_json,generated_at FROM daily_issues WHERE issue_date=?',day).first();
    if(issue){const edition=JSON.parse(issue.payload_json).editions.daily;return json({date:day,phase:'published',checkedAt:shanghai(issue.generated_at)+'+08:00',count:edition.itemCount||edition.digest?.length||edition.stories?.length||0,nextRetryAt:null});}
    const row=await q(env.FEIFEI_DB,'SELECT phase,attempts,next_retry_at,updated_at FROM daily_runs WHERE issue_date=?',day).first();
    return json({date:day,phase:row?.phase||'collecting',attempts:row?.attempts||0,checkedAt:shanghai(row?.updated_at||now)+'+08:00',nextRetryAt:row?.next_retry_at||null,count:0});
  }catch{return json({ok:false},503);}
}
