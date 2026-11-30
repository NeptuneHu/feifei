// Run from the project once Cloudflare Wrangler authentication is active.
// This publishes only the prepared deployment assets, never the local accounts store.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,readdirSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {homedir,tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url));
const project='feifei-finance',config=join(root,'wrangler.toml');
const apiKey=process.env.DEEPSEEK_API_KEY?.trim();
if(!apiKey){console.error('缺少 .env 中的 DeepSeek API 密钥。');process.exit(1);}
const cache=join(homedir(),'.npm/_npx');
const cached=existsSync(cache)?readdirSync(cache).map(n=>join(cache,n,'node_modules/wrangler/bin/wrangler.js')).find(existsSync):null;
const command=cached?process.execPath:'npx',base=cached?[cached]:['wrangler'];
const childEnv={...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_LOG_PATH:join(tmpdir(),'feifei-deploy.log')};
delete childEnv.DEEPSEEK_API_KEY;
delete childEnv.FEIFEI_AUTH_PEPPER;
function cf(args,{capture=false,input}={}){
  const r=spawnSync(command,[...base,...args],{cwd:root,env:childEnv,encoding:'utf8',...(input===undefined?{}:{input:input+'\n'}),stdio:[input===undefined?'inherit':'pipe',capture?'pipe':'inherit','inherit']});
  if(r.error||r.status!==0)throw Error('Cloudflare command failed: '+args.slice(0,2).join(' '));
  return capture?r.stdout:'';
}
function outputJSON(raw){
  const text=raw.trim();try{return JSON.parse(text);}catch{const start=text.indexOf('['),end=text.lastIndexOf(']');if(start<0||end<start)throw Error('Cloudflare 返回格式异常');return JSON.parse(text.slice(start,end+1));}
}
function run(cmd,args,{capture=false}={}){
  const r=spawnSync(cmd,args,{cwd:root,encoding:'utf8',stdio:['inherit',capture?'pipe':'inherit','inherit']});if(r.error||r.status!==0)throw Error('本地准备失败');return r.stdout;
}
try{
  cf(['whoami']);
  run(process.execPath,['scripts/prepare-cloud.mjs']);
  let databases=outputJSON(cf(['d1','list','--json'],{capture:true}));
  let db=databases.find(x=>x.name===project);
  if(!db){cf(['d1','create',project]);databases=outputJSON(cf(['d1','list','--json'],{capture:true}));db=databases.find(x=>x.name===project);}
  const id=db?.uuid||db?.id;
  if(!/^[a-f0-9-]{36}$/i.test(id||''))throw Error('无法确认 D1 数据库 ID');
  writeFileSync(config,readFileSync(join(root,'wrangler.example.toml'),'utf8').replace('REPLACE_WITH_D1_DATABASE_ID',id));
  const options=['--config',config];
  cf(['d1','migrations','apply',project,'--remote',...options]);
  const seed=run('python3',['backend/export_archive.py'],{capture:true});
  mkdirSync(join(root,'deploy'),{recursive:true});
  const seedPath=join(root,'deploy/seed-public-archive.sql');writeFileSync(seedPath,seed);
  cf(['d1','execute',project,'--remote','--file',seedPath,...options]);
  const result=cf(['deploy',...options],{capture:true});console.log(result);
  const secrets=outputJSON(cf(['secret','list','--format','json',...options],{capture:true}));
  // Never rotate an existing password pepper: that would break existing accounts.
  if(!secrets.some(item=>item.name==='FEIFEI_AUTH_PEPPER'))cf(['secret','put','FEIFEI_AUTH_PEPPER',...options],{input:randomBytes(32).toString('hex')});
  if(!secrets.some(item=>item.name==='DEEPSEEK_API_KEY'))cf(['secret','put','DEEPSEEK_API_KEY',...options],{input:apiKey});
  const url=result.match(/https:\/\/feifei-finance\.[a-z0-9.-]+\.workers\.dev\b/i)?.[0];
  if(url){writeFileSync(join(root,'deploy/public-url.txt'),url+'\n');console.log('部署地址（仍需实际访问验收）：'+url);}
  else console.log('已提交发布，需在 Cloudflare 控制台确认公开地址。');
}catch(e){
  console.error('部署尚未完成：'+e.message);
  console.error('已发布的历史期次不会被种子脚本覆盖。解决当前错误后可以重新执行。');
  process.exitCode=1;
}
