// A fixed, synthetic week. No session reader, account lookup or network call.
import { writeFile } from 'node:fs/promises';
import book from '../src/official.json' with { type: 'json' };
import { lookup, breakdown } from '../src/valuation.js';
import { snapshotHtml } from './snapshot-html.mjs';
import { overviewSvg } from './overview-svg.mjs';

const start = Date.UTC(2026, 11, 23, 12);
const hour = 3600000, now = start + 120*hour;
const rows = [], issues = [];
let seed = 872;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2**32;
}
const models = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra'];
const projects = ['Atlas', 'Northwind', 'Quartz'];
for (let turn = 0; turn < 64; turn++) {
  const session = Math.floor(random()*9);
  const m = models[turn%5 < 2 ? 0 : turn%5 < 4 ? 1 : 2];
  const t = start + Math.floor((Math.floor(turn/13)*24 + 2 + 14*random())*hour);
  const status = turn === 22 ? 'retried' : turn === 36 ? 'aborted' : 'ok';
  const base = {t, m, p:projects[session%3], id:'demo-0'+session, g:'turn-'+turn, status};
  if (status !== 'ok') issues.push({...base,kind:status === 'retried' ? 'stream_error' : 'turn_aborted'});
  const n = 2+Math.floor(random()*7);
  for (let j = 0; j < n; j++) {
    const i = 3500+Math.floor(random()*48000)+1400*j;
    const c = Math.floor(i * (0.45+random()*0.52)/128)*128;
    const o = Math.floor(150 + random()*1550);
    const r = Math.floor(o * random()*0.5);
    const row = {...base,t:t+j*18000,i,c,o,r,w:0,direct:true,tier:'standard'};
    Object.assign(row,lookup(row,book));
    row.cost = breakdown(row).cost;
    rows.push(row);
  }
}
const recent = (a,b)=>b.t-a.t;
const data = {
  demo:true, now, plan:'Demo', rows:rows.sort(recent), issues:issues.sort(recent),
  diagnostics:{sessions:9,archives:0,duplicates:0,mirrors:0,unread:0,malformed:0},
  windows:[{label:'Weekly',mins:10080,end:start+168*hour,at:now,used:38,live:false}],
  book:{...book,checked:book.at}, periods:[]
};
await writeFile('docs/demo.html',await snapshotHtml(data));
await writeFile('docs/images/overview.svg',overviewSvg(data,start,models));
console.log('Created offline demo and overview from',rows.length,'synthetic requests.');
