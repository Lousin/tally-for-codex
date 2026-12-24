import {canonicalPricingModel} from '../../capi/public/pricing-catalog.js';
import {lookup,breakdown} from '../valuation.js';

const DAY=86400000;
const tabs=['概览','请求事件','错误事件','额度','价格','设置'];
const intervals=['本轮周限额','今天','最近 24 小时','昨天','本周','本月','最近 30 天','全部时间','自定义'];
const fields={tokens:'Token', n:'请求', cost:'费用'};
const colors=['#5285ca','#cfa137','#37ab82','#9a70cc','#e87593','#74cdde','#7583a8'];
const escape=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const pad=x=>String(x).padStart(2,'0');
const iso=t=>{const d=new Date(t);return [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')};
const clock=(t,sec=false)=>new Date(t).toTimeString().slice(0,sec?8:5);
const when=t=>iso(t).slice(5).replace('-','/')+' '+clock(t);
const num=x=>x.toLocaleString('en-US');
const compact=x=>x>=1e9?(x/1e9).toFixed(2)+'B':x>=1e6?(x/1e6).toFixed(2)+'M':x>=1e3?(x/1e3).toFixed(2)+'K':num(x);
const usd=(x,n=2)=>x==null?'—':'$'+x.toFixed(x>0&&x<0.01?Math.max(n,5):n);
const pct=(x,y)=>y?(100*x/y).toFixed(1)+'%':'—';
const span=ms=>{const m=Math.max(0,Math.ceil(ms/60000));return [m>=1440?Math.floor(m/1440)+'天':'',m>=60?Math.floor(m/60)%24+'小时':'',m%60+'分'].join('')};
const total=(x,k)=>k==='cost'?usd(x.n&&!x.rated?null:x.cost):compact(x[k]);
const dot=c=>`<i class="pt-dot" style="background:${c}"></i>`;
const icons={
 tally:'M4.5 6v12m5-13v14m5-14v14m5-13v12M2 16.5l20-9',
 refresh:'M20 11a8 8 0 1 0-2 6m2-13v7h-7',
 requests:'M3 7h17m-5-5 5 5-5 5M21 17H4m5 5-5-5 5-5',
 tokens:'m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 cost:'M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2zM9 10h6m-6 4h4',
 left:'M15 18l-6-6 6-6',right:'M9 18l6-6-6-6'
};
const icon=(k,n=17)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[k]}"/></svg>`;
function select(k,items,val,label){
  return `<select data-k="${k}" aria-label="${label}">${items.map(([x,s])=>`<option value="${escape(x)}" ${String(x)===String(val)?'selected':''}>${escape(s)}</option>`).join('')}</select>`;
}
const segmented=(key,obj,value)=>`<div class="pt-pills">${Object.entries(obj).map(([k,label])=>`<button data-key="${key}" data-val="${k}" aria-pressed="${k===String(value)}">${label}</button>`).join('')}</div>`;
const table=(head,rows)=>`<div class="pt-scroll"><table><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const card=(title,body,action='')=>`<section><div class="pt-between"><h2>${title}</h2>${action}</div>${body}</section>`;
const placeholder=(msg='这段时间没有用量记录')=>`<div class="pt-empty">${msg}</div>`;
const weekly=d=>d.windows.find(w=>w.label==='Weekly' && w.mins===10080 && w.end>d.now);
export function range(d,s){
  const now=d.now,date=new Date(now),start=+new Date(date.getFullYear(),date.getMonth(),date.getDate());
  const w=weekly(d);
  switch(s.period){
    case '0': return w?[w.end-w.mins*60000,now+1]:null;
    case '1':return [start,now+1];
    case '2':return [now-DAY,now+1];
    case '3':return [+new Date(date.getFullYear(),date.getMonth(),date.getDate()-1),start];
    case '4':return [+new Date(date.getFullYear(),date.getMonth(),date.getDate()-(date.getDay()+6)%7),now+1];
    case '5':return [+new Date(date.getFullYear(),date.getMonth(),1),now+1];
    case '6':return [now-30*DAY,now+1];
    case '7':return [0,now+1];
    case '8':{const from=+new Date(s.start+'T00:00:00'),to=new Date(s.end+'T00:00:00');to.setDate(to.getDate()+1);return +to>from?[from,+to]:null}
    default:{const p=d.periods.find(x=>String(x.from)===s.period);return p?[p.from,p.until]:null}
  }
}
export function sum(rows){
  const a={n:0,tokens:0,cost:0,rated:0,i:0,o:0,c:0,w:0,r:0,direct:0,approx:0};
  for(const v of rows){a.n++;a.i+=v.i;a.o+=v.o;a.tokens+=v.i+v.o;a.c+=v.c;a.w+=v.w;a.r+=v.r;
    if(v.cost!=null){a.rated++;a.cost+=v.cost} if(v.direct)a.direct++;if(v.approx)a.approx++}
  return a;
}
function groups(rows,field){
  const g=new Map();
  for(const v of rows){if(!g.has(v[field]))g.set(v[field],[]);g.get(v[field]).push(v)}
  return Array.from(g,([label,items])=>({label,...sum(items),items})).sort((a,b)=>b.tokens-a.tokens)
}
function bins(rows,lo,hi,n){
  const a=Array.from({length:n},()=>[]);
  for(const r of rows) a[Math.min(n-1,Math.max(0,Math.floor((r.t-lo)*n/(hi-lo))))].push(r);
  return a.map(sum)
}
// Layout and SVG geometry adapted from WhiteBr1ck/agy-powertools native-panels.js (MIT).
function line(data,k){
  const max=Math.max(1e-9,...data.map(x=>x[k]));
  const pts=data.map((x,i)=>[i*300/(data.length-1),34-x[k]/max*30].join(',')).join(' ');
  return `<svg aria-hidden="true" class="pt-line" viewBox="0 0 300 36" preserveAspectRatio="none"><polygon points="0,36 ${pts} 300,36" fill="currentColor" opacity=".08"/><polyline fill="none" points="${pts}" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`
}
function chart(data,k,lo,hi,small=false){
  const max=Math.max(1e-9,...data.map(x=>x[k])),step=(hi-lo)/data.length;
  return `<div class="pt-heat ${small?'tiny':''}">${data.map((x,i)=>{
    const t=Math.ceil(lo+i*step),end=Math.ceil(lo+(i+1)*step);
    const tip=`${when(t)}:${clock(t,true).slice(-2)} – ${clock(end,true)} · ${x.n} 次 · ${compact(x.tokens)} Token · ${total(x,'cost')}`;
    const style=x[k]?'background:var(--pt-accent);opacity:' +(.2+.8*Math.ceil(x[k]/max*4)/4):'';
    return x.n&&!small?`<button style="${style}" data-from="${t}" data-until="${end}" data-tip="${tip}" aria-label="${tip}，查看请求"></button>`:`<i data-tip="${tip}" style="${style}"></i>`;
  }).join('')}</div>`
}
function ring(list,k,label,filter,only=false){
  const z=list.reduce((a,x)=>a+x[k],0),circ=2*Math.PI*78;
  let offset=0;
  const arcs=list.map((x,i)=>{
    if(!z||!x[k])return '';
    const len=x[k]*circ/z,gap=x[k]===z?0:Math.min(3,len*.25),start=offset+gap/2;
    offset+=len;
    const tip=escape(display(x.label))+' · '+total(x,k)+' · '+pct(x[k],z);
    return `<circle cx="100" cy="100" r="78" stroke="${colors[i%colors.length]}" stroke-dasharray="${len-gap} ${circ-len+gap}" stroke-dashoffset="${-start}" data-key="${filter}" data-val="${escape(x.label)}" data-tip="${tip}" role="button" tabindex="0" aria-label="${tip}"/>`
  }).join('');
  const center=`<div class="pt-ring"><svg viewBox="0 0 200 200" fill="none" stroke-width="12"><circle cx="100" cy="100" r="78" stroke="var(--pt-hover)"/>${arcs}</svg><div><strong>${k==='cost'?usd(list.length&&!list.some(x=>x.rated)?null:z):compact(z)}</strong>${label}</div></div>`;
  if(only)return center;
  return `<div class="pt-ringrow">${center}<div class="pt-legend">${list.map((x,i)=>`<button data-key="${filter}" data-val="${escape(x.label)}">${dot(colors[i%colors.length])}<span>${escape(display(x.label))}</span><b>${total(x,k)}</b><small>${pct(x[k],z)}</small></button>`).join('')}</div></div>`
}
function display(m){return /^gpt-/.test(m)?m.replace(/^gpt-/,'GPT-').replace(/-([a-z])/g,(_,l)=>' '+l.toUpperCase()):m}
// Only explicit terminal events establish a turn outcome. A token record alone
// cannot distinguish a successful response from a partial or retried stream.
export function healthFor(rows,issues,lo,hi){
  const n=32, step=(hi-lo)/n;
  const byTime=t=>Math.max(0,Math.min(n-1,Math.floor((t-lo)/step)));
  const cells=Array.from({length:n},(_,i)=>({from:Math.ceil(lo+i*step),until:Math.ceil(lo+(i+1)*step),calls:0,errors:0,aborts:0,ok:0,problem:0,unknown:0}));
  const turns=new Map();
  for(const r of rows){
    const cell=cells[byTime(r.t)];cell.calls++;
    if(!r.g){cell.unknown++;continue}
    const id=r.id+'/'+r.g;
    if(!turns.has(id)||r.t>turns.get(id).t)turns.set(id,r);
    if(!r.status)cell.unknown++;
    if(r.status==='aborted')cell.aborts++;
  }
  for(const v of issues){
    const cell=cells[byTime(v.t)];
    if(v.kind==='turn_aborted'){cell.aborts++;continue}
    cell.errors++;
    if(v.status==='failed'&&v.g)turns.set(v.id+'/'+v.g,v);
  }
  let ok=0,denom=0,excluded=0;
  for(const v of turns.values()){
    const cell=cells[byTime(v.t)];
    if(v.status==='ok'){cell.ok++;ok++;denom++}
    else if(v.status==='retried'||v.status==='failed'){cell.problem++;denom++}
    else excluded++;
  }
  return {ok,denom,excluded,cells};
}
function activity(rows,issues,lo,hi){
  const labels=[...new Set([...rows,...issues].map(x=>x.m))];
  if(!labels.length)return card('模型健康时间线',placeholder('这段时间没有模型活动'));
  let ok=0,denom=0,excluded=0;
  const markup=labels.map(m=>{
    const calls=rows.filter(x=>x.m===m),events=issues.filter(x=>x.m===m);
    const result=healthFor(calls,events,lo,hi);
    ok+=result.ok;denom+=result.denom;excluded+=result.excluded;
    const bars=result.cells.map(c=>{
      const error=c.errors||c.problem;
      const color=error?'#cf6666':c.aborts?'#ba9454':c.unknown?'#547bb5':c.calls?'#638755':'var(--pt-hover)';
      const tip=escape(display(m))+' · '+when(c.from)+' – '+when(c.until)+' · '+c.calls+' 次请求 · '+c.errors+' 条错误'+(c.aborts?' · 有中断':'')+(c.unknown?' · 未确认':'');
      if(!c.calls&&!c.errors&&!c.aborts)return `<i data-tip="${tip}"></i>`;
      const target=c.errors||(!c.calls&&c.aborts)?2:1;
      return `<button style="background:${color}" data-tip="${tip}" aria-label="${tip}" data-timeline="${target}" data-model="${escape(m)}" data-from="${c.from}" data-until="${c.until}"></button>`
    }).join('');
    return `<div class="pt-activity"><button data-key="model" data-val="${escape(m)}">${escape(display(m))}</button><div class="pt-health">${bars}</div><small data-tip="${result.ok} / ${result.denom} 轮正常">${pct(result.ok,result.denom)}</small></div>`
  }).join('');
  return card('模型健康时间线',markup+`<div class="pt-health-key"><span>${dot('#638755')} 完成</span><span>${dot('#cf6666')} 错误</span><span>${dot('#ba9454')} 中断</span><span>${dot('#547bb5')} 未确认</span></div>
    `,`<small data-tip="正常 ${ok} / ${denom} 轮${excluded?' · 未计入 '+excluded+' 轮':''}">${denom?'正常 '+pct(ok,denom):'—'}</small>`);
}
function overview(d,s,rows,faults,lo,hi){
  const a=sum(rows),model=groups(rows,'m'),project=groups(rows,'p'),pk=s.projectMetric;
  const nerr=faults.filter(v=>v.kind!=='turn_aborted').length;
  const buckets=bins(rows,lo,hi,32);
  const stat=(k,name,sub)=>`<button class="pt-stat" data-key="tab" data-val="${k==='cost'?4:1}"><div class="pt-between">${name}<i>${icon(k==='n'?'requests':k,16)}</i></div><strong data-tip="${k==='cost'?usd(a.rated?a.cost:null,6):num(a[k])}">${total(a,k)}</strong><div class="pt-desc">${sub}</div>${s.trend?line(buckets,k):''}</button>`;
  const axis=`<div class="pt-axis">${[0,.25,.5,.75,1].map(x=>`<span>${hi-lo<=DAY+1?clock(lo+(hi-lo)*x):when(lo+(hi-lo)*x)}</span>`).join('')}</div>`;
  const projects=`<div class="pt-projects">${ring(project,pk,pk==='cost'?'费用 (USD)':fields[pk],'project',true)}<div>${project.slice(0,s.more?undefined:+s.projectLimit).map((x,i)=>`<button class="pt-project" data-key="project" data-val="${escape(x.label)}"><span class="pt-between"><span>${dot(colors[i%colors.length])} <b>${escape(x.label)}</b> <small>${pct(x[pk],a[pk])}</small></span><span>${total(x,pk)}　<small>${x.n} 次　↗</small></span></span>${chart(bins(x.items,lo,hi,28),pk,lo,hi,true)}</button>`).join('')}${axis}${project.length>+s.projectLimit?`<button class="pt-text" data-more="1">${s.more?'收起项目':'查看全部 '+project.length+' 个项目'}</button>`:''}</div></div>`;
  return `<div class="pt-cards">
  ${stat('n','请求次数',`记录 ${num(a.direct)} 次${a.n>a.direct?'　推算 '+num(a.n-a.direct)+' 次':''}<br><span class="${nerr?'pt-red':''}">${dot(nerr?'#de555c':'#84b173')} ${nerr} 次错误</span>　${faults.length-nerr} 次中断`)}
  ${stat('tokens','累计 Token',`${compact(a.i)} 输入 / ${compact(a.o)} 输出<br>缓存命中 <em>${pct(a.c,a.i)}</em> (${compact(a.c)})`)}
  ${stat('cost','API 等价费用',`单次均价 ${a.rated?usd(a.cost/a.rated,4):'—'}<br>${a.rated===a.n?'':'已计价 '+a.rated+' / '+a.n+' 次'}`)}</div>
  ${!rows.length?placeholder():''}
  ${s.heat&&card('用量热力图',chart(bins(rows,lo,hi,371),s.metric,lo,hi)+axis,segmented('metric',fields,s.metric))||''}
  ${s.activity?activity(rows,faults,lo,hi):''}
  ${model.length?`${s.rings?`<div class="pt-two">${card('Token 分布',ring(model,'tokens','Token','model'))}${card('费用分布',ring(model,'cost','费用 (USD)','model'))}</div>`:''}
  ${s.projects&&card('项目用量统计',projects,segmented('projectMetric',fields,pk))||''}
  ${s.models&&card('模型数据',table(['模型','请求次数','Token','缓存命中','推理 Token','等价费用'],model.map((x,i)=>`<tr><td><button data-key="model" data-val="${escape(x.label)}">${dot(colors[i%colors.length])} ${escape(display(x.label))}　↗</button></td><td>${x.n}</td><td>${compact(x.tokens)}</td><td>${pct(x.c,x.i)}</td><td>${num(x.r)}</td><td>${total(x,'cost')}</td></tr>`)))||''}
  ${s.threads&&card('会话排行',table(['会话','项目','轮次','请求','Token','等价费用'],groups(rows,'id').sort((a,b)=>b.cost-a.cost).slice(0,+s.threadLimit).map(x=>`<tr><td><button data-key="id" data-val="${escape(x.label)}" class="pt-text">${escape(x.label)} ↗</button></td><td>${escape(x.items[0].p)}</td><td>${new Set(x.items.map(v=>v.g).filter(Boolean)).size||'—'}</td><td>${x.n}</td><td>${compact(x.tokens)}</td><td>${total(x,'cost')}</td></tr>`)))||''}`:''}`
}
function details(v){
  const a=breakdown(v);
  const parts=[['普通输入',v.i-v.c-v.w,v.q?.[0],a?.input],['缓存读取',v.c,v.q?.[1],a?.cached],
    ['输出（含推理）',v.o,v.q?.[2],a?.output]];
  if(v.w>(v.w12||0))parts.push(['缓存写入 · 30 分钟',v.w-(v.w12||0),v.q?.[3],(v.w-(v.w12||0))*v.q?.[3]/1e6]);
  if(v.w12)parts.push(['缓存写入 · 12 小时',v.w12,v.q?.[4],v.w12*v.q?.[4]/1e6]);
  return `<div class="pt-detail"><b>${escape(v.p)}</b>　会话 ${escape(v.id)} · 轮次 ${escape(v.g||'—')} · ${v.direct?'请求记录':'快照推算'} · ${escape(v.tier)}${v.assumed?'（推定）':''}${v.long?' · 长上下文':''}
    <div class="pt-bill">${parts.map(([label,n,q,c])=>`<span>${label}</span><span>${num(n)} × ${q==null?'—':'$'+Number(q.toFixed(6))} / 百万</span><b>${a?usd(c,6):'—'}</b>`).join('')}</div>
    ${v.cost==null?'未计价':`合计 <em>${usd(v.cost,6)}</em> · ${v.rateAt?'官网价目表 '+iso(v.rateAt):'历史单价'}`}<br>其中推理 ${num(v.r)} Token${v.assumedTTL?' · 写入按 30 分钟估算':''}${v.missingWrites?' · 写入量未知':''}</div>`;
}

function events(s,list,err){
  const count0=list.length,PAGE=+s.pageSize;
  if(!err&&s.grain==='turn'){
    const map=new Map();
    for(const v of list){const key=v.g?v.id+'/'+v.g:Symbol();if(!map.has(key))map.set(key,[]);map.get(key).push(v)}
    list=Array.from(map.values(),items=>({...items[0],...sum(items),items,cost:items.every(v=>v.cost!=null)?sum(items).cost:null}));
  }
  if(!err&&s.sort!=='time')list=list.slice().sort((a,b)=>s.sort==='cost'?(b.cost??-1)-(a.cost??-1):(b.i+b.o)-(a.i+a.o));
  const controls=`<div class="pt-between pt-event-tools">${segmented('grain',{call:'逐次请求',turn:'按轮次'},s.grain)}${select('sort',[['time','时间倒序'],['cost','费用最高'],['tokens','Token 最多']],s.sort,'排序')}</div>`;
  const count=Math.max(1,Math.ceil(list.length/PAGE)); s.page=Math.max(0,Math.min(count-1,s.page));
  const page=list.slice(s.page*PAGE,(s.page+1)*PAGE);
  const pager=`<div class="pt-pills"><button data-page="-1" aria-label="上一页" ${s.page?'':'disabled'}>${icon('left',14)}</button>${s.page+1} / ${count}<button data-page="1" aria-label="下一页" ${s.page<count-1?'':'disabled'}>${icon('right',14)}</button></div>`;
  if(err) return card('错误与中断 · '+list.length, !page.length?placeholder('没有记录到错误或中断'):table(['时间','类型','模型','项目','会话'],page.map(v=>`<tr><td>${when(v.t)}</td><td>${v.kind==='turn_aborted'?'轮次中断':v.kind==='stream_error'?'流式错误':v.kind==='turn_failed'||v.kind==='task_failed'?'轮次失败':'请求错误'}</td><td>${escape(v.m)}</td><td>${escape(v.p)}</td><td>${escape(v.id)}</td></tr>`)),pager);
  return controls+card('请求事件 · '+count0+(s.grain==='turn'?' 次 / '+list.length+' 轮':''),page.length?table(['时间','模型','输入','命中率','输出','Token','等价费用'],page.map((v,i)=>`<tr><td><button class="pt-text" data-expand="${i}" data-record="${escape(requestKey(v))}" aria-expanded="${s.expand===requestKey(v)}">${s.expand===requestKey(v)?'▾':'▸'} ${iso(v.t).slice(5)} ${clock(v.t,true)}</button></td><td>${v.items?v.items.length+' 次请求':escape(display(v.m))}${!v.items&&v.tier!=='standard'?' · '+escape(v.tier):''}</td><td>${num(v.i)}</td><td>${pct(v.c,v.i)}</td><td>${num(v.o)}</td><td>${num(v.i+v.o)}</td><td>${usd(v.cost,+s.precision)}</td></tr>${s.expand===requestKey(v)?`<tr><td colspan="7">${v.items?v.items.map(x=>`<div class="pt-turn">${clock(x.t,true)} · ${escape(display(x.m))} · ${usd(x.cost,+s.precision)}${details(x)}</div>`).join(''):details(v)}</td></tr>`:''}`)):placeholder(),pager)
}
function trajectory(d){
  const w=weekly(d);
  if(!w)return '';
  const start=w.end-w.mins*60000;
  const rows=d.rows.filter(x=>x.t>=start&&x.t<Math.min(w.end,d.now+1));
  const total=sum(rows);
  if(!total.rated)return '';
  const steps=64, list=bins(rows,start,d.now+1,steps);
  let money=0;
  const pts=['0,108',...list.map((b,i)=>{
    money+=b.cost;
    return `${(i+1)*800/steps},${108-96*money/(total.cost||1)}`
  })].join(' ');
  const elapsed=(d.now-start)/(w.end-start);
  return card('本轮累计等价费用',`<div class="pt-trajectory"><svg viewBox="0 0 800 110" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="usage-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#347af4" stop-opacity=".25"/><stop offset="100%" stop-color="#347af4" stop-opacity=".01"/></linearGradient></defs>
    <path d="M0 12H800 M0 60H800 M0 108H800" stroke="var(--pt-edge)" stroke-dasharray="3 5"/>
    <polygon points="${pts} 800,108" fill="url(#usage-fill)"/>
    <polyline points="${pts}" fill="none" stroke="var(--pt-accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <div class="pt-axis"><span>${when(start)}</span><span>${when(d.now)}</span></div>
    </div><p>周期进度 ${pct(elapsed,1)}　额度已用 ${w.used==null?'—':w.used+'%'}　已计价 ${total.rated} 次</p>`,`<strong>${usd(total.cost)}</strong>`);
}
function quota(d){
  return card('账户额度',d.windows.length?d.windows.map(w=>{
    const label=w.label==='Weekly'?'本轮周限额':w.label==='Session'?'5 小时限额':escape(w.label);
    const left=w.used==null?null:Math.min(100,Math.max(0,100-w.used));
    const v=sum(d.rows.filter(x=>x.t>=w.end-w.mins*60000&&x.t<w.end));
    return `<div class="pt-quota"><div class="pt-between"><b>${label}</b><strong>剩余 ${left==null?'—':left+'%'}</strong></div>
    <div class="pt-track"><div style="width:${left??0}%"></div></div><div class="pt-between"><span>${when(w.end)} 重置 · 还剩 ${span(w.end-d.now)}</span><small>${w.live?'账户查询':'日志快照'} · ${when(w.at)}</small></div>
    ${w.mins&&['Weekly','Session'].includes(w.label)?`<div class="pt-summary">本机同周期　${v.n} 次请求　${compact(v.tokens)} Token　<b>${total(v,'cost')}</b> API 等价费用 ${v.n>v.rated?' · '+(v.n-v.rated)+' 条未计价':''}</div>`:''}</div>`
  }).join(''):placeholder('未读到有效的限额窗口，请刷新或打开 Codex 完成一次请求。'),`<small>${escape(d.plan.toUpperCase())}${d.credits!=null?' · 可重置 '+d.credits+' 次':''}</small>`)+
  trajectory(d)+card('历史周限额',d.periods.length?table(['开始','结束','请求','Token','等价费用'],d.periods.map(p=>{
    const v=p.summary??sum(d.rows.filter(x=>x.t>=p.from&&x.t<p.until));return `<tr><td><button class="pt-text" data-key="period" data-val="${p.from}">${when(p.from)}</button></td><td>${when(p.until)}</td><td>${v.n}</td><td>${compact(v.tokens)}</td><td>${total(v,'cost')}</td></tr>`
  })):placeholder('没有找到已结束的周额度记录'));
}
const rateModes={standard:'Standard',fast:'Fast',ultrafast:'Ultrafast',batch:'Batch',flex:'Flex'};
const searchField=(key,value,label)=>`<label class="pt-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.6"/><path d="m16 16 5 5"/></svg><input type="search" aria-label="${label}" placeholder="${label}…" data-search="${key}" value="${escape(value)}"></label>`;
function syncButton(s,offline){
  return offline?'<small>离线快照</small>':`<button class="pt-action" data-sync="1" ${s.syncing?'disabled':''}>${icon('refresh',14)} ${s.syncing?'正在同步…':'拉取官方价格'}</button>`;
}
function bookStatus(d,s){
  const b=d.book;
  return `<span role="status">${s.syncError?'同步失败，已保留上次价格。 ':''}${b.online?'上次同步':'内置官网快照'} ${iso(b.checked)} ${clock(b.checked)} · ${Object.keys(b.rates).length} 个模型${b.transient?' · 仅本次有效':''}</span>`;
}
function prices(d,s,rows,offline){
  const used=new Set(rows.map(v=>canonicalPricingModel(v.m)));
  const a=sum(rows),fees={input:0,cached:0,write:0,output:0};
  let without=0,current=0,matched=0,original=0;
  for(const v of rows){
    const amounts=breakdown(v);
    if(amounts&&v.cost!=null){
      for(const k of Object.keys(fees))fees[k]+=amounts[k];
      without+=v.cost+(v.q[0]-v.q[1])*v.c/1e6;
      const trial=breakdown(v,lookup(v,d.book).q??null);
      if(trial){matched++;current+=trial.cost;original+=v.cost}
    }
  }
  const n=k=>rows.filter(v=>v[k]).length;
  const exclusions=rows.filter(v=>v.cost==null);
  const notes=[['assumed','速度档未记录，按标准价'],['assumedTTL','写入时长未记录，按 30 分钟'],['missingWrites','缓存写入量未知'],['long','长上下文']].filter(([k])=>n(k)).map(([k,t])=>n(k)+' 次'+t);
  const breakdownPanel=card('等价费用构成',`<div class="pt-pay">${[['普通输入',fees.input],['缓存读取',fees.cached],['缓存写入',fees.write],['输出',fees.output]].map(([name,x])=>`<div>${name}<strong>${usd(a.rated?x:null,4)}</strong></div>`).join('')}</div>
    <p>已计价 ${a.rated} / ${a.n} 次${a.n>a.direct?' · 推算 '+(a.n-a.direct)+' 次':''}${notes.length?' · '+notes.join(' · '):''}</p>
    ${exclusions.length?`<p class="pt-red">未计入 ${exclusions.length} 次 · ${[...new Set(exclusions.map(r=>escape(r.m)+' / '+escape(r.tier)))].join('、')}</p>`:''}
    ${s.compare&&matched?`<div class="pt-estimate"><span>现价试算 <small>${matched} 次</small></span><b>${usd(current,4)} <small>${Math.abs(current-original)<.00005?'无差额':(current>original?'+':'−')+usd(Math.abs(current-original),4)}</small></b></div>`:''}`,`<b>${usd(a.rated?a.cost:null,4)}</b>`);
  const fmt=x=>x==null?'—':'$'+Number(x.toFixed(6));
  const list=Object.entries(d.book.rates).filter(([m,t])=>(!s.usedOnly||used.has(m))&&m.includes(s.rateSearch.trim().toLowerCase())&&t[s.priceTier]?.[s.band])
    .sort(([a],[b])=>Number(used.has(b))-Number(used.has(a)));
  const catalog=card('API 单价',`<p>${bookStatus(d,s)}　<button class="pt-text" data-link="price">OpenAI 定价 ↗</button></p>
    <div class="pt-price-tools">${segmented('band',{short:'短上下文',long:'长上下文'},s.band)}${select('priceTier',Object.entries(rateModes),s.priceTier,'速度档')}${searchField('rateSearch',s.rateSearch,'搜索模型')}</div>
    <div class="pt-between pt-rate-label"><small>美元 / 百万 Token · ${list.length} 个模型</small><button class="pt-text" data-toggle="usedOnly">${s.usedOnly?'显示全部模型':'只看用过的模型'}</button></div>
    ${list.length?table(['模型','普通输入','缓存读取','写入 30 分钟','写入 12 小时','输出'],list.map(([model,t])=>{
      const [i,c,o,w,h]=t[s.priceTier][s.band];
      return `<tr><td>${used.has(model)?dot(colors[0])+' ':''}${escape(model)}</td>${[i,c,w,h,o].map(x=>`<td>${fmt(x)}</td>`).join('')}</tr>`
    })):placeholder('该条件下没有可用的单价')}
`,syncButton(s,offline));
  const bar=(name,x,color)=>`<div class="pt-comparison"><span>${name}</span><div class="pt-track"><div style="width:${Math.min(100,100*x/without)}%;background:${color}"></div></div><b>${usd(x)}</b></div>`;
  const saving=without>a.cost?card('缓存价值',bar('全价读取',without,'#777984')+bar('缓存命中',a.cost,'var(--pt-accent)'),`<em>${usd(without-a.cost)} · ${pct(without-a.cost,without)}</em>`):'';
  return breakdownPanel+catalog+saving;
}
const sections=['常规与外观','动效与布局','统计与明细','价格与同步','系统与维护'];
const defaults={
  theme:'dark',seconds:'60',initial:'0',dense:false,sticky:true,motion:true,hints:true,trend:true,
  week:true,heat:true,activity:true,rings:true,projects:true,models:true,threads:true,
  projectLimit:'5',threadLimit:'8',pageSize:'20',precision:'5',defaultGrain:'call',defaultSort:'time',
  compare:true,autoPrice:false,usedOnly:false
};
function preferences(saved){
  const result={...defaults};
  const values={theme:['dark','light','auto'],seconds:['0','30','60','300'],initial:intervals.slice(0,8).map((_,i)=>String(i)),
    projectLimit:['3','5','10','20'],threadLimit:['5','8','15','30'],pageSize:['10','20','50','100'],precision:['2','4','5','6'],
    defaultGrain:['call','turn'],defaultSort:['time','cost','tokens']};
  for(const key of Object.keys(result)){
    if(values[key]?.includes(saved[key])||typeof result[key]==='boolean'&&typeof saved[key]==='boolean')result[key]=saved[key];
  }
  return result;
}
function settings(d,s,offline){
  const a=d.diagnostics,needle=s.search.trim().toLowerCase();
  const toggle=(k,title)=>`<button class="pt-switch" role="switch" aria-label="${title}" aria-checked="${s[k]}" data-toggle="${k}"><i></i></button>`;
  const row=(title,desc,key,control)=>[title,desc,control??toggle(key,title)];
  const pick=(name,desc,k,items)=>row(name,desc,k,select(k,items.map(x=>Array.isArray(x)?x:[x,x]),s[k],name));
  const chart=(label,k)=>row(label,'',k);
  const info=(name,text)=>row(name,'',null,`<span class="pt-value">${text}</span>`);
  const groups=[
    [0,'外观',[
      row('主题','',null,segmented('theme',{dark:'深色',light:'浅色',auto:'跟随系统'},s.theme)),
      row('紧凑排版','减小卡片间距和表格行高，适合在侧栏查看。','dense'),
      row('固定顶部导航','向下滚动时仍可切换页面。','sticky'),
      row('周额度提示','在时间范围旁显示剩余额度和下次重置时间。','week')
    ]],
    [0,'打开与刷新',[
      offline?info('用量数据','本轮离线快照'):pick('默认时间范围','下次打开看板时生效。','initial',intervals.slice(0,8).map((v,i)=>[i,v])),
      !offline&&pick('自动刷新','看板在后台或正在查看请求明细时暂停。','seconds',[[0,'关闭'],[30,'30 秒'],[60,'1 分钟'],[300,'5 分钟']]),
      row('悬停提示','将鼠标停在图表上，查看时段、用量和费用。','hints')
    ]],
    [1,'动效与布局',[
      row('切页动效','跟随系统的「减少动态效果」偏好。','motion'),
      row('趋势线','显示在概览的用量卡片下方。','trend'),
      pick('默认显示项目数','其余项目可以在概览中展开。','projectLimit',[3,5,10,20]),
      pick('会话排行条数','按等价费用从高到低排列。','threadLimit',[5,8,15,30])
    ]],
    [1,'概览内容',[chart('用量热力图','heat'),chart('模型健康时间线','activity'),chart('Token 与费用分布','rings'),
      chart('项目用量统计','projects'),chart('模型数据','models'),chart('会话排行','threads')]],
    [2,'请求事件',[
      pick('默认查看方式','按轮次查看时，同一轮的多次请求合并显示。','defaultGrain',[['call','逐次请求'],['turn','按轮次']]),
      pick('默认排序','','defaultSort',[['time','时间倒序'],['tokens','Token 最多'],['cost','费用最高']]),
      pick('每页显示条数','同时适用于错误与中断列表。','pageSize',[10,20,50,100]),
      pick('单次费用小数位','合计始终使用未舍入的金额。','precision',[2,4,5,6])
    ]],
    [2,'统计口径',[
      info('请求去重','编号优先，同一轮的对应快照只算一次'),
      info('模型正常率','无错误完成轮次 / 已知结果的单模型轮次'),
      info('长上下文','单次输入超过 272,000 Token，含缓存'),
      info('费用','本机模型用量 × 历史 API 单价'),
      info('推理 Token','已包含在输出中')
    ]],
    [3,'价格与同步',[
      row('OpenAI 官方价格',bookStatus(d,s),null,syncButton(s,offline)),
      !offline&&row('每天检查价格','打开看板且距上次同步已满 24 小时时检查。只访问公开价目表，不发送本机用量。','autoPrice'),
      row('显示现价试算','对比同一批请求在新旧单价下的费用。','compare'),
      row('只看用过的模型','在单价表中仅显示当前筛选范围内出现过的模型。','usedOnly'),
      row('单价和费用构成','',null,'<button class="pt-action" data-key="tab" data-val="4">打开价格</button>')
    ]],
    [4,'本机数据',[
      info('上次更新',iso(d.now)+' '+clock(d.now,true)),info('会话文件',a.sessions+' 个，含 '+a.archives+' 个压缩归档'),
      info('合并的请求快照',num(a.mirrors||0)+' 条'),info('其他重复或继承记录',num(a.duplicates-(a.mirrors||0))+' 条'),
      info('无法解析',a.unread+' 个文件 · '+a.malformed+' 行'),
      row('恢复默认设置','只重置看板偏好，保留会话和价目表。',null,s.confirmReset?'<div class="pt-reset"><button data-reset="cancel">取消</button><button class="pt-action" data-reset="yes">确认恢复</button></div>':'<button class="pt-action" data-reset="ask">恢复默认</button>')
    ]],
    [4,'关于',[
      row('Tally 2.2.2','Codex 本地用量看板',null,'<button class="pt-text" data-link="price">OpenAI 定价 ↗</button>'),
      row('开源项目','',null,'<div class="pt-sources"><button data-link="agy">agy-powertools ↗</button><button data-link="capi">codex_usage ↗</button><button data-link="usage">Usage ↗</button></div>')
    ]]
  ];
  const content=groups.map(([i,title,entries])=>{
    if(!needle&&i!==+s.group)return '';
    const items=entries.filter(Boolean).filter(([label,desc])=>!needle||[title,label,desc.replace(/<[^>]*>/g,'')].join(' ').toLowerCase().includes(needle));
    if(!items.length)return '';
    return `<div class="pt-pref-group"><h2>${title}</h2><div class="pt-pref-list">${items.map(([label,desc,control])=>`<div class="pt-pref"><div><b>${label}</b>${desc?`<p>${desc}</p>`:''}</div>${control}</div>`).join('')}</div></div>`;
  }).join('');
  return `<div class="pt-prefbar">${segmented('group',sections,needle?-1:s.group)}${searchField('search',s.search,'搜索设置')}</div>${content||placeholder('没有找到相关设置')}`;
}
const links={agy:'https://github.com/WhiteBr1ck/agy-powertools',price:'https://developers.openai.com/api/docs/pricing/',capi:'https://github.com/capisoft-lib/codex_usage',usage:'https://github.com/nnixaa/codex-usage-plugin'};
// Keep controls, focus and scroll containers in place. Template strings only
// contribute changed attributes/text when data arrives or a filter is applied.
function reconcile(node,next){
  if(node.isEqualNode(next))return;
  if(node.nodeName!==next.nodeName || node.namespaceURI!==next.namespaceURI){
    node.replaceWith(next);return
  }
  if(node.nodeType===3){node.data=next.data;return}
  if(node.nodeType===1){
    const pill=next.classList.contains('pt-pills')&&next.querySelector('[aria-pressed]');
    for(const name of node.getAttributeNames()){
      if(pill&&(name==='style'||name==='data-glide'))continue;
      if(name==='open'&&node.tagName==='DETAILS')continue;
      if(!next.hasAttribute(name))node.removeAttribute(name);
    }
    for(const {name,value} of next.attributes)if(node.getAttribute(name)!==value)node.setAttribute(name,value);
  }
  const children=[...next.childNodes];
  for(const [i,child] of children.entries()){
    if(node.childNodes[i])reconcile(node.childNodes[i],child);
    else node.appendChild(child);
  }
  while(node.childNodes.length>children.length)node.lastChild.remove();
  if(node.tagName==='SELECT'){
    const val=node.querySelector('option[selected]')?.value;
    if(val!=null && node.value!==val)node.value=val;
  }
  if(node.tagName==='INPUT'&&node.value!==node.defaultValue)node.value=node.defaultValue;
}
function patch(target,html){
  const fresh=target.cloneNode(false);
  fresh.innerHTML=html;
  reconcile(target,fresh);
}

// Like agy's native panels, move one background between the selected items.
function indicators(root){
  const metrics=[];
  for(const box of root.querySelectorAll('.pt-pills')){
    const b=box.querySelector('[aria-pressed=true]');
    if(!b){if(box.hasAttribute('data-glide'))box.removeAttribute('data-glide');continue}
    if(b.offsetWidth)metrics.push([box,b.offsetLeft,b.offsetTop,b.offsetWidth,b.offsetHeight]);
  }
  for(const [box,x,y,w,h] of metrics){
    for(const [k,v] of Object.entries({x,y,w,h})){
      const key='--pt-'+k;
      if(box.style.getPropertyValue(key)!==v+'px')box.style.setProperty(key,v+'px')
    }
    if(!box.hasAttribute('data-glide'))box.dataset.glide='';
  }
}

const ghost=(width,height=12)=>`<span class="pt-ghost" style="width:${width};height:${height}px"></span>`;
function skeleton(tab,withPeriod=true){
  const toolbar=!withPeriod?'':`<div class="pt-filter pt-period">${ghost('115px',34)}${ghost('141px')}<span class="pt-week">${ghost('211px')}</span></div>`;
  const rows=n=>`<div class="pt-lines">${Array.from({length:n},()=>`<div class="pt-between">${ghost('23%')}${ghost('34%')}${ghost('18%')}</div>`).join('')}</div>`;
  if(tab!==0)return (tab===3||tab===5?'':toolbar)+card(['','请求事件','错误与中断','账户额度','等价费用构成','显示与刷新'][tab],rows(6))+card(ghost('90px'),rows(4));
  const stat=(label,k,width)=>`<div class="pt-stat"><div class="pt-between">${label}<i>${icon(k==='n'?'requests':k,16)}</i></div>
    <strong>${ghost(width,23)}</strong><div class="pt-desc">${ghost('74%',10)}<br>${ghost('60%',10)}</div><div class="pt-line">${ghost('100%',32)}</div></div>`;
  const ring=`<div class="pt-ringrow"><div class="pt-ring pt-empty-ring"></div>${rows(3)}</div>`;
  return toolbar+`<div class="pt-cards">${stat('请求次数','requests','35%')}${stat('累计 Token','tokens','53%')}${stat('API 等价费用','cost','45%')}</div>`+
    card('用量热力图',`<div class="pt-heat pt-blank-grid" aria-hidden="true">${'<i></i>'.repeat(371)}</div><div class="pt-axis">${ghost('48px',11)}${ghost('48px',11)}${ghost('48px',11)}</div>`,ghost('139px',32))+
    card('模型健康时间线',`<div class="pt-activity">${ghost('76%')}<div class="pt-health">${ghost('100%',16)}</div>${ghost('85%')}</div>`.repeat(2))+
    `<div class="pt-two">${card('Token 分布',ring)}${card('费用分布',ring)}</div>`;
}
const viewCache=new WeakMap();
function requestKey(v){
  return v.items&&v.g?'turn/'+v.id+'/'+v.g:[v.t,v.id,v.g,v.m,v.i,v.o].join('/');
}

export function mount(root,read,back,openLink,offline=null){
  const prefs=offline?.demo?'tally-demo-1':'usage-board-1';
  let saved={};try{saved=JSON.parse(localStorage.getItem(prefs)||'{}')||{}}catch{}
  const s={...preferences(saved),tab:0,projectMetric:'tokens',more:false,slice:null,metric:'tokens',group:'0',search:'',rateSearch:'',
    priceTier:'standard',band:'short',syncError:false,syncing:false,confirmReset:false,
    model:'',project:'',id:'',page:0,expand:-1,start:iso(Date.now()),end:iso(Date.now())};
  s.grain=s.defaultGrain;s.sort=s.defaultSort;
  const save=()=>{try{localStorage.setItem(prefs,JSON.stringify(preferences(s)))}catch{}};
  s.period=offline?'0':s.initial;
  const cache=!offline&&viewCache.get(root);
  let d=offline||(cache&&Date.now()-cache.seen<25000?cache.data:null);
  let busy=false, failure=false, closed=false, last=0, drawnTab=-1, wasLoading=false, transition;
  const ctl=new AbortController(),opts={signal:ctl.signal};
  const system=matchMedia('(prefers-color-scheme: dark)');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const syncTheme=()=>{
    const theme=s.theme==='auto'?(system.matches?'dark':'light'):s.theme;
    document.body.dataset.board=theme;
    root.dataset.theme=theme;
    root.classList.toggle('pt-dense',s.dense);
    root.classList.toggle('pt-unpinned',!s.sticky);
    root.classList.toggle('pt-still',!s.motion);
    root.classList.toggle('pt-no-trend',!s.trend);
  };
  system.addEventListener?.('change',syncTheme,opts);
  syncTheme();
  root.classList.add('pt-shell');
  root.innerHTML=`<header class="pt-heading"><div class="pt-brand">${back?`<button class="pt-return" data-back="1" aria-label="返回用量摘要" title="用量摘要">${icon('left')}</button>`:''}<i>${icon('tally',19)}</i>Tally</div>
    ${segmented('tab',tabs,s.tab)}
    ${offline?(offline.demo?'<small>演示数据</small>':'<small>本地快照</small>'):`<button class="pt-reload" data-refresh="1" aria-label="刷新" title="刷新用量">${icon('refresh')}</button>`}</header>
    <div class="pt-content"></div><div class="pt-warning" role="status" hidden></div>`;
  const content=root.querySelector('.pt-content'),reload=root.querySelector('[data-refresh]'),warning=root.querySelector('.pt-warning');
  const viewport=root.closest('#usage-viewport'),heading=root.querySelector('.pt-heading');
  const observer=new ResizeObserver(()=>{
    indicators(root);
    viewport?.style.setProperty('--heading-height',heading.offsetHeight+'px');
  });
  observer.observe(root);
  observer.observe(heading);
  document.fonts?.ready.then(()=>{if(!closed)indicators(root)});
  const status=()=>{
    if(reload)reload.disabled=busy;
    warning.hidden=!failure;
    warning.textContent=failure?(d?'更新失败，仍显示上次的用量。':'暂时读不到本机用量，请重试。'):'';
  };
  const show=(html,loading=false)=>{
    const changed=drawnTab!==s.tab;
    if(changed){
      root.dataset.tab=String(s.tab);
      for(const b of root.querySelectorAll('.pt-heading [data-key=tab]'))b.setAttribute('aria-pressed',String(+b.dataset.val===s.tab));
      if(drawnTab>=0){
        if(viewport && document.documentElement.hasAttribute('data-windowed'))viewport.scrollTop=0;
        else window.scrollTo(0,0);
      }
    }
    const entering=changed||wasLoading!==loading;
    if(entering){
      transition?.cancel();
      content.innerHTML=html;
      if(!loading&&s.motion&&!reduce.matches)transition=content.animate?.([{opacity:changed && drawnTab>=0 ? .76 : .64},{opacity:1}],{duration:165,easing:'cubic-bezier(.2,.65,.3,1)'});
    }else patch(content,html);
    content.setAttribute('aria-busy',String(loading));
    if(loading)content.setAttribute('aria-label','正在读取用量');
    else content.removeAttribute('aria-label');
    indicators(root);
    drawnTab=s.tab;wasLoading=loading;
  };
  function needsHistory(){
    if(offline||s.tab===3||s.tab===5)return false;
    if(s.period==='7')return true;
    if(s.period==='8')return +new Date(s.start+'T00:00:00')<(d?.from??Date.now()-32*DAY);
    return +s.period>8 && +s.period<(d?.from??Date.now()-32*DAY);
  }
  const draw=()=>{
    if(closed)return;
    syncTheme();
    status();
    if(d&&!d.book)return show(placeholder('请重启客户端以加载新版价格表'));
    if(!d)return failure?show(placeholder('<button class="pt-text" data-refresh="1">重新读取用量</button>')):show(skeleton(s.tab),true);
    if(s.tab===5)return show(settings(d,s,offline));
    if(s.tab===3)return show(quota(d));
    if(s.period==='0'&&!weekly(d)&&d.limitsPending)return show(skeleton(s.tab),true);
    const w=weekly(d);
    const r=range(d,s);
    const [start,end]=r||[0,0];
    const inRange=v=>v.t>=start&&v.t<end&&(!s.slice||![1,2].includes(s.tab)||(v.t>=s.slice[0]&&v.t<s.slice[1]));
    const available=d.rows.filter(inRange),issues=d.issues.filter(inRange);
    const subset=v=>(!s.project||v.p===s.project)&&(!s.model||v.m===s.model)&&(!s.id||v.id===s.id);
    const rows=available.filter(subset),faults=issues.filter(subset);
    const lo=start||Math.min(available.at(-1)?.t??d.now,issues.at(-1)?.t??d.now);
    const hi=Math.max(lo+1,Math.min(end,d.now+1));
    const filter=(k,f,name)=>select(k,[['','全部'+name],...[...new Set([...available,...issues].map(x=>x[f]))].sort().map(x=>[x,x])],s[k],name);
    const times=intervals.map((name,i)=>[i,name]);for(const p of d.periods)times.push([p.from,'历史周期 · '+when(p.from)]);
    const datebar=`<div class="pt-filter pt-period">${offline?'<strong>本轮周限额</strong>':select('period',times,s.period,'时间范围')}
      ${s.period==='8'?`<input type="date" aria-label="开始日期" data-k="start" value="${s.start}"> 至 <input type="date" aria-label="结束日期" data-k="end" value="${s.end}">`:r?`<span>${iso(lo).replaceAll('-','/')} ${clock(lo)} – ${end===d.now+1?'现在':when(end-1)}</span>`:''}
      ${w&&s.week?`<button class="pt-week" data-tip="${w.live?'账户额度':'日志快照'} · ${when(w.at)} · 查看额度" data-key="tab" data-val="3">${dot(w.live?'#48b790':'#9ba4b2')} 周额度剩余 ${w.used==null?'—':Math.max(0,100-w.used)+'%'} <span>${when(w.end)} 重置${w.live?'':' · 快照'}</span></button>`:''}</div>`;
    const filters=()=>`<div class="pt-filter">${s.slice&&[1,2].includes(s.tab)?`<button class="pt-chip" data-unslice="1">${clock(s.slice[0],true)} – ${clock(s.slice[1],true)} ×</button>`:''}${filter('model','m','模型')}${filter('project','p','项目')}${filter('id','id','会话')}
    ${s.model||s.project||s.id?'<button class="pt-text" data-clear="1">清除筛选</button>':''}</div>`;
    let page='';
    if(d.from&&needsHistory()){
      const skeletonPage=skeleton(s.tab,false);
      return show(datebar+(failure?placeholder('<button class="pt-text" data-refresh="1">重新加载历史记录</button>'):skeletonPage),!failure);
    }
    else{
      page=datebar;
      if(!r)page+=placeholder(s.period==='0'?'未获取本轮周限额，请切换「今天」或刷新。':'请选择有效的日期范围');
      else {
        if([1,2].includes(s.tab)||s.model||s.project||s.id)page+=filters();
        if(s.tab===0)page+=overview(d,s,rows,faults,lo,hi);
        if(s.tab===1||s.tab===2)page+=events(s,s.tab===1?rows:faults,s.tab===2);
        if(s.tab===4)page+=prices(d,s,rows,offline);
      }
    }
    show(page);
  };
  let automaticAt=0;
  async function synchronize(){
    if(offline||s.syncing||closed||!d)return;
    s.syncing=true;s.syncError=false;draw();
    try{
      const book=await read({prices:true});
      if(!book?.rates||!book.checked)throw Error('prices');
      if(!closed){d={...d,book};viewCache.set(root,{data:d,seen:Date.now()})}
    }catch{s.syncError=true}
    finally{s.syncing=false;draw()}
  }
  function checkPrices(){
    if(!offline&&s.autoPrice&&d?.book&&Date.now()-d.book.checked>=DAY&&Date.now()-automaticAt>=DAY){
      automaticAt=Date.now();
      setTimeout(()=>{if(s.autoPrice)void synchronize()},0);
    }
  }
  function accept(data){
    if(closed)return;
    if(!last && s.period!=='8')s.start=s.end=iso(data.now);
    if(s.period==='0'&&!weekly(data)&&!data.limitsPending)s.period='1';
    if(d?.book?.checked>data.book?.checked)data.book=d.book;
    d=data;
    checkPrices();
    if(!offline&&cache?.data!==d)viewCache.set(root,{data:d,seen:Date.now()});
    last=Date.now();
  }
  async function finishLimits(data){
    try{
      const meta=await read({limitsOnly:true,version:data.version});
      if(closed||d.version!==data.version)return;
      if(meta.version!==d.version)throw Error("stale");
      const {plan,credits,windows,periods}=meta;
      accept({...d,plan,credits,windows,periods,limitsPending:false});
    }catch{
      if(closed||d.version!==data.version)return;
      accept({...d,limitsPending:false});
    }
    draw();
  }
  async function refresh(force=false){
    if(busy||closed||offline)return;
    busy=true;failure=false;
    if(!d || (d.from&&needsHistory()))draw();
    else status();
    try{
      const all=needsHistory()||d?.from===0;
      const from=all?0:Math.max(0,Date.now()-32*DAY);
      const data=await read({quick:true,force,from});
      if(closed)return;
      if(!data.size||!Array.isArray(data.rows))throw Error('schema');
      // Keep paging bounded; commit a snapshot only after all parts match.
      for(let offset=data.size;offset<data.count&&!closed;offset+=data.size*3){
        const offsets=[offset,offset+data.size,offset+2*data.size].filter(o=>o<data.count);
        const batch=await Promise.all(offsets.map(offset=>read({quick:true,version:data.version,offset,from})));
        for(const next of batch){
          if(next.version!==data.version)throw Error('stale');
          data.rows.push(...next.rows);data.issues.push(...next.issues);
        }
      }
      if(closed)return;
      accept({...data,from});
      if(d.limitsPending)void finishLimits(d);
      if(d.from&&needsHistory())setTimeout(()=>refresh(),0);
    }catch{failure=true}
    finally{busy=false;last=Date.now();draw()}
  }
  function change(k,value){
    if(k==='tab'){
      s.tab=+value;
      if(s.tab!==s.slice?.[2])s.slice=null;
    }else s[k]=value;
    if(k==='period'||k==='start'||k==='end'){s.slice=null;s.project=s.model=s.id='';if(s.tab===3)s.tab=0}
    if(k==='group'){s.search='';s.confirmReset=false}
    if(k==='defaultGrain')s.grain=value;
    if(k==='defaultSort')s.sort=value;
    if(Object.hasOwn(defaults,k)){save();checkPrices()}
    if(['period','start','end','model','project','id','grain','sort','tab'].includes(k)){s.page=0;s.expand=-1}
    if(d?.from&&needsHistory()&&!busy){void refresh();return}
    draw();
  }
  root.addEventListener('input',e=>{
    const field=e.target.dataset.search;
    if(field){s[field]=e.target.value;draw()}
  },opts);
  root.addEventListener('change',e=>{const el=e.target;if(el.dataset.k)change(el.dataset.k,el.value)},opts);
  root.addEventListener('click',e=>{
    const b=e.target.closest('button,[data-key]');if(!b)return;
    const x=b.dataset;
    if(x.sync)return synchronize();
    if(x.toggle){change(x.toggle,!s[x.toggle]);return}
    if(x.reset){
      s.confirmReset=x.reset==='ask';
      if(x.reset==='yes'){
        Object.assign(s,defaults,{group:'0',search:'',rateSearch:'',sort:defaults.defaultSort,grain:defaults.defaultGrain,
          band:'short',priceTier:'standard',metric:'tokens',projectMetric:'tokens',more:false});
        save();
      }
      draw();return
    }
    if(x.refresh)return refresh(true);
    if(x.more){s.more=!s.more;draw();return}
    if(x.from){
      const tab=+(x.timeline||1);
      if(x.timeline)s.model=x.model;
      s.slice=[+x.from,+x.until,tab];s.grain='call';change('tab',tab);return
    }
    if(x.unslice){s.slice=null;change('tab',s.tab);return}
    if(x.back)return back?.();
    if(x.link)return openLink(links[x.link]);
    if(x.page){s.page+=+x.page;s.expand=-1;draw();return}
    if(x.expand!=null){s.expand=s.expand===x.record?-1:x.record;draw();return}
    if(x.clear){s.project=s.model=s.id='';change('id','');return}
    if(x.key==='tab'&&b.closest('.pt-heading')&&+x.val===s.tab)return;
    if(x.key){if(['model','project','id'].includes(x.key)){s.tab=1;s.slice=null} change(x.key,x.val)}
  },opts);
  const tip=document.createElement('div');
  tip.className='pt-tooltip';tip.hidden=true;document.body.appendChild(tip);
  let frame=0,hover=null,x=0,y=0,tw=0,th=0,bounds;
  function hide(){
    if(frame)cancelAnimationFrame(frame);
    frame=0;hover=null;tip.hidden=true;
  }
  function position(){
    frame=0;
    if(!hover?.isConnected||closed)return hide();
    if(tip.hidden||tip.textContent!==hover.dataset.tip){
      tip.textContent=hover.dataset.tip;tip.hidden=false;
      tw=tip.offsetWidth;th=tip.offsetHeight;
      bounds=viewport && document.documentElement.hasAttribute('data-windowed')
        ? viewport.getBoundingClientRect()
        : {left:0,top:0,right:innerWidth,bottom:innerHeight};
    }
    if(bounds.bottom-bounds.top<th+12)return hide();
    const left=Math.max(bounds.left+6,Math.min(bounds.right-tw-6,x+12));
    const top=Math.max(bounds.top+6,Math.min(bounds.bottom-th-6,y<bounds.top+th+18?y+16:y-th-10));
    tip.style.transform=`translate(${left}px,${top}px)`;
  }
  root.addEventListener('pointermove',e=>{
    hover=e.target.closest('[data-tip]');
    if(!s.hints||!hover||e.pointerType==='touch')return hide();
    x=e.clientX;y=e.clientY;
    if(!frame)frame=requestAnimationFrame(position);
  },opts);
  root.addEventListener('pointerleave',hide,opts);
  root.addEventListener('click',hide,opts);
  viewport?.addEventListener('usage-layout',hide,opts);
  window.addEventListener('resize',hide,opts);
  document.addEventListener('scroll',hide,{...opts,capture:true});
  root.addEventListener('keydown',e=>{if(e.target.matches('circle[data-key]')&&['Enter',' '].includes(e.key)){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))}},opts);
  const timer=offline?null:setInterval(()=>{if(!document.hidden)checkPrices();if(+s.seconds&&Date.now()-last>=+s.seconds*1000&&s.expand===-1&&s.page===0&&!document.hidden&&!root.querySelector('input:focus,select:focus'))refresh()},5000);
  if(d){
    accept(d);
    draw();
    if(d.from&&needsHistory())void refresh();
    else if(d.limitsPending&&!offline)void finishLimits(d);
  }else void refresh();
  return ()=>{closed=true;hide();transition?.cancel();observer.disconnect();tip.remove();delete root.dataset.tab;clearInterval(timer);ctl.abort();root.classList.remove('pt-shell','pt-dense','pt-still','pt-unpinned','pt-no-trend');delete root.dataset.theme;delete document.body.dataset.board};
}
