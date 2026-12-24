// Fetch only the public markdown document. Never send models, usage or account data.
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
export const URL_PRICES='https://developers.openai.com/api/docs/pricing.md';
const tiers=['standard','fast','ultrafast','batch','flex'];
const bands=['short','long'];
const wide=bands.flatMap(s=>['input','output','cached input','30m write','12h write'].map(f=>s+' context '+f));
const small=['input','output','cached input'];
const validModel=m=>/^(?:gpt-[a-z0-9.-]+|chat-latest|o[1-9][a-z0-9.-]*)$/.test(m);
const validAmount=v=>v===null||Number.isFinite(v)&&v>=0&&v<=100000;
function check(rates){
  if(!rates||Object.keys(rates).length>400)throw Error('format');
  const counts={};
  for(const [model,table] of Object.entries(rates)){
    if(!validModel(model)||!table.standard?.short)throw Error('model');
    for(const [tier,prices] of Object.entries(table)){
      if(!tiers.includes(tier)||!prices.short)throw Error('tier');
      counts[tier]=(counts[tier]||0)+1;
      for(const [band,v] of Object.entries(prices)){
        if(!bands.includes(band)||!Array.isArray(v)||v.length!==5||!v.every(validAmount)||!(v[0]>0&&v[2]>0)||v[1]>v[0])throw Error('rate');
      }
    }
  }
  if(!(counts.standard>=12&&counts.fast>=5&&counts.batch>=5&&counts.flex>=3&&counts.ultrafast>=1))throw Error('incomplete');
}
function price(raw){
  if(['-','—'].includes(raw))return null;
  if(!/^\$\d+(?:\.\d+)?$/.test(raw))throw Error('amount');
  return Number(raw.slice(1));
}
export function parsePrices(markdown){
  if(!/prices per 1M tokens/i.test(markdown)||!markdown.includes('272,000 input tokens'))throw Error('units');
  let tier='',block='',format='',width=0;
  const rates={};
  for(const raw of markdown.split(/\r?\n/)){
    const line=raw.trim();
    if(/^(Standard|Fast)$/.test(line))block=line.toLowerCase();
    if(line.startsWith('###')){
      const m=line.match(/^### (Standard|Fast|Ultrafast|Batch) pricing data$|^#### (Batch|Flex)$/);
      tier=m?(m[1]||m[2]).toLowerCase():line==='### Grouped Pricing Table data'?block:'';
      format='';continue;
    }
    if(!line.startsWith('|')){format='';continue}
    const cells=line.split('|').slice(1,-1).map(x=>x.trim());
    if(!tier||cells[0]==='---')continue;
    if(['Model','Category'].includes(cells[0])){
      width=cells.length;
      const header=cells.join('|').toLowerCase();
      format=header===['model',...wide].join('|')?'wide':header===['model',...small].join('|')?'small':
        ['category|model|input|output|cached input|30m write|12h write','category|model|input|output|cached input'].includes(header)?'special':'';
      continue;
    }
    if(!format)continue;
    if(format==='special'&&!['Codex','ChatGPT'].includes(cells[0]))continue;
    if(width!==cells.length)throw Error('columns');
    if(format==='special')cells.shift();
    const model=cells.shift().replace(/ \(<272K context length\)$/,'');
    if(!validModel(model))continue;
    const [i,o,c,w=null,h=null,li,lo,lc,lw,lh]=cells.map(price);
    const table=rates[model]??={};
    if(table[tier])throw Error('duplicate');
    const entry=table[tier]={short:[i,c,o,w,h]};
    if(li!=null)entry.long=[li,lc,lo,lw,lh];
  }
  check(rates);
  return rates;
}
export async function fetchPrices(fetcher=fetch){
  const r=await fetcher(URL_PRICES,{signal:AbortSignal.timeout(10000),redirect:'error',credentials:'omit',headers:{Accept:'text/markdown'}});
  if(!r.ok)throw Error('network');
  const chunks=[];let size=0;
  for await(const chunk of r.body){
    size+=chunk.length;if(size>1_000_000)throw Error('size');
    chunks.push(chunk);
  }
  const rates=parsePrices(Buffer.concat(chunks).toString('utf8'));
  return {at:Date.now(),rates};
}
export function createStore(root,base){
  const path=join(root,'openai-rates-v1.json');
  let history=[base],checked=base.at,running,transient=false;
  const latest=()=>({...history.at(-1),checked,online:checked>base.at,transient});
  async function load(){
    try{
      const raw=JSON.parse(await readFile(path,'utf8'));
      if(!Array.isArray(raw.versions)||!Number.isFinite(raw.checked)||raw.checked<checked||raw.checked>Date.now()+60000)return;
      const next=[base];
      for(const item of raw.versions){
        if(item.at<=base.at)continue;
        if(!Number.isFinite(item.at)||item.at<=next.at(-1).at||item.at>raw.checked)throw Error('date');
        check(item.rates);next.push(item);
      }
      history=next;checked=raw.checked;
    }catch{} // A missing or invalid file never replaces the last validated snapshot.
  }
  async function update(){
    const fresh=await fetchPrices();
    await load();
    if(fresh.at<=checked)return latest();
    const before=history.at(-1).rates;
    if(Object.keys(fresh.rates).length<Object.keys(before).length*.8)throw Error('incomplete');
    const changed=JSON.stringify(before)!==JSON.stringify(fresh.rates);
    const next=changed?[...history,fresh]:history;
    try{
      await mkdir(root,{recursive:true});
      const tmp=path+'.'+process.pid+'.tmp';
      await writeFile(tmp,JSON.stringify({checked:fresh.at,versions:next.slice(1)}),{mode:0o600});
      await rename(tmp,path);transient=false;
    }catch{transient=true}
    history=next;checked=fresh.at;
    return latest();
  }
  return {load,latest,refresh(){return running??=update().finally(()=>running=null)},
    forTime(t){return history.findLast(x=>x.at<=t)}};
}
