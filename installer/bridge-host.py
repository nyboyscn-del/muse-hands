import json, os, subprocess, threading, time, queue
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT=os.path.dirname(os.path.abspath(__file__)); EXE=os.path.join(ROOT,'FlaUI.Mcp.exe'); KEY=os.path.join(ROOT,'bridge.key')
PORT=int(os.environ.get('MUSE_BRIDGE_PORT','18110'))
lock=threading.Lock(); seq=0; proc=None; ready=False; backend_version=None; replies=queue.Queue()

def send(method,params=None,timeout=90):
 global seq
 with lock:
  seq+=1; rid=seq; proc.stdin.write((json.dumps({'jsonrpc':'2.0','id':rid,'method':method,'params':params or {}})+'\n').encode()); proc.stdin.flush(); end=time.time()+timeout
  while time.time()<end:
   try: msg=replies.get(timeout=max(0.1,end-time.time()))
   except queue.Empty: break
   if msg.get('id')==rid: return msg
 raise RuntimeError('bridge_rpc_timeout')

def start():
 global proc,ready,backend_version
 err=open(os.path.join(ROOT,'bridge.stderr.log'),'ab'); proc=subprocess.Popen([EXE],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=err,creationflags=0x08000000)
 def reader():
  for line in iter(proc.stdout.readline,b''):
   try: replies.put(json.loads(line.decode(errors='replace')))
   except Exception: pass
 threading.Thread(target=reader,daemon=True).start()
 init=send('initialize',{'protocolVersion':'2024-11-05','capabilities':{},'clientInfo':{'name':'muse-p3-host','version':'1.0'}},30); backend_version=((init.get('result') or {}).get('serverInfo') or {}).get('version')
 if not backend_version: raise RuntimeError('backend_version_missing_from_initialize')
 proc.stdin.write(b'{"jsonrpc":"2.0","method":"notifications/initialized"}\n'); proc.stdin.flush(); ready=True

class H(BaseHTTPRequestHandler):
 def log_message(self,*args): pass
 def do_GET(self):
  if self.path!='/health': self.send_error(404); return
  self.send_response(200); self.send_header('content-type','application/json'); self.end_headers(); self.wfile.write(json.dumps({'ok':True,'ready':ready,'version':backend_version,'pid':proc.pid if proc else None}).encode())
 def do_POST(self):
  if self.path!='/rpc': self.send_error(404); return
  expected=open(KEY,encoding='utf-8').read().strip() if os.path.exists(KEY) else ''
  if not expected or self.headers.get('X-Bridge-Key','')!=expected:
   self.send_response(401); self.end_headers(); self.wfile.write(b'{"error":"unauthorized"}'); return
  try:
   body=json.loads(self.rfile.read(int(self.headers.get('content-length','0')) or 0)); method=body.get('method','tools/call'); out=send(method,body.get('params') or {})
   raw=json.dumps(out).encode(); self.send_response(200); self.send_header('content-type','application/json'); self.end_headers(); self.wfile.write(raw)
  except Exception as e:
   self.send_response(502); self.end_headers(); self.wfile.write(json.dumps({'error':str(e)}).encode())

if __name__=='__main__': start(); ThreadingHTTPServer(('127.0.0.1',PORT),H).serve_forever()
