import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {sum,range} from '../src/app/board.js';
const cwd=resolve(process.argv[2]||'build/usage');
const client=new Client({name:'smoke',version:'1.0.0'});
await client.connect(new StdioClientTransport({command:process.execPath,args:['dist/server.js'],cwd}));
try{
 const {tools}=await client.listTools();
 console.log(tools.map(x=>[x.name,x.title,x._meta?.['openai/ui']?.entrypoints?.[0]?.type]));
 const dashboard=tools.find(x=>x.name==='usage.dashboard');
 assert.equal(dashboard._meta['openai/ui'].entrypoints[0].type,'global');
 assert.equal(tools.find(x=>x.name==='usage.panel')._meta['openai/ui'].entrypoints[0].type,'thread');
 assert.deepEqual(tools.find(x=>x.name==='usage.metrics')._meta.ui.visibility,['app']);
 const panelUri=tools.find(x=>x.name==='usage.panel')._meta.ui.resourceUri;
 assert.notEqual(panelUri,dashboard._meta.ui.resourceUri);
 assert.equal(dashboard.title,'Tally');
 const res=await client.readResource({uri:dashboard._meta.ui.resourceUri});
 assert.ok(res.contents[0].text.includes('usage.metrics'));
 const call=async (name,args={})=>{
   const result=await client.callTool({name,arguments:args});assert(!result.isError,result.content[0].text);return result.structuredContent;
 };
 assert.ok(res.contents[0].text.includes('data-entry="global"'));
 const side=await client.readResource({uri:panelUri});
 assert.ok(side.contents[0].text.includes('<body data-entry="panel">'));
 const inlineUri=tools.find(x=>x.name==='usage.show')._meta.ui.resourceUri;
 assert.notEqual(panelUri,inlineUri);
 const card=await client.readResource({uri:inlineUri});
 for(const resource of [res,side,card]){
   const item=resource.contents[0];
   assert.ok(item._meta['openai/ui'].availableDisplayModes.includes('fullscreen'));
   assert.ok(item.text.includes('id="usage-viewport"'));
   assert.ok(item.text.includes('openai/occludingRects'));
 }
 if(process.env.TEST_OUT)await writeFile(process.env.TEST_OUT+'.inline.html',card.contents[0].text);
 if(process.env.TEST_OUT)await writeFile(process.env.TEST_OUT+'.panel.html',side.contents[0].text);
 assert.deepEqual(tools.find(x=>x.name==='usage.prices')._meta.ui.visibility,['app']);
 if(process.env.CHECK_PRICES){
   const prices=await call('usage.prices');
   assert(prices.online&&prices.rates['gpt-6.3-astra'].standard.short.length===5);
   console.log('OpenAI prices',Object.keys(prices.rates).length,'models',prices.transient?'in memory':'cached');
 }
 const view=await call('usage.dashboard');
 assert.equal(view.view,'dashboard');
 const quick=await call('usage.metrics',{quick:true,from:Date.now()-32*86400000});
 const meta=await call('usage.metrics',{limitsOnly:true,version:quick.version});
 assert(!meta.limitsPending && !meta.rows);
 const data=await call('usage.metrics');
 assert.deepEqual(data.windows,meta.windows);
 for(let offset=data.size;offset<data.count;offset+=data.size){
   const next=await call('usage.metrics',{offset,version:data.version});data.rows.push(...next.rows);data.issues.push(...next.issues);
 }
 console.log(data.diagnostics,data.windows,'records',data.rows.length);
 assert(!data.rows.some(r=>r.cwd||r.message||r.content||r.prompt||r.responseId));
 for(const p of data.periods){
   const stats=sum(data.rows.filter(x=>x.t>=p.from&&x.t<p.until));
   for(const key of ['n','cost','rated','tokens'])assert.equal(p.summary[key],stats[key]);
 }
 const win=range(data,{period:'0'});
 if(win){const rows=data.rows.filter(r=>r.t>=win[0]&&r.t<win[1]);console.log('week',sum(rows))}
 if(process.env.TEST_OUT){
   await writeFile(process.env.TEST_OUT,JSON.stringify(data),{mode:0o600});
   await writeFile(process.env.TEST_OUT+'.html',res.contents[0].text);
 }
 const panel=await call('usage.panel');assert.equal(panel.view,'panel');
 const inline=await call('usage.show');assert.equal(inline.view,'inline');
 if(win) {
 const all=sum(data.rows.filter(r=>r.t>=win[0]&&r.t<win[1]));
 assert.equal(inline.week.count,all.n);
 assert(Math.abs(inline.week.cost-all.cost)<1e-6);
}
console.log('MCP pass');
}finally{await client.close()}
