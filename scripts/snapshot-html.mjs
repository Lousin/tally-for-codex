import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

export async function snapshotHtml(data) {
const css=await readFile('src/app/board.css','utf8');
const bundle=await build({stdin:{contents:`import {mount} from './src/app/board.js';
  const d=JSON.parse(document.getElementById("local").textContent);
  mount(document.querySelector("main"),null,null,url=>window.open(url,'_blank','noopener,noreferrer'),d);
  `,resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',target:'es2022'});
return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>Tally · ${data.demo ? '交互演示' : '本轮周限额快照'}</title>
<style>*{box-sizing:border-box}body{background:#09090b;margin:0}${css}
.pt-filter select[data-k=period], .pt-setting:has(select[data-k=initial]){display:none}

</style></head><body><main></main><script id="local" type="application/json">${JSON.stringify(data).replaceAll('<','\\u003c')}</script>
<script>${bundle.outputFiles[0].text.replaceAll('</script','<\\/script')}</script></body></html>`;
}
