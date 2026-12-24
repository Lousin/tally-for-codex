import {canonicalPricingModel} from '../capi/public/pricing-catalog.js';

// USD per million. Rates follow the published columns, including separate
// 30-minute / 12-hour writes. A cache write replaces ordinary input.
export function lookup(row,book){
  const model=book?.rates[canonicalPricingModel(row.m)];
  const long=!!model?.standard?.long&&row.i>272000;
  const q=model?.[row.tier]?.[long?'long':'short'];
  return {q,long};
}
export function breakdown(row,q=row.q){
  if(!q)return null;
  const n=[row.i-row.c-row.w,row.c,row.o,row.w-(row.w12||0),row.w12||0];
  if(n.some((v,i)=>!Number.isSafeInteger(v)||v<0||v>0&&!Number.isFinite(q[i])))return null;
  const [input,cached,output,short,extended]=n.map((v,i)=>v*(q[i]??0)/1e6);
  return {input,cached,output,write:short+extended,cost:input+cached+output+short+extended};
}
