import {json,readJson,sameOrigin,currentAccount} from './cloud-auth.mjs';
const core=globalThis.FEIFEI_LEARNING_CORE;
const CATEGORIES=new Set(['market','knowledge','question','growth']);
const REASONS=new Set(['misleading','spam','abuse','other']);
const ACTIONS=new Set(['feed','detail','create','edit','delete','comment','delete-comment','reaction','report','reports','review']);
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const fail=(message,status=400)=>json({ok:false,message},status);
const trim=(value,min,max)=>typeof value==='string'&&value.trim().length>=min&&value.trim().length<=max?value.trim():null;
const id=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v)?v:null;
const issueDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v:null;
const issueExists=(db,date)=>q(db,'SELECT issue_date FROM daily_issues WHERE issue_date=?',date).first();
const page=v=>Number.isInteger(v)&&v>=0&&v<=100?v:0;
const profileSQL=`a.username,COALESCE(ls.selected_pet,'small') AS appearance,
  (SELECT COUNT(*) FROM lesson_progress lp WHERE lp.account_id=a.id) AS coins`;
function profile(row) {
  const pet=core.petStyles.find(p=>p.id===row.appearance&&row.coins>=p.min)||core.petStyles[0];
  return {username:row.username,appearance:pet.id,coins:Number(row.coins)||0,stage:core.stages.filter(stage=>row.coins>=stage.min).at(-1)?.name||'小小猪'};
}
function post(row,viewer){
  return {id:row.id,briefDate:row.brief_date||null,category:row.category,title:row.title,body:row.body,createdAt:row.created_at,updatedAt:row.updated_at,
    author:profile(row),mine:!!viewer&&row.author_id===viewer,likes:Number(row.likes),comments:Number(row.comments),liked:!!row.liked,favorite:!!row.favorite};
}
function comment(row,viewer){return {id:row.id,body:row.body,createdAt:row.created_at,author:profile(row),mine:!!viewer&&row.author_id===viewer};}
const selectPosts=`SELECT p.*,${profileSQL},
  (SELECT COUNT(*) FROM forum_comments c WHERE c.post_id=p.id AND c.deleted_at IS NULL) AS comments,
  (SELECT COUNT(*) FROM forum_reactions r WHERE r.post_id=p.id AND r.kind='like') AS likes,
  EXISTS(SELECT 1 FROM forum_reactions r WHERE r.post_id=p.id AND r.account_id=? AND r.kind='like') AS liked,
  EXISTS(SELECT 1 FROM forum_reactions r WHERE r.post_id=p.id AND r.account_id=? AND r.kind='favorite') AS favorite
  FROM forum_posts p JOIN accounts a ON a.id=p.author_id LEFT JOIN learning_state ls ON ls.account_id=a.id`;
