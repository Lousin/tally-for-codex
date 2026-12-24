import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {zstdCompressSync} from 'node:zlib';
import {parseSessionFile} from '../capi/src/analyzer.mjs';
import {apiCostOfCalls} from '../capi/public/api-pricing.js';
import {range} from '../src/app/board.js';
const now='2026-12-23T10:00:00Z',m='gpt-6.3-astra';
const usage={input_tokens:100,cached_input_tokens:40,output_tokens:10,total_tokens:110};
const row=(type,payload)=>JSON.stringify({timestamp:now,type,payload});
const event=(type,p)=>row('event_msg',{type,...p});
const info={last_token_usage:usage,total_token_usage:{total_tokens:110}};
const snap=event('token_count',{info});
const direct=row('token_usage_record',{response_id:'a',turn_id:'1',usage,model:m,thread_token_usage:{total_tokens:110}});
const start=[row('session_meta',{id:'xyz',cwd:'/a/b'}),event('task_started',{turn_id:'1'}),row('turn_context',{turn_id:'1',model:m}),row('response_item',{s:'a\u2028b'})];
const dir=await mkdtemp(join(tmpdir(),'usage-unit-'));
try{
 for(const [n,sequence] of [[1,[snap,snap]],[1,[snap,direct,snap]],[1,[direct,snap,direct]],[2,[direct,snap,event('token_count',{info:{...info,total_token_usage:{total_tokens:220}}})]]]){
   const path=join(dir,'test.jsonl.zst');
   await writeFile(path,zstdCompressSync([...start,...sequence].join('\n')));
   const s=await parseSessionFile(path);
   assert.equal(s.parseErrors,0);assert.equal(s.calls.length,n);assert.equal(s.usage.totalTokens,110*n);
   assert.equal(!!s.calls[0].direct,sequence.includes(direct));
 }
} finally{await rm(dir,{recursive:true})}
const call={model:m,timestamp:now,usage:{inputTokens:100000,cachedInputTokens:40000,outputTokens:1000,reasoningOutputTokens:500}};
assert.equal(apiCostOfCalls([call]).cost,0.536);
assert.equal(apiCostOfCalls([{...call,serviceTier:'fast'}]).cost,1.072);
assert.equal(apiCostOfCalls([{...call,model:'unknown'}]).unratedCalls,1);
assert.equal(apiCostOfCalls([{...call,usage:{inputTokens:272000}}]).longContextCalls,0);
assert.equal(apiCostOfCalls([{...call,usage:{inputTokens:272001}}]).longContextCalls,1);
const t=Date.parse(now),end=t+50000;
assert.deepEqual(range({now:t,windows:[{label:'Weekly',mins:10080,end}]},{period:'0'}),[end-604800000,t+1]);
assert.equal(range({now:end,windows:[{label:'Weekly',mins:10080,end}]},{period:'0'}),null);
console.log('dedup, zstd, rates and window tests passed');

import base from '../src/official.json' with {type:'json'};
import {healthFor} from '../src/app/board.js';
import {breakdown,lookup} from '../src/valuation.js';
import {createStore,parsePrices} from '../src/server/official.mjs';
import {assemble} from '../src/server/ledger.mjs';
const regression=await mkdtemp(join(tmpdir(),'usage-ledger-'));
try{
  const drift=event('token_count',{info:{...info,total_token_usage:{total_tokens:3333}}});
  const second=direct.replace('"response_id":"a"','"response_id":"b"');
  for(const [records,expected,mirrors] of [
    [[direct,drift,drift],1,1],[[drift,direct],1,1],[[direct,second,drift],2,1],
    [[direct,drift,snap,second],2,2],[[direct,snap,drift],2,1],
    [[direct,event('task_started',{turn_id:'2'}),drift],2,0]
  ]){
    const path=join(regression,'ledger.jsonl');
    await writeFile(path,[...start,...records,event('task_complete',{turn_id:'1'})].join('\n'));
    const parsed=await parseSessionFile(path);
    assert.equal(parsed.mirrors,mirrors);assert.equal(parsed.calls.length,expected);
    assert.equal(parsed.turns.reduce((n,v)=>n+v.calls,0),expected);
    const data=assemble({sessions:[parsed],errors:[],weeklyQuotaHistory:[]},null,Date.parse(now));
    assert.equal(data.rows.length,expected);
    assert.equal(data.rows[0].status,'ok');
    assert(Math.abs(data.rows[0].cost-.000896)<1e-12);
  }
  const rec={m,t:100,i:100000,c:40000,w:2000,w12:500,o:1000,r:500,tier:'standard'};
  const bill=(v,b=base)=>breakdown(v,lookup(v,b).q??null)?.cost;
  const expected=(58000*8+40000*.4+1500*10+500*20+1000*40)/1e6;
  assert(Math.abs(bill(rec)-expected)<1e-12);
  assert.equal(bill({...rec,tier:'fast'}),bill(rec)*2);
  assert.equal(bill({...rec,tier:'ultrafast'}),undefined);
  assert.equal(bill({...rec,w:70000}),undefined);
  assert.equal(bill({...rec,r:0}),bill(rec));
  assert.equal(lookup({...rec,i:272000},base).long,false);
  assert.equal(lookup({...rec,i:272001},base).long,true);
  const sample=['ok','retried','failed','aborted',undefined].map((status,i)=>({t:10+i,id:'s',g:String(i),m,status}));
  const q=healthFor([...sample,sample[0]],[{kind:'error',t:11,id:'s',g:'1',m}],0,100);
  assert.deepEqual([q.ok,q.denom,q.excluded],[1,3,2]);
  assert.equal(healthFor([sample[4]],[],0,100).denom,0);
  assert.throws(()=>parsePrices('bad source'));
  const store=createStore(regression,base);
  await writeFile(join(regression,'openai-rates-v1.json'),'{"versions":[{}]}');
  await store.load();assert.equal(store.latest().at,base.at);
  if(process.env.CHECK_PRICES){
    const updated=await store.refresh();
    assert(updated.online&&!updated.transient);
    const reopened=createStore(regression,base);await reopened.load();
    assert.deepEqual(reopened.latest(),updated);
    console.log('online cache OK',Object.keys(updated.rates).length);
  }
}finally{await rm(regression,{recursive:true})}
console.log('mirrors, health, tiers, cache TTL, rate validation passed');
