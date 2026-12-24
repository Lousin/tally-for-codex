import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {resolve} from 'node:path';
const client=new Client({name:'timer',version:'1.0.0'});
const start=performance.now();
await client.connect(new StdioClientTransport({command:process.execPath,args:['dist/server.js'],cwd:resolve(process.argv[2]||'build/usage')}));
console.log('connect',Math.round(performance.now()-start));
try{
 for(const name of ['usage.panel','usage.metrics','usage.panel','usage.metrics']){
    const t=performance.now();
    const res=await client.callTool({name,arguments:name==='usage.metrics'?{from:Date.now()-32*86400000,...(process.argv[3]?{quick:true}:{})}:{}});
    console.log(name,Math.round(performance.now()-t),'ms', res.isError?'error':res.structuredContent.count??'ok');
 }
}finally{await client.close()}
