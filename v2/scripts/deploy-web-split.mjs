// Deploy the separate web entry point, then update the existing introduction.
// The original Worker remains the only backend: no second database, secrets or Cron.
import {spawnSync} from 'node:child_process';
import {existsSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {homedir,tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const main=join(root,'wrangler.toml');
const cache=join(homedir(),'.npm/_npx');
const cached=existsSync(cache)?readdirSync(cache).map(n=>join(cache,n,'node_modules/wrangler/bin/wrangler.js')).find(existsSync):null;
const cmd=cached?process.execPath:'npx',base=cached?[cached]:['wrangler'];
const env={...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_LOG_PATH:join(tmpdir(),'feifei-web-deploy.log')};
delete env.DEEPSEEK_API_KEY;delete env.FEIFEI_AUTH_PEPPER;
function run(command,args,capture=false){
  const result=spawnSync(command,args,{cwd:root,env,encoding:'utf8',stdio:['inherit',capture?'pipe':'inherit','inherit']});
  if(result.error||result.status!==0)throw new Error(`${command===process.execPath?'Node/Wrangler':command} ${args.slice(0,3).join(' ')} failed`);
  return result.stdout||'';
}
const cf=(args,capture=false)=>run(cmd,[...base,...args],capture);
try{
  if(!existsSync(main))throw new Error('缺少现有后端的 wrangler.toml；请先完成原网站部署。');
  const original=new URL(readFileSync(join(root,'deploy/public-url.txt'),'utf8').trim());
  if(!/^feifei-finance\.[a-z0-9-]+\.workers\.dev$/.test(original.hostname)||original.protocol!=='https:')throw new Error('无法确认原网站地址');
  const web=new URL(original);web.hostname=original.hostname.replace(/^feifei-finance\./,'feifei-finance-web.');
  const dry=process.argv.includes('--dry-run');
  const flags=dry?['--dry-run']:[];
  if(!dry)cf(['whoami']);
  const result=cf(['deploy','--config','wrangler.web.toml',...flags],true);console.log(result);
  if(!dry&&!result.includes(web.origin))throw new Error('新网页版发布地址与预期不符，暂不更改介绍页。');
  run(process.execPath,['scripts/prepare-cloud.mjs',`--web-url=${web.origin}`]);
  cf(['deploy','--config',main,...flags]);
  if(!dry){writeFileSync(join(root,'deploy/web-url.txt'),web.origin+'\n');console.log(`介绍页：${original.origin}\n网页版：${web.origin}`);}
}catch(error){console.error('分离部署尚未完成：'+error.message);process.exitCode=1;}
