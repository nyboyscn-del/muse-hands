const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const LEVELS = { read: 0, interact: 1, write: 2, 'high-risk': 3 };
const BRIDGE_TIMEOUT_MS = 5000;
const REQUEST_BODY_LIMIT_BYTES = 1024 * 1024;
const REQUEST_READ_TIMEOUT_MS = 5000;
const TOOL_LEVELS = {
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
const SUPPORTED_PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = {name:'muse-hands-gateway', version:'development'};

class GatewayError extends Error {
  constructor(errorClass, message = errorClass) {
    super(message);
    this.name = 'GatewayError';
    this.errorClass = errorClass;
  }
}

class Gateway {
  constructor(cfg, root) {
    this.cfg = cfg; this.root = root; this.busy = Promise.resolve();
    this.auditFile = path.resolve(root, cfg.audit.file);
    fs.mkdirSync(path.dirname(this.auditFile), {recursive:true});
  }
  audit(e) {
    const event = {eventId:id(), timestamp:now(), requester:e.requester || 'unknown',
      target:e.target || {}, backend:e.backend || 'gui', tool:e.tool, level:e.level,
      decision:e.decision, result:e.result || 'not-run', errorClass:e.errorClass || null,
      targetVerification:e.targetVerification || null};
    // Audit failure is observability-only: it must never change the request decision.
    try { fs.appendFileSync(this.auditFile, JSON.stringify(event)+'\n'); }
    catch (err) {
      event.auditWriteFailed = true;
      console.error(`audit_write_failed:${err.code || err.name || 'unknown'}`);
    }
    return event;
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
    const args = req.params?.arguments || req.arguments || {};
    const target = Object.assign({host:targetHost(this.cfg)}, args.target || {}, req.params?.target || req.target || {});
    if (!level) return {ok:false, reason:'unknown_tool', tool, level:null, target};
    if (!this.authenticated(req)) return {ok:false, reason:'unauthenticated', tool, level, target};
    if (!(this.cfg.bridge.allowedHosts || []).includes(target.host)) return {ok:false, reason:'target_not_allowlisted', tool, level, target};
    const rules = this.cfg.policy?.rules || [];
    const allowed = rules.some(r => this.matchRule(r, req.caller || 'local-mcp', tool, level, target));
    if (!allowed) return {ok:false, reason:'policy_denied', tool, level, target};
    return {ok:true, tool, level, target};
  }
  async bridge(req, decision, signal) {
    if (decision.tool === 'health') {
      const u = new URL('/health', this.cfg.bridge.baseUrl);
      const r = await fetch(u); return JSON.parse(await r.text());
    }
    const u = new URL(this.cfg.bridge.rpcPath || '/rpc', this.cfg.bridge.baseUrl);
    const bridgeParams = {...(req.params || {name:decision.tool, arguments:req.arguments||{}})};
    if (bridgeParams.arguments && typeof bridgeParams.arguments === 'object') {
      bridgeParams.arguments = {...bridgeParams.arguments};
      delete bridgeParams.arguments.target;
      delete bridgeParams.arguments.targetContext;
    }
    const body = {jsonrpc:'2.0', id:req.id || id(), method:decision.tool === 'tools/list' ? 'tools/list' : (req.method || 'tools/call'), params:bridgeParams};
    const headers = {'content-type':'application/json'};
    if (this.cfg.bridge.keyFile) headers['X-Bridge-Key'] = fs.readFileSync(path.resolve(this.root, this.cfg.bridge.keyFile), 'utf8').trim();
    const r = await fetch(u, {method:'POST', headers, body:JSON.stringify(body), signal});
    const text = await r.text(); let out; try { out=JSON.parse(text); } catch { out={status:r.status, body:text}; }
    if (!r.ok) throw new Error(`bridge_http_${r.status}: ${text}`);
    if (decision.tool === 'tools/list' && Array.isArray(out?.result?.tools)) {
      out.result.tools = out.result.tools.filter(tool => Object.prototype.hasOwnProperty.call(TOOL_LEVELS, tool.name));
    }
    return out;
  }
  async bridgeWithTimeout(req, decision, timeoutMs=5000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try { return await this.bridge(req, decision, controller.signal); }
    catch (e) {
      if (e instanceof GatewayError) throw e;
      if (e.name === 'AbortError') throw new GatewayError('bridge_timeout');
      if (e.name === 'TypeError' || e.code === 'ECONNREFUSED' || e.code === 'ECONNRESET' || e.code === 'ENOTFOUND') {
        throw new GatewayError('bridge_unavailable');
      }
      throw new GatewayError('bridge_error');
    }
    finally { clearTimeout(timer); }
  }
  windowEntries(value, out=[]) {
    if (!value) return out;
    if (Array.isArray(value)) { for (const item of value) this.windowEntries(item, out); return out; }
    if (typeof value !== 'object') return out;
    for (const key of ['windows','items','entries']) if (Array.isArray(value[key])) this.windowEntries(value[key], out);
    if (value.pid != null || value.processId != null || value.processName != null || value.process != null || value.title != null || value.name != null || value.handle != null || value.ref != null) out.push(value);
    if (value.result && value.result !== value) this.windowEntries(value.result, out);
    if (value.data && value.data !== value) this.windowEntries(value.data, out);
    return out;
  }
  parseWindowText(text) {
    const out=[]; for (const line of String(text||'').split(/\r?\n/)) {
      const m=line.match(/-\s*(\S+):\s*"([^"]*)"\s*\(([^)]*)\)/);
      if (m) out.push({handle:m[1], ref:m[1], title:m[2], processName:m[3]});
    } return out;
  }
  extractWindows(response) {
    const windows=this.windowEntries(response);
    const content=response?.result?.content || response?.content;
    for (const item of Array.isArray(content) ? content : []) {
      if (item && typeof item.text === 'string') windows.push(...this.parseWindowText(item.text));
    }
    if (typeof content === 'string') windows.push(...this.parseWindowText(content));
    return windows;
  }
  valueOf(w, names) {
    for (const name of names) if (w[name] != null) return w[name];
    return undefined;
  }
  async verifyWriteTarget(req, decision) {
    const args=req.params?.arguments || req.arguments || {};
    const c=req.params?.targetContext || req.targetContext || args.targetContext || {};
    const claims={};
    for (const field of ['pid','processName','title']) {
      if (decision.target[field] != null) claims[field]=decision.target[field];
      if (c[field] != null) {
        if (claims[field] != null && String(claims[field])!==String(c[field])) return {ok:false,reason:'target_verify_failed',verifiedTarget:null};
        claims[field]=c[field];
      }
    }
    if (claims.pid == null && claims.title == null) return {ok:false,reason:'target_context_missing_or_stale',verifiedTarget:null};
    const requestedHandles=[args.handle,decision.target.handle,c.handle].filter(v => v != null);
    const requestedRefs=[args.ref,decision.target.ref,c.ref].filter(v => v != null);
    try {
      const list=await this.bridgeWithTimeout({id:req.id,method:'tools/call',params:{name:'windows_list_windows',arguments:{}}},{tool:'windows_list_windows'});
      if (list?.error || list?.result?.isError) throw new Error('windows_list_windows_failed');
      let windows=this.extractWindows(list);
      const candidates=windows.filter(w => {
        const pid=this.valueOf(w,['pid','processId']); const title=this.valueOf(w,['title','name']);
        return (claims.pid != null && pid != null && String(pid)===String(claims.pid)) || (claims.title != null && title != null && String(title)===String(claims.title));
      });
      const matches=candidates.filter(w => {
        const pid=this.valueOf(w,['pid','processId']); const processName=this.valueOf(w,['processName','process']); const title=this.valueOf(w,['title','name']);
        return (claims.pid == null || (pid != null && String(pid)===String(claims.pid))) &&
          (claims.processName == null || (processName != null && String(processName)===String(claims.processName))) &&
          (claims.title == null || (title != null && String(title)===String(claims.title)));
      });
      const selected=requestedHandles.length === 0 && requestedRefs.length === 0 ? matches : matches.filter(w => {
        const liveHandle=this.valueOf(w,['handle','ref']);
        const liveRef=this.valueOf(w,['ref','handle']);
        return requestedHandles.every(requested => liveHandle != null && String(liveHandle)===String(requested)) &&
          requestedRefs.every(requested => liveRef != null && String(liveRef)===String(requested));
      });
      if (selected.length !== 1) return {ok:false,reason:'target_verify_failed',verifiedTarget:{windows:matches,ambiguous:selected.length>1}};
      const hit=selected[0];
      const live={}; for (const field of ['pid','processName','title','handle','ref']) { const v=this.valueOf(hit,[field]); if (v!=null) live[field]=v; }
      return {ok:true,verifiedTarget:live};
    } catch (e) {
      return {ok:false,reason:'target_verify_unavailable',verifiedTarget:{error:e.errorClass || (e.name==='AbortError'?'timeout':e.message)}};
    }
  }
  async handle(req) {
    const d = this.decide(req); const base={requester:req.caller||'local-mcp',target:d.target,backend:'gui',tool:d.tool,level:d.level};
    if (!d.ok) { const a=this.audit({...base,decision:'deny',result:'rejected',errorClass:d.reason}); return {jsonrpc:'2.0',id:req.id||null,error:{code:-32001,message:d.reason,data:{auditEventId:a.eventId}}}; }
    if (LEVELS[d.level] >= LEVELS.write) {
      const verification=await this.verifyWriteTarget(req,d); d.targetVerification=verification.verifiedTarget;
      if (!verification.ok) { const a=this.audit({...base,decision:'deny',result:'rejected',errorClass:verification.reason,targetVerification:verification.verifiedTarget}); return {jsonrpc:'2.0',id:req.id||null,error:{code:-32001,message:verification.reason,data:{auditEventId:a.eventId}}}; }
    }
    const start=this.audit({...base,decision:'allow',result:'accepted',targetVerification:d.targetVerification});
    let forwarded=req;
    if (d.targetVerification) {
      const args=req.params?.arguments || req.arguments || {};
      const bound={...args};
      for (const field of ['handle','ref']) {
        if (Object.prototype.hasOwnProperty.call(bound,field)) {
          const live=d.targetVerification[field] ?? d.targetVerification.handle ?? d.targetVerification.ref;
          if (live != null) bound[field]=live;
        }
      }
      forwarded={...req,params:{...(req.params || {name:d.tool}),arguments:bound}};
    }
    const operation = this.busy.then(() => this.bridgeWithTimeout(forwarded, d, BRIDGE_TIMEOUT_MS));
    // Keep the queue tail resolved even when this operation fails; otherwise one
    // rejected bridge call permanently rejects every later request.
    this.busy = operation.catch(() => undefined);
    let result; try {
      result=await operation;
      this.audit({...base,decision:'allow',result:'success',targetVerification:d.targetVerification});
      const responseResult = result?.jsonrpc === '2.0' && Object.prototype.hasOwnProperty.call(result,'result') ? result.result : result;
      return {jsonrpc:'2.0',id:req.id||null,result:responseResult};
    }
    catch(e) {
      const errorClass=e.errorClass || 'bridge_error';
      const code={bridge_timeout:-32003,bridge_unavailable:-32004}[errorClass] || -32002;
      this.audit({...base,decision:'allow',result:'error',errorClass,targetVerification:d.targetVerification});
      return {jsonrpc:'2.0',id:req.id||null,error:{code,message:errorClass,data:{auditEventId:start.eventId}}};
    }
  }

  denied(req, tool, reason='unauthenticated') {
    const target={host:targetHost(this.cfg)};
    const a=this.audit({requester:req.caller||'local-mcp',target,backend:'gui',tool,level:'read',decision:'deny',result:'rejected',errorClass:reason});
    return {jsonrpc:'2.0',id:req.id??null,error:{code:-32001,message:reason,data:{auditEventId:a.eventId}}};
  }

  async dispatch(req) {
    const method=req.method;
    if (typeof method === 'string' && method.startsWith('notifications/')) return null;
    if (method === 'initialize') {
      if (!this.authenticated(req)) return this.denied(req,'initialize');
      const requested=req.params?.protocolVersion;
      return {jsonrpc:'2.0',id:req.id??null,result:{
        protocolVersion: requested === SUPPORTED_PROTOCOL_VERSION ? requested : SUPPORTED_PROTOCOL_VERSION,
        capabilities:{tools:{}}, serverInfo:SERVER_INFO
      }};
    }
    if (method === 'ping') {
      if (!this.authenticated(req)) return this.denied(req,'ping');
      return {jsonrpc:'2.0',id:req.id??null,result:{}};
    }
    if (method === 'tools/list') {
      if (!this.authenticated(req)) return this.denied(req,'tools/list');
      return this.handle({...req,params:{...(req.params||{}),name:'tools/list'}});
    }
    if (method === 'tools/call') return this.handle(req);
    return {jsonrpc:'2.0',id:req.id??null,error:{code:-32601,message:'method not found'}};
  }
}

