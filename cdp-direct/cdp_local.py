# cdp_local.py - local CDP driver for yswpc01 cabins (runs ON the PC)
# Usage:
#   python cdp_local.py targets <port>
#   python cdp_local.py eval <port> <url_substr> <js_file>
#   python cdp_local.py shot <port> <url_substr> <out_png>
#   python cdp_local.py task <task_json>   (task: {"port":9240,"match":"...","steps":[...]})
import sys, json, time, urllib.request

def http_json(port, path):
    with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=15) as r:
        txt = r.read().decode("utf-8")
        try:
            return json.loads(txt)
        except Exception:
            return {"raw": txt}

def list_targets(port):
    return [t for t in http_json(port, "/json/list") if t.get("type") == "page"]

def pick_target(port, substr):
    ts = list_targets(port)
    for t in ts:
        if substr in t.get("url", ""):
            return t
    return ts[0] if ts else None

class CDP:
    def __init__(self, ws_url):
        import websocket
        self.ws = websocket.create_connection(ws_url, timeout=30)
        self.i = 0
    def call(self, method, **params):
        self.i += 1
        mid = self.i
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})
    def evaluate(self, expr):
        r = self.call("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        res = r.get("result", {})
        if r.get("exceptionDetails"):
            raise RuntimeError(str(r["exceptionDetails"])[:300])
        return res.get("value")
    def close(self):
        try: self.ws.close()
        except Exception: pass

def cmd_targets(port):
    out = [{"title": t.get("title", ""), "url": t.get("url", "")} for t in list_targets(port)]
    print(json.dumps({"ok": True, "count": len(out), "targets": out}, ensure_ascii=False))

def cmd_eval(port, substr, js_file):
    t = pick_target(port, substr)
    if not t: print(json.dumps({"ok": False, "error": "no target"})); return
    expr = open(js_file, encoding="utf-8").read()
    c = CDP(t["webSocketDebuggerUrl"])
    t0 = time.time()
    v = c.evaluate(expr)
    ms = int((time.time() - t0) * 1000)
    c.close()
    print(json.dumps({"ok": True, "ms": ms, "url": t.get("url", ""), "value": v}, ensure_ascii=False))

def cmd_shot(port, substr, out_png):
    t = pick_target(port, substr)
    if not t: print(json.dumps({"ok": False, "error": "no target"})); return
    c = CDP(t["webSocketDebuggerUrl"])
    c.call("Page.enable")
    c.call("Page.bringToFront")
    r = c.call("Page.captureScreenshot", format="png")
    import base64, hashlib
    data = base64.b64decode(r["data"])
    open(out_png, "wb").write(data)
    c.close()
    print(json.dumps({"ok": True, "path": out_png, "bytes": len(data),
                      "sha256": hashlib.sha256(data).hexdigest()}, ensure_ascii=False))

def cmd_task(task_file):
    task = json.load(open(task_file, encoding="utf-8"))
    port, substr = task["port"], task.get("match", "")
    t = pick_target(port, substr)
    if not t: print(json.dumps({"ok": False, "error": "no target"})); return
    c = CDP(t["webSocketDebuggerUrl"])
    results = []
    for step in task["steps"]:
        t0 = time.time()
        try:
            if step["op"] == "eval":
                v = c.evaluate(step["js"]); results.append({"op": "eval", "ok": True, "value": v})
            elif step["op"] == "shot":
                c.call("Page.enable")
                c.call("Page.bringToFront")
                r = c.call("Page.captureScreenshot", format="png")
                import base64, hashlib
                data = base64.b64decode(r["data"])
                open(step["out"], "wb").write(data)
                results.append({"op": "shot", "ok": True, "bytes": len(data),
                                "sha256": hashlib.sha256(data).hexdigest()})
            elif step["op"] == "sleep":
                time.sleep(step.get("sec", 1)); results.append({"op": "sleep", "ok": True})
        except Exception as e:
            results.append({"op": step.get("op"), "ok": False, "error": str(e)[:300]})
        results[-1]["ms"] = int((time.time() - t0) * 1000)
    c.close()
    out = {"ok": all(r.get("ok") for r in results), "url": t.get("url", ""), "results": results}
    if task.get("result_file"):
        json.dump(out, open(task["result_file"], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False))

def cmd_formtest(port, html_path):
    import urllib.parse
    url = "file:///" + html_path.replace("\\", "/")
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/json/new?{urllib.parse.urlencode({'url': url})}", method="PUT")
    with urllib.request.urlopen(req, timeout=15) as r:
        tgt = json.loads(r.read().decode("utf-8"))
    c = CDP(tgt["webSocketDebuggerUrl"])
    c.call("Page.enable")
    c.call("Page.navigate", url=url)
    for _ in range(20):
        st = c.evaluate("document.readyState + '|' + !!document.querySelector('#in')")
        if st == "complete|true":
            break
        time.sleep(0.5)
    c.evaluate("document.querySelector('#in').focus()")
    c.call("Input.insertText", text="hello-direct-drive")
    c.evaluate("document.querySelector('#btn').click()")
    v = c.evaluate("document.querySelector('#out').textContent")
    c.close()
    http_json(port, f"/json/close/{tgt['id']}")
    print(json.dumps({"ok": True, "out": v}, ensure_ascii=False))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "targets": cmd_targets(int(a[1]))
    elif a[0] == "eval": cmd_eval(int(a[1]), a[2], a[3])
    elif a[0] == "shot": cmd_shot(int(a[1]), a[2], a[3])
    elif a[0] == "task": cmd_task(a[1])
    elif a[0] == "formtest": cmd_formtest(int(a[1]), a[2])
    else: print(json.dumps({"ok": False, "error": "unknown cmd"}))
