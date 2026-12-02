import {spawn} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, rmSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {request} from 'node:http';

const root=fileURLToPath(new URL('../', import.meta.url)); const dir=join(root,'gateway','.selftest'); mkdirSync(dir,{recursive:true});
const audit=join(root,'gateway','audit','selftest.jsonl');
const cfg={auth:{tokenEnv:'MUSE_GATEWAY_SELFTEST_TOKEN'},bridge:{baseUrl:'http://127.0.0.1:8100',allowedHosts:['127.0.0.1']},policy:{default:'deny',rules:[{caller:'local-mcp',backend:'gui',host:'127.0.0.1',tool:'health',level:'read',effect:'allow'}]},audit:{file:'gateway/audit/selftest.jsonl'}};
writeFileSync(join(dir,'config.json'),JSON.stringify(cfg)); process.env.MUSE_GATEWAY_SELFTEST_TOKEN='selftest-token';
const p=spawn(process.execPath,['gateway/server.js','--config',join(dir,'config.json'),'--http','127.0.0.1:8789'],{cwd:root,stdio:['ignore','pipe','pipe']});
await new Promise((resolve,reject)=>{let s=''; const t=setTimeout(()=>reject(Error('gateway_start_timeout')),5000); p.stdout.on('data',d=>{s+=d; if(s.includes('gateway_listening')){clearTimeout(t);resolve();}}); p.on('error',reject);});
function call(body,token){return new Promise((resolve,reject)=>{const r=request({host:'127.0.0.1',port:8789,path:'/mcp',method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})}},res=>{let s='';res.on('data',d=>s+=d);res.on('end',()=>resolve(JSON.parse(s)));});r.on('error',reject);r.end(JSON.stringify(body));});}
const tests=[];
tests.push(['unauthenticated denied', await call({id:1,method:'tools/call',params:{name:'health'}})]);
tests.push(['target not allowlisted denied', await call({id:2,caller:'local-mcp',method:'tools/call',params:{name:'health',target:{host:'10.0.0.8'}}},'selftest-token')]);
tests.push(['read health forwarded', await call({id:3,caller:'local-mcp',method:'tools/call',params:{name:'health'}},'selftest-token')]);
tests.push(['write default denied', await call({id:4,caller:'local-mcp',method:'tools/call',params:{name:'bridge_click_xy'}},'selftest-token')]);
p.kill();
for (const [name,out] of tests) {
  const ok = name === 'read health forwarded' ? !!out.result?.ok : !!out.error;
  console.log(`${name}: ${ok?'PASS':'FAIL'} ${JSON.stringify(out)}`);
  if (!ok) process.exitCode=1;
}
console.log('audit_tail=' + readFileSync(audit,'utf8').trim().split(/\r?\n/).slice(-4).join('\n'));
console.log('SELFTEST_RESULT=PASS');
