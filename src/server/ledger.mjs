// Local integration, 2026-12-23. No network, cookies, message text or credentials.
import { analyzeCodexUsage } from '../../capi/src/analyzer.mjs';
import { normalizeQuotaPeriods } from '../../capi/public/quota-periods.js';
import { apiCostOfCalls, mergeApiPricing } from '../../capi/public/api-pricing.js';
import base from '../official.json' with {type:'json'};
import {createStore} from './official.mjs';
import {lookup,breakdown} from '../valuation.js';
import { canonicalServiceTier,canonicalPricingModel } from '../../capi/public/pricing-catalog.js';

let previous, running, snapshot, pendingLimits, serial=0;
const pricing=mergeApiPricing();
let store;
export function configurePrices(root){store=createStore(root,base)}
export async function refreshPrices(){return store.refresh()}

function price(row,call){
  const book=store?.forTime(row.t)??(row.t>=base.at?base:null);
  const model=canonicalPricingModel(row.m);
  if(book?.rates[model]){
    const {q,long}=lookup(row,book);
    row.q=q??null;row.long=long;
    row.rateAt=book.at;
  }else{
    const priced=apiCostOfCalls([call],pricing);
    const rates=Object.values(priced.usageByRate)[0]?.appliedRates;
    row.q=rates?[rates.input,rates.cached,rates.output,rates.cacheWrite,null]:null;
    row.long=!!priced.longContextCalls;
    row.approx=!!priced.estimatedCalls||!!book||model==='gpt-5.6-sol'&&row.t>=Date.parse('2026-11-21');
  }
  row.cost=breakdown(row)?.cost??null;
  row.approx=!!(row.approx||row.assumed||row.missingWrites||row.assumedTTL||!row.direct);
  return row;
}
const stamp=s=>Date.parse(s);
const bounded=(s,n=70)=>String(s||'未知').slice(0,n);

export function assemble(d,limits,now=Date.now()) {
  const rows=[], issues=[], seen=new Set();
  const archiveCount=d.sessions.filter(s=>s.filePath?.endsWith('.zst')).length;
  let duplicates=0, malformed=0, mirrors=0;
  for (const s of d.sessions) {
    const p=bounded(s.projectName||'未归属项目'), id=s.id.slice(-8);
    mirrors+=s.mirrors||0; duplicates+=s.duplicates+s.inherited; malformed+=s.parseErrors;
    const outcomes=new Map();
    const turns=new Map((s.turns||[]).map(t=>[t.id,t]));
    for(const c of s.calls){
      if(!c.turnId)continue;
      const info=outcomes.get(c.turnId)??{models:new Set(),done:!!turns.get(c.turnId)?.completedAt};
      info.models.add(c.model);outcomes.set(c.turnId,info);
    }
    for(const e of s.faults){
      if(!e.turnId)continue;
      const info=outcomes.get(e.turnId)??{models:new Set([e.model])};
      if(e.kind==='turn_aborted')info.aborted=true;
      else if(['turn_failed','task_failed'].includes(e.kind))info.failed=true;
      else info.error=true;
      outcomes.set(e.turnId,info);
    }
    function status(id){
      const t=outcomes.get(id);
      if(!t||t.models.size!==1)return undefined;
      return t.aborted?'aborted':t.failed?'failed':t.done?(t.error?'retried':'ok'):undefined;
    }
    for(const c of s.calls) {
      const u=c.usage,t=stamp(c.timestamp);
      if(!Number.isFinite(t)){malformed++; continue}
      const key=c.responseId?'id:'+c.responseId:c.turnId&&c.total?[c.turnId,c.total,u.inputTokens,u.outputTokens].join('/'):null;
      if(key && seen.has(key)){duplicates++; continue}
      if(key)seen.add(key);
      rows.push(price({t,p,id,g:c.turnId?.slice(-8)||'', m:bounded(c.model), i:u.inputTokens,c:u.cachedInputTokens,
        w:u.cacheWriteInputTokens||0,o:u.outputTokens,r:u.reasoningOutputTokens, tier:bounded(canonicalServiceTier(c.serviceTier),20),
        direct:!!c.direct,status:status(c.turnId),assumed:!!c.assumedTier,
        ...(u.cacheWrite12hTokens?{w12:u.cacheWrite12hTokens}:{}),
        ...(u.cacheWriteInputTokens>0&&u.cacheWrite12hTokens==null?{assumedTTL:true}:{}),
        ...(u.inputTokens>u.cachedInputTokens&&u.cacheWriteInputTokens==null?{missingWrites:true}:{})
      },c));
    }
    for(const e of s.faults) if(Number.isFinite(stamp(e.timestamp))) issues.push({t:stamp(e.timestamp),p,id,g:e.turnId?.slice(-8)||'',m:bounded(e.model),kind:e.kind,status:status(e.turnId)});
  }
  rows.sort((a,b)=>b.t-a.t);issues.sort((a,b)=>b.t-a.t);
  return {now,rows,issues,book:store?.latest()??{...base,checked:base.at},...quotaMeta(d,limits,now,rows),
    diagnostics:{sessions:d.sessions.length,archives:archiveCount,duplicates,mirrors,malformed,unread:d.errors.length}};
}

