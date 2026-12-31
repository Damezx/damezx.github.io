/* 浏览器内 Python 运行时：在 Pyodide(WASM) 里运行桌面版 core.py 的完整界面与求解器。
 * pygame 由 shim.py 提供「录制型」兼容层：draw_frame 把画面录成指令流，
 * 由 renderer.js 在 Canvas 2D 上重放 —— 网页画面与桌面版 电路模拟系统.py 完全同源。
 */
window.CircuitRuntime = (() => {
  "use strict";
  const PYODIDE_VER = "0.27.5";
  const PYODIDE_BASE = "https://gcore.jsdelivr.net/pyodide/v" + PYODIDE_VER + "/full/";
  /* 固定到具体提交版本，避免 CDN 对 @main 的旧缓存把老旧 shim.py 发回来 */
  const SITE_REV = "82a2721cad4d17659ea1aea705cfa454ab20ab1e";
  const MIRRORS = (typeof location !== "undefined" && /[?&]nocdn=1/.test(location.search || "")) ? [] : [
    "https://gcore.jsdelivr.net/gh/Damezx/damezx.github.io@" + SITE_REV + "/",
    "https://testingcf.jsdelivr.net/gh/Damezx/damezx.github.io@" + SITE_REV + "/"
  ];
  let py = null;
  let fBoot = null, fTick = null, fMeta = null, fEncode = null, fDecode = null;

  /* 优先走 jsDelivr 国内节点，取不到再回落到本站源站的同名文件 */
  async function fetchText(name) {
    const urls = MIRRORS.map((base) => base + name).concat([name]);
    let lastErr = null;
    for (const u of urls) {
      try {
        const r = await fetch(u, { cache: "no-store" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const t = await r.text();
        if (!t || t.length < 200) throw new Error("empty");
        return t;
      } catch (err) { lastErr = err; }
    }
    throw lastErr || new Error("无法加载 " + name);
  }

  async function init(onProgress) {
    const prog = onProgress || (() => {});
    prog("正在启动浏览器 Python 引擎…");
    py = await loadPyodide({ indexURL: PYODIDE_BASE });
    prog("正在装载桌面版绘制层…");
    const shimSrc = await fetchText("shim.py");
    py.FS.writeFile("/shim.py", shimSrc);
    py.runPython([
      "import types, sys",
      "__name__ = 'circuit_core'",
      "__file__ = '/core.py'",
      "_shim_mod = types.ModuleType('circuit_shim')",
      "with open('/shim.py', 'r', encoding='utf-8') as _f:",
      "    _shim_src = _f.read()",
      "exec(compile(_shim_src, 'shim.py', 'exec'), _shim_mod.__dict__)",
    ].join("\n"));
    prog("正在加载完整元件库与求解器…");
    const coreSrc = await fetchText("core.py");
    py.runPython('__name__ = "circuit_core"');
    py.runPython(coreSrc);
    fBoot = py.runPython("_shim_mod.web_boot");
    fTick = py.runPython("_shim_mod.web_tick");
    fMeta = py.runPython("_shim_mod.web_meta");
    fEncode = py.runPython("_shim_mod.web_encode");
    fDecode = py.runPython("_shim_mod.web_decode");
    prog("就绪");
    return true;
  }

  function boot(w, h, code) {
    const metaJson = fBoot(int(w), int(h), String(code || ""));
    return JSON.parse(metaJson);
  }
  function tick(eventsJson, mx, my, mods, now) {
    return fTick(String(eventsJson || ""), int(mx), int(my), int(mods), Number(now));
  }
  function encode() { return String(fEncode()); }
  function decode(code, label) { return !!fDecode(String(code || ""), String(label || "")); }
  function meta() { return JSON.parse(fMeta()); }
  function evalPy(code) { return py.runPython(String(code)); }
  function int(v) { return (v | 0); }

  return { init, boot, tick, encode, decode, meta, evalPy };
})();
