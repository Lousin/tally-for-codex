// Apply or revert only the known Usage 0.3.0 assets. No client patch.
import {homedir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync,renameSync,existsSync,mkdirSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
const restore=process.argv[2]==='restore';
const src=join(dirname(fileURLToPath(import.meta.url)),'build/usage/dist');
const dist=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'plugins/cache/codex-usage/usage/0.3.0/dist');
const backup=join(dist,'original-0.3.0');
const known={'app.html':'cff10e2096dd2eef602885b5fdc9af8870a8edd038284c88540102f94f96fc1e','server.js':'fee361ed7a34d352fc893a4d74a93d206e447c6425f4d4563de02c02d5613b9a'};
Object.assign(known,{
  '../assets/icon.svg':'efda1528b8617d1f24090e390b139e3a0dea0ef021574728803dd5e0e7270ddd',
  '../.codex-plugin/plugin.json':'9d4b790c9f10d6fff7485b12d1871904b5300af96101179b14d7aa8a1872c1f6'
});
const previous={'app.html':'f7f2ceaf3941aa720100cd78c84ea67e64d12428849b58219387844d689f589a','server.js':'66c41580a4abfb170c303bf5808d0f6abd64a0149bf84ada1b90461299ba558a'};
const v2={'app.html':'ac88c339dfbf24a860b831c87c536fcc15bf0f7b33e6815253d03afc7f31beae','server.js':'c9a6fd3b14b4c316d2c1b5fd4d200a6f73ddd00a935194f9b73b4f33075013fb'};
const v21={'app.html':'bec7e7fc829d2d12ef446b5dd826c451b4372f17d75b04ee968d5e47424a75b1','server.js':'58c0a3e02f983f52cf11feae19ec84433230e9c7ebbbf4ffe4df3859e6e46886'};
const v22={'app.html':'6a625a653c281959359b81a8e0717c51067045813f1f6f240fa3e31cc9f65430','server.js':'2bcb2aff6b8ee933f8fc6df76824f30685ee8694f445929725e42d035d2574db'};
const v221={
  'app.html':'201df49591fc7af379e5886fbdcd8913acaff59598472ccff4a10bd0f4e743a5',
  'server.js':'8f7673127012b1c2ff7ba902d4c75f7b4ee10b57c04223e1ed92f7209bdea5ce',
  '../assets/icon.svg':'9dff797737808840b35e065fd5a63d05e503f49aa82f19467221ae3262cac060',
  '../.codex-plugin/plugin.json':'a0af53fcabd9073b8797e2b4571853a75006d88f33eb7df52d0891086c49c60d'
};
const digest=buf=>createHash('sha256').update(buf).digest('hex');
if(!existsSync(dist)||lstatSync(dist).isSymbolicLink())throw Error('未找到可用的 Usage 0.3.0，请检查安装版本。');
const items=Object.entries(known).map(([name,hash])=>{
  const file=join(dist,name),save=join(backup,name.split("/").at(-1)),updated=readFileSync(join(src,name)),prior=readFileSync(file);
  if(lstatSync(file).isSymbolicLink()||![hash,previous[name],v2[name],v21[name],v22[name],v221[name],digest(updated)].includes(digest(prior)))throw Error('检测到其他改动，已停止：'+name);
  if(existsSync(save)&&digest(readFileSync(save))!==hash) throw Error('备份校验失败');
  if(!existsSync(save)&&digest(prior)!==hash)throw Error('原版缺失，请重新安装 Usage 0.3.0');
  return {file,save,prior,updated};
});
mkdirSync(backup,{recursive:true});
for(const a of items)if(!existsSync(a.save))writeFileSync(a.save,a.prior,{flag:'wx'});
function replace(file,buf){
  const tmp=file+'.'+process.pid+'.tmp';
  writeFileSync(tmp,buf,{flag:'wx'});renameSync(tmp,file);
}
const changed=[];
try{
 for(const a of items){
  const bytes=restore?readFileSync(a.save):a.updated;
  if(a.prior.equals(bytes))continue;
  replace(a.file,bytes);changed.push(a);
  if(!readFileSync(a.file).equals(bytes))throw Error('校验失败');
 }
}catch(e){for(const a of changed)replace(a.file,a.prior);throw e}
console.log(restore?'已恢复 Usage 原版':'Tally 安装校验通过','· 请完全退出并重新打开桌面客户端');