async function main() {
  const args=process.argv.slice(2); const ci=args.indexOf('--config'); const cfgFile=ci>=0?args[ci+1]:path.join(__dirname,'config.local.json');
  const cfg=loadConfig(cfgFile); const gw=new Gateway(cfg, path.resolve(__dirname,'..'));
  const respond=(res,out)=>{if (res.writableEnded) return; if (out===null) {res.writeHead(202);res.end();return;} res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(out));};
  const handle=async(req,res)=>{
    let raw=''; let size=0; let settled=false;
    const finish=(out)=>{if (settled) return; settled=true; respond(res,out);};
    const timer=setTimeout(()=>{req.resume(); finish({jsonrpc:'2.0',id:null,error:{code:-32006,message:'request_timeout'}});},REQUEST_READ_TIMEOUT_MS);
    req.on('data',c=>{
      if (settled) return;
      size += c.length;
      if (size > REQUEST_BODY_LIMIT_BYTES) {
        clearTimeout(timer); finish({jsonrpc:'2.0',id:null,error:{code:-32005,message:'request_too_large'}});
        req.resume(); return;
      }
      raw += c;
    });
    req.on('error',()=>{clearTimeout(timer); finish({jsonrpc:'2.0',id:null,error:{code:-32603,message:'request_body_error'}});});
    req.on('end',async()=>{
      clearTimeout(timer); if (settled) return;
      let body;
      try { body=JSON.parse(raw||'{}'); }
      catch { finish({jsonrpc:'2.0',id:null,error:{code:-32700,message:'parse error'}}); return; }
      try { body.headers=req.headers; finish(await gw.dispatch(body)); }
      catch (e) { console.error(`gateway_internal_error:${e.name || 'Error'}`); finish({jsonrpc:'2.0',id:body?.id ?? null,error:{code:-32603,message:'internal error'}}); }
    });
  };
  if (args.includes('--stdio')) { const rl=require('readline').createInterface({input:process.stdin}); for await (const line of rl) { try { const out=await gw.dispatch(JSON.parse(line)); if (out!==null) console.log(JSON.stringify(out)); } catch(e) { console.error(`gateway_internal_error:${e.name || 'Error'}`); console.log(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32603,message:'internal error'}})); } } return; }
  const at=args.indexOf('--http'); const addr=at>=0?args[at+1]:'127.0.0.1:8787'; const [host,port]=addr.split(':');
  http.createServer((req,res)=>req.method==='POST'&&req.url==='/mcp'?handle(req,res):(res.writeHead(404),res.end())).listen(Number(port),host,()=>console.log(`gateway_listening=${host}:${port}`));
}
main().catch(e=>{console.error(e.stack);process.exit(1);});
