const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const LEVELS = { read: 0, interact: 1, write: 2, 'high-risk': 3 };
const TOOL_LEVELS = {
  bridge_windows:'read', bridge_activate_window:'interact', bridge_find_elements:'read',
  bridge_open:'write', bridge_paste:'write', bridge_screenshot_compact:'read', bridge_click_xy:'write',
  windows_launch:'write', windows_snapshot:'read', windows_click:'write', windows_type:'write',
  windows_fill:'write', windows_get_text:'read', windows_send_keys:'write', windows_screenshot:'read',
  windows_list_windows:'read', windows_focus:'interact', windows_close:'high-risk', windows_batch:'high-risk'
};

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function loadConfig(file) { return readJson(file); }
function now() { return new Date().toISOString(); }
function id() { return crypto.randomUUID(); }
function levelFor(tool) { return tool === 'health' || tool === 'tools/list' ? 'read' : TOOL_LEVELS[tool]; }
function targetHost(cfg) { return new URL(cfg.bridge.baseUrl).hostname; }

class Gateway {
  constructor(cfg, root) {
    this.cfg = cfg; this.root = root; this.busy = Promise.resolve();
    this.auditFile = path.resolve(root, cfg.audit.file);
    fs.mkdirSync(path.dirname(this.auditFile), {recursive:true});
  }
  audit(e) {
    const event = {eventId:id(), timestamp:now(), requester:e.requester || 'unknown',
      target:e.target || {}, backend:e.backend || 'gui', tool:e.tool, level:e.level,
      decision:e.decision, result:e.result || 'not-run', errorClass:e.errorClass || null};
    fs.appendFileSync(this.auditFile, JSON.stringify(event)+'\n'); return event;
  }
  authenticated(req) {
    const expected = process.env[this.cfg.auth.tokenEnv || 'MUSE_GATEWAY_TOKEN'];
    const got = req.auth || (req.headers && String(req.headers.authorization||'').replace(/^Bearer\s+/i,''));
    const a=Buffer.from(String(expected||'')); const b=Buffer.from(String(got||''));
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a,b);
  }
  matchRule(rule, caller, tool, level, target) {
    return (!rule.caller || rule.caller === caller) && (!rule.backend || rule.backend === 'gui') &&
      (!rule.tool || rule.tool === tool) && (!rule.level || rule.level === level) &&
      (!rule.host || rule.host === target.host) && rule.effect === 'allow';
  }
  decide(req) {
    const tool = req.params?.name || req.tool; const level = levelFor(tool);
    const target = Object.assign({host:targetHost(this.cfg)}, req.params?.target || req.target || {});
    if (!level) return {ok:false, reason:'unknown_tool', tool, level:null, target};
    if (!this.authenticated(req)) return {ok:false, reason:'unauthenticated', tool, level, target};
    if (!(this.cfg.bridge.allowedHosts || []).includes(target.host)) return {ok:false, reason:'target_not_allowlisted', tool, level, target};
    const rules = this.cfg.policy?.rules || [];
    const allowed = rules.some(r => this.matchRule(r, req.caller || 'local-mcp', tool, level, target));
    if (!allowed) return {ok:false, reason:'policy_denied', tool, level, target};
    if (LEVELS[level] >= LEVELS.write) {
      const c = req.params?.targetContext || req.targetContext;
      if (!c || c.source !== 'bridge' || !c.processName || !c.pid || !c.title || !c.controlRefFresh) return {ok:false, reason:'target_context_missing_or_stale', tool, level, target};
      if ((target.pid && String(target.pid)!==String(c.pid)) || (target.processName && target.processName!==c.processName) || (target.title && target.title!==c.title)) return {ok:false, reason:'target_context_mismatch', tool, level, target};
    }
    return {ok:true, tool, level, target};
  }
  async bridge(req, decision) {
    if (decision.tool === 'health') {
      const u = new URL('/health', this.cfg.bridge.baseUrl);
      const r = await fetch(u); return JSON.parse(await r.text());
    }
    const u = new URL(this.cfg.bridge.rpcPath || '/rpc', this.cfg.bridge.baseUrl);
    const body = {jsonrpc:'2.0', id:req.id || id(), method:decision.tool === 'tools/list' ? 'tools/list' : (req.method || 'tools/call'), params:req.params || {name:decision.tool, arguments:req.arguments||{}}};
    const headers = {'content-type':'application/json'};
    if (this.cfg.bridge.keyFile) headers['X-Bridge-Key'] = fs.readFileSync(path.resolve(this.root, this.cfg.bridge.keyFile), 'utf8').trim();
    const r = await fetch(u, {method:'POST', headers, body:JSON.stringify(body)});
    const text = await r.text(); let out; try { out=JSON.parse(text); } catch { out={status:r.status, body:text}; }
    if (!r.ok) throw new Error(`bridge_http_${r.status}: ${text}`); return out;
  }
  async handle(req) {
    const d = this.decide(req); const base={requester:req.caller||'local-mcp',target:d.target,backend:'gui',tool:d.tool,level:d.level};
    if (!d.ok) { const a=this.audit({...base,decision:'deny',result:'rejected',errorClass:d.reason}); return {jsonrpc:'2.0',id:req.id||null,error:{code:-32001,message:d.reason,data:{auditEventId:a.eventId}}}; }
    const start=this.audit({...base,decision:'allow',result:'accepted'});
    let result; try { this.busy=this.busy.then(()=>this.bridge(req,d)); result=await this.busy; this.audit({...base,decision:'allow',result:'success'}); return {jsonrpc:'2.0',id:req.id||null,result}; }
    catch(e) { this.audit({...base,decision:'allow',result:'error',errorClass:'bridge_error'}); return {jsonrpc:'2.0',id:req.id||null,error:{code:-32002,message:e.message,data:{auditEventId:start.eventId}}}; }
  }
}

async function main() {
  const args=process.argv.slice(2); const ci=args.indexOf('--config'); const cfgFile=ci>=0?args[ci+1]:path.join(__dirname,'config.local.json');
  const cfg=loadConfig(cfgFile); const gw=new Gateway(cfg, path.resolve(__dirname,'..'));
  const respond=(res,out)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(out));};
  const handle=async(req,res)=>{let raw=''; req.on('data',c=>raw+=c); req.on('end',async()=>{try {const body=JSON.parse(raw||'{}'); body.headers=req.headers; respond(res,await gw.handle(body));} catch(e){respond(res,{jsonrpc:'2.0',id:null,error:{code:-32700,message:e.message}});}});};
  if (args.includes('--stdio')) { const rl=require('readline').createInterface({input:process.stdin}); for await (const line of rl) { try { console.log(JSON.stringify(await gw.handle(JSON.parse(line)))); } catch(e) { console.log(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32603,message:e.message}})); } } return; }
  const at=args.indexOf('--http'); const addr=at>=0?args[at+1]:'127.0.0.1:8787'; const [host,port]=addr.split(':');
  http.createServer((req,res)=>req.method==='POST'&&req.url==='/mcp'?handle(req,res):(res.writeHead(404),res.end())).listen(Number(port),host,()=>console.log(`gateway_listening=${host}:${port}`));
}
main().catch(e=>{console.error(e.stack);process.exit(1);});
