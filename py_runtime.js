/* 浏览器内 Python 运行时：完整加载桌面版 core.py（13154 个元件 + 原版 MNA 求解器）
 * 零服务器：Pyodide(WASM) 在浏览器里直接跑原版 Python 核心。
 */
window.CircuitRuntime = (() => {
  "use strict";
  const PYODIDE_VER = "0.27.5";
  const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v" + PYODIDE_VER + "/full/";
  let py = null, catalog = null, kindSet = new Set(), catSet = new Set();
  const pinCache = new Map();

  const SHIM = `
import sys, types, os
from unittest.mock import MagicMock
_pg = MagicMock()
def _make_rect(*a, **kw):
    class _R:
        def __init__(self, *args):
            if len(args) == 1 and hasattr(args[0], 'x'):
                r = args[0]; self.x, self.y, self.w, self.h = r.x, r.y, r.w, r.h
            elif len(args) == 4:
                self.x, self.y, self.w, self.h = args
            else:
                self.x = self.y = self.w = self.h = 0
        @property
        def width(self): return self.w
        @property
        def height(self): return self.h
        @property
        def left(self): return self.x
        @property
        def top(self): return self.y
        @property
        def right(self): return self.x + self.w
        @property
        def bottom(self): return self.y + self.h
        @property
        def center(self): return (self.x + self.w // 2, self.y + self.h // 2)
        @property
        def topleft(self): return (self.x, self.y)
        def __getitem__(self, k):
            return [self.x, self.y, self.w, self.h][k] if isinstance(k, int) else getattr(self, k)
    return _R(*a)
_pg.Rect = _make_rect
sys.modules["pygame"] = _pg
for _m in ("font", "draw", "image", "display", "event", "mouse", "key", "time",
           "transform", "mixer", "locals", "joystick", "gfxdraw", "mask", "math"):
    sys.modules["pygame." + _m] = getattr(_pg, _m)
__file__ = "/core.py"
__name__ = "circuit_core"
`;

  const BRIDGE = `
import json
_WEB_CATALOG = [
    {"cat": c["name"], "items": [
        {"kind": it["kind"], "name": it["name"], "value": it.get("value", 0),
         "unit": it.get("unit", ""), "vmin": it.get("vmin"), "vmax": it.get("vmax"),
         "step": it.get("step"),
         "extra": {k: v for k, v in it.items()
                   if k not in ("kind", "name", "value", "unit", "vmin", "vmax", "step", "desc")}}
        for it in c["items"]]}
    for c in CATALOG
]
_WEB_MEM = {}
_WEB_KINDS = {}
for _c in _WEB_CATALOG:
    for _it in _c["items"]:
        _WEB_KINDS.setdefault(_it["kind"], _it)

def _web_pins(c):
    n = pin_count(c)
    return [list(pin_offset(c, i)) for i in range(n)]

def _web_solve(comps_json, wires_json, dt):
    try:
        comps = json.loads(comps_json)
        wires = json.loads(wires_json)
        r, info = solve_circuit(comps, wires, dt, _WEB_MEM)
        if r is None:
            return json.dumps({"ok": False, "info": str(info)}, ensure_ascii=False)
        msg = info.get("msg", "") if isinstance(info, dict) else str(info)
        short = bool(info.get("short", False)) if isinstance(info, dict) else False
        return json.dumps({"ok": True, "info": msg, "short": short,
                           "results": {str(k): v for k, v in r.items()}}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"ok": False, "info": str(e)}, ensure_ascii=False)

def _web_reset_mem():
    _WEB_MEM.clear()

def _web_fmt(v, unit):
    return fmt_value(v, unit) + (" " + unit if unit else "")
`;

  async function init(onProgress) {
    const prog = onProgress || (() => {});
    prog("正在启动浏览器 Python 引擎…");
    py = await loadPyodide({ indexURL: PYODIDE_BASE });
    prog("正在加载数值计算库…");
    await py.loadPackage("numpy");
    py.runPython(SHIM);
    prog("正在加载完整元件库与求解器…");
    const resp = await fetch("core.py");
    const code = await resp.text();
    py.runPython(code);
    py.runPython(BRIDGE);
    catalog = JSON.parse(py.runPython("json.dumps(_WEB_CATALOG, ensure_ascii=False)"));
    kindSet = new Set(JSON.parse(py.runPython("json.dumps(sorted(list(_WEB_KINDS.keys())))")));
    catSet = new Set(catalog.map(c => c.cat));
    prog("就绪");
    return catalog;
  }

  function getCatalog() { return catalog; }
  function kindInfo(kind) { return JSON.parse(py.runPython("json.dumps(_WEB_KINDS.get(" + JSON.stringify(kind) + "), ensure_ascii=False)")); }
  function allKindSets() {
    // 从原版常量集合直接取分类归属，保证与桌面版一致
    const names = ["SOURCE_KINDS", "DIODE_KINDS", "RESISTOR_KINDS", "CAPACITOR_KINDS",
                   "DISPLAY_KINDS", "TUBE_KINDS", "SWITCH_FAMILY", "MECH_KINDS", "FAN_KINDS"];
    const out = {};
    for (const nm of names) {
      const js = py.runPython("json.dumps(sorted(list(" + nm + "))) if '" + nm + "' in globals() else '[]'");
      out[nm] = new Set(JSON.parse(js));
    }
    return out;
  }
  function pinOffsets(c) {
    const key = c.kind + "|" + (c.rot || 0) + "|" +
                JSON.stringify([c.pins, c.model, c.type, c.variant, c.value, c.width, c.height]);
    if (pinCache.has(key)) return pinCache.get(key);
    const arr = JSON.parse(py.runPython("_web_pins(" + JSON.stringify(c) + ")"));
    pinCache.set(key, arr);
    return arr;
  }
  function pinPos(c, i) {
    const o = pinOffsets(c)[i] || [0, 0];
    const a = ((c.rot || 0) * Math.PI) / 180;
    return [c.x + o[0] * Math.cos(a) - o[1] * Math.sin(a),
            c.y + o[0] * Math.sin(a) + o[1] * Math.cos(a)];
  }
  function pinCount(c) { return pinOffsets(c).length; }
  function solve(comps, wires, dt) {
    const raw = py.runPython("_web_solve(" + JSON.stringify(JSON.stringify(comps)) + ", " +
                             JSON.stringify(JSON.stringify(wires)) + ", " +
                             (dt ? String(dt) : "None") + ")");
    const d = JSON.parse(raw);
    if (d.ok) {
      const arr = new Array(comps.length);
      for (let i = 0; i < comps.length; i++) arr[i] = d.results[String(i)] || null;
      d.results = arr;
    }
    return d;
  }
  function resetMem() { py.runPython("_web_reset_mem()"); }
  function fmt(v, unit) { return py.runPython("_web_fmt(" + Number(v) + ", " + JSON.stringify(unit || "") + ")"); }

  return { init, getCatalog, kindInfo, allKindSets, pinOffsets, pinPos, pinCount, solve, resetMem, fmt };
})();
