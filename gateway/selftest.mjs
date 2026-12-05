import {spawn} from 'node:child_process';
import {createServer, request} from 'node:http';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../', import.meta.url));
const probeRoot=join(root,'.p3-accept','fix-c7-probe'); mkdirSync(probeRoot,{recursive:true});
const dir=mkdtempSync(join(probeRoot,'selftest-'));
const configFile=join(dir,'config.json'); const audit=join(dir,'selftest.jsonl');
let bridgeServer; let gateway;
let failures=0;
function listen(server){return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port));});}
function close(server){return server ? new Promise(resolve=>server.close(()=>resolve())) : Promise.resolve();}
function call(port,body,token){return new Promise((resolve,reject)=>{const r=request({host:'127.0.0.1',port,path:'/mcp',method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})}},res=>{let s='';res.setEncoding('utf8');res.on('data',d=>s+=d);res.on('end',()=>{try{resolve(JSON.parse(s));}catch(e){reject(Error(`invalid_gateway_json:${e.message}`));}});});r.setTimeout(6000,()=>r.destroy(Error('gateway_request_timeout')));r.on('error',reject);r.end(JSON.stringify(body));});}
try {
  bridgeServer=createServer((req,res)=>{
    if(req.method==='GET' && req.url==='/health'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,ready:true,version:'isolated-selftest'}));return;}
    res.writeHead(404);res.end();
  });
  const bridgePort=await listen(bridgeServer);
  const gatewayPort=await new Promise((resolve,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port));});});
  const cfg={auth:{tokenEnv:'MUSE_GATEWAY_SELFTEST_TOKEN'},bridge:{baseUrl:`http://127.0.0.1:${bridgePort}`,allowedHosts:['127.0.0.1']},policy:{default:'deny',rules:[{caller:'local-mcp',backend:'gui',host:'127.0.0.1',tool:'health',level:'read',effect:'allow'}]},audit:{file:audit}};
  writeFileSync(configFile,JSON.stringify(cfg)); process.env.MUSE_GATEWAY_SELFTEST_TOKEN='selftest-token';
  gateway=spawn(process.execPath,['gateway/server.js','--config',configFile,'--http',`127.0.0.1:${gatewayPort}`],{cwd:root,stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{let s=''; const t=setTimeout(()=>reject(Error('gateway_start_timeout')),5000); gateway.stdout.on('data',d=>{s+=d;if(s.includes('gateway_listening')){clearTimeout(t);resolve();}});gateway.stderr.on('data',d=>process.stderr.write(d));gateway.on('error',reject);gateway.on('exit',code=>{if(code!==null)reject(Error(`gateway_exit_${code}`));});});
  if(process.env.MUSE_SELFTEST_STOP_GATEWAY==='1') gateway.kill();
  const tests=[
    ['unauthenticated denied',{id:1,method:'tools/call',params:{name:'health'}},undefined,(out)=>out.error?.code===-32001&&out.error?.message==='unauthenticated'],
    ['target not allowlisted denied',{id:2,caller:'local-mcp',method:'tools/call',params:{name:'health',target:{host:'10.0.0.8'}}},'selftest-token',(out)=>out.error?.code===-32001&&out.error?.message==='target_not_allowlisted'],
    ['read health forwarded',{id:3,caller:'local-mcp',method:'tools/call',params:{name:'health'}},'selftest-token',(out)=>out.result?.ok===true],
    ['write default denied',{id:4,caller:'local-mcp',method:'tools/call',params:{name:'windows_click'}},'selftest-token',(out)=>out.error?.code===-32001&&out.error?.message==='policy_denied']
  ];
  for(const [name,body,token,check] of tests){try{const out=await call(gatewayPort,body,token);const ok=check(out);console.log(`${name}: ${ok?'PASS':'FAIL'} ${JSON.stringify(out)}`);if(!ok)failures++;}catch(e){console.log(`${name}: FAIL CONNECTION_FAILURE: ${e.message}`);failures++;}}
  console.log('audit_tail='+(existsSync(audit)?readFileSync(audit,'utf8').trim().split(/\r?\n/).slice(-4).join('\n'):'UNAVAILABLE_CONNECTION_FAILURE'));
}catch(e){console.log(`selftest: FAIL CONNECTION_FAILURE: ${e.message}`);failures++;}
finally {
  if(gateway && !gateway.killed) gateway.kill();
  await close(bridgeServer);
  rmSync(dir,{recursive:true,force:true});
}
if(failures){console.log('SELFTEST_RESULT=FAIL');process.exitCode=1;}else console.log('SELFTEST_RESULT=PASS');
