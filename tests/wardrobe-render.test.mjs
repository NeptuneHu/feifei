import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const render=source.slice(source.indexOf('function renderPetAppearance('),source.indexOf('window.FEIFEI_PET_RENDER ='));
const ctx=vm.createContext({URL,document:{
  baseURI:'https://test.example/app.html',
  createElementNS(_ns,tag){return {tag,attributes:{},children:[],setAttribute(k,v){this.attributes[k]=v},append(child){this.children.push(child)}}}
}});
vm.runInContext(render+';globalThis.drawPet=renderPetAppearance',ctx);
test('三种体型各有三态，素材真实存在且轮廓保留',()=>{
  for(const id of ['small','round','large'])for(const mood of ['good','bad','uncertain']){
    const svg=ctx.drawPet(id,mood);
    assert.equal(svg.attributes.viewBox,'0 0 2560 2040');
    const path=new URL(svg.children[0].attributes.href).pathname;
    assert.ok(existsSync(new URL('..'+path,import.meta.url)),path);
    assert.equal(path.includes(id==='small'?'/'+mood+'.png':'/growth-'+id+'.png'),true);
    if(id!=='small')assert.ok(svg.children.some(x=>x.tag==='path'));
  }
  assert.equal(ctx.drawPet('invalid','invalid').children[0].attributes.href.endsWith('uncertain.png'),true);
});
