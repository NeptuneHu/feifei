import {mkdir,cp,rm,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),out=join(root,'deploy/assets');
const files=['index.html','app.html','app.js','auth.js','chat.js','learning.js','learning-core.js','learning-data.js','market-data.js','motion.js','styles.css','v2.css','landing.css','landing.js','motion.css','learning.css','auth.css','forum.js','forum.css','graph-core.js','graph.js','graph.css','data/brief.js','data/archive.js','data/archive.json','data/daily-status.json','data/sectors.js','data/sectors.json','data/trade-dates.json','assets/pig/good.png','assets/pig/bad.png','assets/pig/uncertain.png','assets/pig/growth-small.png','assets/pig/growth-round.png','assets/pig/growth-large.png'];
files.push('assets/pig/costume-flower.png','assets/pig/costume-orange.png','assets/pig/costume-lion.png');
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
for(const file of files){const target=join(out,file);await mkdir(join(target,'..'),{recursive:true});await cp(join(root,'public',file),target);}
// Keep local preview links relative; published introduction opens the separate web Worker.
const destination=process.argv.find(arg=>arg.startsWith('--web-url='))?.slice('--web-url='.length) || (await readFile(join(root,'deploy/web-url.txt'),'utf8').catch(()=>'' )).trim();
if(destination){
  const target=new URL(destination);
  if(target.protocol!=='https:'||!/^feifei-finance-web\.[a-z0-9-]+\.workers\.dev$/.test(target.hostname)||target.pathname!=='/'||target.search||target.hash||target.username||target.password)throw new Error('Invalid separate web URL');
  const landing=join(out,'index.html');
  const page=await readFile(landing,'utf8');
  await writeFile(landing,page.replace(/href="app\.html(\?[^"\s]+)?"/g,(_,query='')=>`href="${target.origin}/${query}"`));
}
console.log('Cloud asset whitelist prepared:',files.length);