function quotaMeta(d,limits,now,rows) {
  const windows=(limits?.windows||[]).filter(w=>w.resetsAt*1000>now).map(w=>({label:w.label,mins:w.windowMins,end:w.resetsAt*1000,used:w.usedPercent,at:limits.fetchedAt,live:true}));
  for(const [label,q] of [['Weekly',d.weeklyQuota],['Session',d.fiveHourQuota]]){
    if(q && stamp(q.resetsAt)>now && !windows.some(w=>w.label===label) && !limits)
      windows.push({label,mins:q.windowMinutes,end:stamp(q.resetsAt),used:q.usedPercent,at:stamp(q.observedAt),live:false});
  }
  const week=windows.find(w=>w.label==='Weekly'&&w.mins===10080);
  const latest=week?{resetsAt:new Date(week.end).toISOString(),windowMinutes:week.mins,usedPercent:week.used,observedAt:new Date(week.at).toISOString()}:null;
  const periods=normalizeQuotaPeriods({weeklyQuotaHistory:d.weeklyQuotaHistory,weeklyQuota:latest})
    .map(v=>({from:stamp(v.startsAt),until:stamp(v.endsAt),used:v.usedPercent})).filter(v=>v.until<=now);
  // Keep the quota tab independent of paginated request history.
  for(const period of periods){
    const summary={n:0,rated:0,cost:0,tokens:0};
    for(const v of rows){
      if(v.t>=period.until)continue;
      if(v.t<period.from)break;
      summary.n++;summary.tokens+=v.i+v.o;
      if(v.cost!=null){summary.rated++;summary.cost+=v.cost}
    }
    period.summary=summary;
  }
  return {windows,periods,plan:limits?.plan||d.weeklyQuota?.planType||'',credits:limits?.resetCredits??null};
}

async function collect(readLimits,force){
  let limits=null, settled=false;
  const lookup=Promise.race([
    readLimits(force).catch(()=>null),
    new Promise(done=>setTimeout(()=>done(null),4000).unref())
  ]).then(value=>{limits=value;settled=true});
  const [data]=await Promise.all([analyzeCodexUsage({previousData:previous,allowPartial:true,concurrency:4}),store?.load()]);
  const result=assemble(data,limits);
  previous=data;
  const current=snapshot={...result,version:++serial,limitsPending:!settled};
  pendingLimits=settled?null:lookup.then(()=>{
    if(snapshot!==current)return;
    if(limits)Object.assign(current,quotaMeta(data,limits,current.now,current.rows));
    current.limitsPending=false;
  });
}

// Fast views can use the log window while the live account query is in flight.
// Follow-up metadata always refers to the very same local record set.
export async function metrics({offset=0,version,force=false,from=0,until=0,quick=false,limitsOnly=false},readLimits){
  if(!offset && !limitsOnly && (!snapshot||force||Date.now()-snapshot.now>25000)){
    if(!running)running=collect(readLimits,force).finally(()=>running=null);
    await running;
  }
  if(!quick && pendingLimits)await pendingLimits;
  if(!snapshot||((offset||limitsOnly)&&version!==snapshot.version))throw new Error('请刷新数据');
  const {rows,issues,book,...meta}=snapshot;
  if(limitsOnly)return meta;
  const filter=x=>x.t>=from && x.t<(until||meta.now+1);
  const records=rows.filter(filter),errors=issues.filter(filter);
  const size=128;
  return {...meta,...(offset?{}:{book:store?.latest()??book}),rows:records.slice(offset,offset+size),issues:errors.slice(offset,offset+size),count:Math.max(records.length,errors.length),size};
}

// Keep the chat summary and dashboard on exactly the same deduplicated rows.
export async function brief(readLimits,force=false) {
  await metrics({force},readLimits);
  const snap=snapshot;
  function localKey(t){
    const date=new Date(t);
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  }
  const days=new Map(),now=new Date(snap.now);
  for(let n=29;n>=0;n--){
    const date=localKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-n));
    days.set(date,{date,total:0,cached:0,output:0});
  }
  const w=snap.windows.find(w=>w.label==='Weekly'&&w.mins===10080);
  let count=0,rated=0,cost=0;
  for(const row of snap.rows){
    if(row.t>snap.now)continue;
    const d=days.get(localKey(row.t));
    if(d){d.total+=row.i+row.o;d.cached+=row.c;d.output+=row.o}
    if(w&&row.t>=w.end-w.mins*60000&&row.t<w.end){
      count++;if(row.cost!=null){cost+=row.cost;rated++}
    }
  }
  return {daily:Array.from(days.values()),week:w?{count,rated,cost}:null};
}
