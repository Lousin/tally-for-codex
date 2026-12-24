// One entry point for a fresh local marketplace or an existing Usage 0.3.0.
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=dirname(fileURLToPath(import.meta.url));
const home=process.env.CODEX_HOME || join(homedir(),'.codex');
const market='tally-for-codex', id='usage@'+market, original='usage@codex-usage';
const remove=process.argv[2]==='--remove';
const run=(exe,args)=>execFileSync(exe,args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024,timeout:90000});
const files=['.codex-plugin/plugin.json','.mcp.json','dist/app.html','dist/server.js','assets/icon.svg'];
const source=join(root,'build','usage');
function codexPath(){
  for(const bin of ['codex','/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex','/Applications/Codex.app/Contents/Resources/codex']){
    try{run(bin,['plugin','list','--help']);return bin}catch{}
  }
  throw Error('找不到支持插件的 Codex CLI。请先安装或更新桌面端。');
}

function setup(){
  const [major,minor]=process.versions.node.split('.').map(Number);
  if(process.platform!=='darwin')throw Error('当前安装器只支持 macOS。');
  if(major<22 || major===22 && minor<15)throw Error('需要 Node.js 22.15 或更新版本。');
  if(process.argv.length>(remove?3:2))throw Error('用法：node setup.mjs [--remove]');
  for(const file of files)if(!existsSync(join(source,file)))throw Error('缺少预构建文件 '+file+'，请获取完整仓库。');
  const bin=codexPath();
  const cli=(...args)=>JSON.parse(run(bin,['plugin',...args,'--json']));
  const plugins=()=>cli('list').installed;
  const installed=plugins();
  const current=installed.find(x=>x.pluginId===id);
  const legacy=installed.find(x=>x.pluginId===original);
  const conflict=installed.find(x=>x.name==='usage' && ![id,original].includes(x.pluginId));
  if(conflict||current&&legacy)throw Error('检测到多个或其他来源的 Usage 插件，未更改。');
  if(legacy){
    if(legacy.version!=='0.3.0'||(!remove&&!legacy.enabled))throw Error('需要已启用的 Usage 0.3.0。未替换其他版本。');
    const target=join(home,'plugins','cache','codex-usage','usage','0.3.0');
    if(remove&&!existsSync(join(target,'dist','original-0.3.0')))throw Error('没有可恢复的原版备份。');
    execFileSync(process.execPath,['install.mjs',...(remove?['restore']:[])],{cwd:root,stdio:'inherit'});
    return;
  }
  const registered=cli('marketplace','list').marketplaces.find(x=>x.name===market);
  if(registered && (!existsSync(registered.root)||realpathSync(registered.root)!==realpathSync(root)))
    throw Error('该插件市场已从其他目录注册，请在原目录运行。');
  if(remove){
    if(current)run(bin,['plugin','remove',id]);
    if(registered)run(bin,['plugin','marketplace','remove',market]);
    if(plugins().some(x=>x.pluginId===id))throw Error('插件仍在已安装列表中。');
    console.log('Tally 已卸载。请重新打开桌面客户端。');
    return;
  }
  const {marketplaceName,alreadyAdded}=cli('marketplace','add',root);
  if(marketplaceName!==market)throw Error('插件市场名称不匹配。');
  try{
    const result=cli('add',id);
    const match=plugins().find(x=>x.pluginId===id);
    if(result.pluginId!==id || !match?.enabled)throw Error('未确认 Tally 已启用。');
    for(const file of files){
      if(!readFileSync(join(result.installedPath,file)).equals(readFileSync(join(source,file))))
        throw Error('安装后文件不一致：'+file);
    }
  }catch(error){
    if(!current && !registered && alreadyAdded===false){
      try{
        if(plugins().some(x=>x.pluginId===id))run(bin,['plugin','remove',id]);
        run(bin,['plugin','marketplace','remove',market]);
      }catch{console.error('未能自动撤回新注册的市场，请运行 node setup.mjs --remove。')}
    }
    throw error;
  }
  console.log('Tally 已启用，5 个文件校验通过。请保留此目录，完全退出并重开桌面端，选择「更多 → Tally」。');
}
try{setup()}catch(error){
  console.error(error.stderr?.toString().trim()||error.message);
  process.exitCode=1;
}