const live=(db,postId)=>q(db,'SELECT id FROM forum_posts WHERE id=? AND deleted_at IS NULL',postId).first();
async function reserve(db,actor,action,now){
  const slice=Math.floor(now/3600000),key='forum:'+action+':'+slice+':'+actor,limit=action==='create'?10:action==='report'?15:100;
  return !!(await q(db,`INSERT INTO request_limits(bucket,count,expires_at) VALUES (?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<? RETURNING count`,key,(slice+1)*3600000,limit).first());
}
export async function handleForum(request,env,{resolveActor=currentAccount,now=Date.now()}={}){
  const db=env.FEIFEI_DB;
  if(!db)return fail('养猪场暂未配置。',503);
  if(!sameOrigin(request))return fail('请求来源不正确。',403);
  const action=new URL(request.url).pathname.slice('/api/forum/'.length);
  if(!ACTIONS.has(action))return fail('接口不存在。',404);
  if(request.method!=='POST')return fail('需要 POST 请求。',405);
  let body;try{body=await readJson(request,12000);}catch{return fail('请求格式不正确或内容过长。',400);}
  try{
    const user=await resolveActor(request,db,now),viewer=user?.id||'';
    const canModerate=!!viewer&&(env.FEIFEI_FORUM_MODERATOR_IDS||'').split(',').some(value=>value.trim()===viewer);
    if(action==='reports'||action==='review'){
      if(!viewer)return fail('请先登录。',401);
      if(!canModerate)return fail('需要论坛管理权限。',403);
      if(action==='reports'){
        const state=body.state==='reviewed'?'reviewed':'pending';
        const rows=(await q(db,`SELECT p.id,p.title,p.body,p.deleted_at,a.username,COUNT(*) AS count,
            GROUP_CONCAT(DISTINCT r.reason) AS reasons,MAX(r.created_at) AS reported_at,
            r.resolution,r.reviewed_at
          FROM forum_reports r JOIN forum_posts p ON p.id=r.post_id JOIN accounts a ON a.id=p.author_id
          WHERE r.status=? GROUP BY p.id,r.resolution,r.reviewed_at
          ORDER BY COALESCE(r.reviewed_at,reported_at) DESC,p.id LIMIT 20`,state).all()).results||[];
        return json({ok:true,reports:rows.map(row=>({id:row.id,title:row.title,body:row.body,author:row.username,
          removed:row.deleted_at!==null,count:row.count,reasons:row.reasons.split(','),reportedAt:row.reported_at,
          resolution:row.resolution,reviewedAt:row.reviewed_at}))});
      }
      if(!id(body.postId)||!['kept','hidden'].includes(body.resolution))return fail('请选择有效的处理结果。');
      if(!await reserve(db,viewer,action,now))return fail('操作过于频繁，请稍后再试。',429);
      const result=await q(db,`UPDATE forum_reports SET status='reviewed',resolution=?,reviewed_at=?,reviewed_by=?
        WHERE post_id=? AND status='pending'`,body.resolution,now,viewer,body.postId).run();
      return result.meta.changes?json({ok:true}):fail('这条举报已经处理，请刷新。',409);
    }
    if(action==='feed'){
      const scope=['all','mine','favorite'].includes(body.scope)?body.scope:'all';
      if(scope!=='all'&&!viewer)return fail('请先登录。',401);
      const filters=['p.deleted_at IS NULL'],args=[viewer,viewer];
      if(scope==='mine'){filters.push('p.author_id=?');args.push(viewer);}
      if(scope==='favorite'){filters.push("EXISTS(SELECT 1 FROM forum_reactions f WHERE f.post_id=p.id AND f.account_id=? AND f.kind='favorite')");args.push(viewer);}
      if(CATEGORIES.has(body.category)){filters.push('p.category=?');args.push(body.category);}
      if(body.briefDate!=null){
        if(!issueDate(body.briefDate)||!await issueExists(db,body.briefDate))return fail('该期简报尚未发布。',404);
        filters.push('p.brief_date=?');args.push(body.briefDate);
      }
      const offset=page(body.page)*20;
      const rows=(await q(db,selectPosts+' WHERE '+filters.join(' AND ')+' ORDER BY p.created_at DESC,p.id DESC LIMIT 21 OFFSET ?',...args,offset).all()).results||[];
      return json({ok:true,posts:rows.slice(0,20).map(r=>post(r,viewer)),hasMore:rows.length>20,canModerate});
    }
    if(action==='detail'){
      if(!id(body.postId))return fail('帖子不存在。',404);
      const row=await q(db,selectPosts+' WHERE p.id=? AND p.deleted_at IS NULL',viewer,viewer,body.postId).first();
      if(!row)return fail('帖子不存在或已删除。',404);
      const rows=(await q(db,`SELECT c.*,${profileSQL} FROM forum_comments c JOIN accounts a ON a.id=c.author_id LEFT JOIN learning_state ls ON ls.account_id=a.id WHERE c.post_id=? AND c.deleted_at IS NULL ORDER BY c.created_at,c.id LIMIT 31 OFFSET ?`,body.postId,page(body.page)*30).all()).results||[];
      return json({ok:true,post:post(row,viewer),comments:rows.slice(0,30).map(r=>comment(r,viewer)),hasMore:rows.length>30});
    }
    if(!viewer)return fail('请先登录。',401);
    if(body.accountId!==viewer)return fail('账户已切换，请刷新页面。',409);
    if(!await reserve(db,viewer,action,now))return fail('操作过于频繁，请稍后再试。',429);
    if(action==='create'||action==='edit'){
      const title=trim(body.title,4,80),content=trim(body.body,10,1800);
      if(!title||!content||!CATEGORIES.has(body.category))return fail('标题 4–80 字，正文 10–1800 字，并选择分类。');
      if(action==='create'){
        const briefDate=body.briefDate??null;
        if(briefDate!==null&&(!issueDate(briefDate)||!await issueExists(db,briefDate)))return fail('该期简报尚未发布，无法添加讨论。',404);
        const postId=crypto.randomUUID();
        await q(db,'INSERT INTO forum_posts(id,author_id,category,title,body,created_at,updated_at,brief_date) VALUES(?,?,?,?,?,?,?,?)',postId,viewer,body.category,title,content,now,now,briefDate).run();
        return json({ok:true,id:postId},201);
      }
      if(!id(body.postId))return fail('帖子不存在。',404);
      const result=await q(db,'UPDATE forum_posts SET title=?,body=?,category=?,updated_at=? WHERE id=? AND author_id=? AND deleted_at IS NULL RETURNING id',title,content,body.category,now,body.postId,viewer).first();
      return result?json({ok:true,id:result.id}):fail('只能编辑自己的有效帖子。',403);
    }
    if(action==='delete-comment'){
      if(!id(body.commentId))return fail('评论不存在。',404);
      const result=await q(db,'UPDATE forum_comments SET deleted_at=? WHERE id=? AND author_id=? AND deleted_at IS NULL RETURNING id',now,body.commentId,viewer).first();
      return result?json({ok:true}):fail('只能删除自己的有效评论。',403);
    }
    if(!id(body.postId)||!await live(db,body.postId))return fail('帖子不存在或已删除。',404);
    if(action==='delete'){
      const result=await q(db,'UPDATE forum_posts SET deleted_at=?,updated_at=? WHERE id=? AND author_id=? AND deleted_at IS NULL RETURNING id',now,now,body.postId,viewer).first();
      return result?json({ok:true}):fail('只能删除自己的帖子。',403);
    }
    if(action==='comment'){
      const content=trim(body.body,2,500);
      if(!content)return fail('评论须为 2–500 字。');
      const commentId=crypto.randomUUID();
      await q(db,'INSERT INTO forum_comments(id,post_id,author_id,body,created_at) VALUES (?,?,?,?,?)',commentId,body.postId,viewer,content,now).run();
      return json({ok:true,id:commentId},201);
    }
    if(action==='reaction'){
      if(!['like','favorite'].includes(body.kind)||typeof body.active!=='boolean')return fail('互动类型无效。');
      if(body.active)await q(db,'INSERT INTO forum_reactions(post_id,account_id,kind,created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING',body.postId,viewer,body.kind,now).run();
      else await q(db,'DELETE FROM forum_reactions WHERE post_id=? AND account_id=? AND kind=?',body.postId,viewer,body.kind).run();
      return json({ok:true});
    }
    if(action==='report'){
      if(!REASONS.has(body.reason))return fail('请选择举报原因。');
      const result=await q(db,`INSERT INTO forum_reports(post_id,reporter_id,reason,created_at)
        SELECT id,?,?,? FROM forum_posts WHERE id=? AND deleted_at IS NULL ON CONFLICT DO NOTHING`,
        viewer,body.reason,now,body.postId).run();
      if(!result.meta.changes&&!await live(db,body.postId))return fail('帖子不存在或已删除。',404);
      return json({ok:true,message:'已记录举报，等待人工复核。'});
    }
    return fail('接口不存在。',404);
  }catch{return fail('养猪场暂不可用，请稍后重试。',503);}
}
