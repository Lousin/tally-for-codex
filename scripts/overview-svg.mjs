import {sum} from '../src/app/board.js';

// Static README illustration. Use the same generated data as the offline demo.
export function overviewSvg({rows,now,windows,issues},start,models){
  const a=sum(rows), blue='#569aff', white='#f5f7fa', dim='#9fa8b8';
  const money=n=>'$'+n.toFixed(2);
  const short=n=>n>=1e6?(n/1e6).toFixed(2)+'M':n>=1e3?(n/1e3).toFixed(1)+'K':n;
  const percent=n=>(n*100).toFixed(1)+'%';
  const list=(length,fn)=>Array.from({length},(_,i)=>fn(i)).join('');
  const box=(x,y,w,h,r=14,fill='#14161c',stroke='#282b34')=>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`;
  const text=(x,y,label,size=14,color=dim,weight=450,align='start')=>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${align}" fill="${color}">${label}</text>`;
  function bins(n){
    const sets=Array.from({length:n},()=>[]);
    for(const row of rows)sets[Math.floor((row.t-start)/(now-start)*n)].push(row);
    return sets.map(sum);
  }
  function spark(k){
    const values=bins(38).map(b=>b[k]),max=Math.max(...values);
    const d=values.map((v,i)=>`${i*260/37},${159-34*v/max}`).join(' ');
    return `<polygon fill="url(#area)" points="0,159 ${d} 260,159"/><polyline points="${d}" stroke="${blue}" stroke-width="2.2" fill="none" stroke-linejoin="round"/>`;
  }
  function stat(index,label,k,value,first,second){
    return `<g transform="translate(${50+313*index},159)">${box(0,0,298,178)}
      ${text(19,32,label,15,'#bcc4d1',520)}${text(19,76,value,34,white,660)}
      ${text(19,105,first,14)}${text(276,105,second,14,'#8ec8ac',510,'end')}
      <g transform="translate(19,0)">${spark(k)}</g></g>`;
  }
  const heat=bins(371).map(b=>b.tokens),peak=Math.max(...heat);
  const heatmap=list(371,i=>{
    const v=heat[i],level=v?Math.ceil(4*v/peak):0;
    return box(64+17*Math.floor(i/7),403+17*(i%7),13,13,3,['#262a33','#1b3c75','#2456a3','#347bf5','#72adff'][level],'none');
  });
  const legend=['#548eea','#e3ad57','#4aba97'];
  function ring(x,title,k,fmt){
    let pos=0;
    return `<g transform="translate(${x},584)">${box(0,0,454,202)}
      ${text(20,33,title,16,white,600)}
      ${text(92,128,fmt(a[k]),19,white,660,'middle')}
      ${list(models.length,i=>{
        const model=models[i],z=sum(rows.filter(v=>v.m===model))[k],p=z/a[k];
        const arc=`<circle cx="92" cy="121" r="57" fill="none" stroke="${legend[i]}" stroke-width="10" pathLength="100" stroke-dasharray="${p*100-0.7} 100" stroke-dashoffset="${-pos}" transform="rotate(-90 92 121)"/>`;
        pos+=p*100;
        const y=87+i*39;
        return arc+box(184,y-10,10,10,5,legend[i],'none')+
          text(203,y,model.replace('gpt-','GPT-').replace(/-([a-z])/g,(_,l)=>' '+l.toUpperCase()),14,white)+
          text(369,y,fmt(z),14,white,520,'end')+text(434,y,percent(p),13,dim,460,'end');
      })}
    </g>`;
  }
  const tabs=['概览','请求事件','错误事件','额度','价格','设置'];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="834" viewBox="0 0 1024 834" font-family="Inter, -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif">
    <title>Tally for Codex · 示例数据 · Usage overview</title>
    <defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${blue}" stop-opacity=".28"/><stop offset="1" stop-color="${blue}" stop-opacity=".01"/></linearGradient></defs>
    ${box(1,1,1022,832,25,'#0a0c10','#252b36')}
    ${box(50,36,40,40,11,'#162748','#1c335f')}
    <path d="M61 49v14m6-16v18m6-18v18m6-16v14M58 61l24-10" fill="none" stroke="${blue}" stroke-width="2.4" stroke-linecap="round"/>
    ${text(103,65,'Tally',27,white,700)}
    ${box(457,36,517,40,20,'#0d0f14')}${box(461,40,70,32,16,'#252933','none')}
    ${tabs.map((v,i)=>text([496,591,696,778,856,933][i],62,v,15,i?'#c3c9d1':white,540,'middle')).join('')}
    ${box(50,103,151,36,18,'#171921')}${text(66,126,'本轮周限额',14,white,530)}
    <path d="M173 118l5 5 5-5" stroke="#d5d8e1" stroke-width="1.7" fill="none"/>
    ${text(219,126,'12/23  –  12/28    ·    演示数据',14)}
    ${box(828,116,9,9,5,'#58d3a1','none')}${text(971,126,'周额度剩余  '+(100-windows[0].used)+'%',15,white,530,'end')}
    ${stat(0,'请求次数','n',a.n,issues.length+' 条异常与中断',a.direct+' 条明细')}
    ${stat(1,'累计 Token','tokens',short(a.tokens),short(a.o)+' 输出','缓存命中 '+percent(a.c/a.i))}
    ${stat(2,'API 等价费用','cost',money(a.cost),'单次均价 '+money(a.cost/a.n),'USD')}
    ${box(50,353,924,215)}${text(68,384,'用量热力图',16,white,600)}
    ${text(942,384,'Token     /     请求     /     费用',14,'#aab7cd',510,'end')}
    ${heatmap}
    ${list(6,i=>text([64,242,422,601,781,960][i],548,'12/'+(23+i),13,dim,440,i===5?'end':i===0?'start':'middle'))}
    ${ring(50,'Token 分布','tokens',short)}${ring(520,'费用分布','cost',money)}
  </svg>\n`;
}
