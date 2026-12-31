/* 电路建模模拟器 · 网页版引导：
 * 用 Pyodide 跑桌面版 core.py 的完整界面（draw_frame），renderer.js 把指令流画到 Canvas。
 * 键盘/鼠标事件转成 pygame 事件交给桌面版 handle_event，电路压缩在网址 # 后面。
 */
(function () {
  "use strict";
  window.__errs = window.__errs || [];
  window.addEventListener("error", function (e) {
    window.__errs.push(String(e.message || e) + " @" + (e.filename || "") + ":" + (e.lineno || 0));
  });
  window.addEventListener("unhandledrejection", function (e) {
    window.__errs.push("rejection: " + String((e.reason && e.reason.stack) || e.reason));
  });
  var LOGIC_W = 1280, LOGIC_H = 800;
  var canvas = document.getElementById("screen");
  var ime = document.getElementById("ime");
  var loadTxt = document.getElementById("loadtxt");
  var errBox = document.getElementById("err");
  var loading = document.getElementById("loading");

  var rt = window.CircuitRuntime;
  window.__rt = rt;

  /* ---- 系统「另存为 / 打开」对话框（File System Access API，Chrome / Edge） ----
   * 网页不能直接调 Win32，但 Chrome 允许弹出真正的 Windows 系统文件对话框。
   * Python 侧 shim.py 的 _web_fs_call("save"|"open") 调到这里，结果再用
   * CircuitRuntime.evalPy 回调到 shim.web_file_cb / web_file_open。 */
  var FS = {
    lastHandle: null,
    supported: function () {
      return !!(window.isSecureContext && window.showSaveFilePicker && window.showOpenFilePicker);
    },
    callPy: function (code) {
      try {
        window.CircuitRuntime.evalPy(code);
      } catch (e) {
        window.__errs.push("FS.callPy: " + e);
      }
    },
    q: function (s) { return JSON.stringify(String(s == null ? "" : s)); },
    save: async function (name, content) {
      var fileName = String(name || "电路存档.circuit");
      try {
        var w = null;
        if (FS.lastHandle) {
          try {
            var p = await FS.lastHandle.queryPermission({ mode: "readwrite" });
            if (p === "prompt") p = await FS.lastHandle.requestPermission({ mode: "readwrite" });
            if (p === "granted") w = await FS.lastHandle.createWritable();
          } catch (e1) { w = null; }
        }
        if (!w) {
          var h = await window.showSaveFilePicker({
            suggestedName: fileName,
            types: [{ description: "电路存档 (.circuit)", accept: { "application/json": [".circuit", ".json"] } }]
          });
          FS.lastHandle = h;
          w = await h.createWritable();
        }
        await w.write(String(content));
        await w.close();
        FS.callPy("_shim_mod.web_file_cb('saved', " + FS.q(FS.lastHandle.name) + ")");
      } catch (err) {
        if (err && err.name === "AbortError") {
          FS.callPy("_shim_mod.web_file_cb('canceled', '')");
        } else if (err && (err.name === "NotAllowedError" || err.name === "SecurityError")) {
          FS.callPy("_shim_mod.web_file_cb('unavailable', '')");
        } else {
          FS.callPy("_shim_mod.web_file_cb('failed', " + FS.q((err && err.message) || String(err)) + ")");
        }
      }
    },
    open: async function () {
      try {
        var arr = await window.showOpenFilePicker({
          multiple: false,
          types: [{ description: "电路存档 (.circuit)", accept: { "application/json": [".circuit", ".json"] } }]
        });
        var f = await arr[0].getFile();
        var text = await f.text();
        FS.lastHandle = arr[0];   /* 记住这份文件：之后再点「保存」直接覆盖它，不再弹框 */
        FS.callPy("_shim_mod.web_file_open(" + FS.q(text) + ", " + FS.q(f.name) + ")");
      } catch (err) {
        if (err && err.name === "AbortError") {
          FS.callPy("_shim_mod.web_file_cb('canceled_open', '')");
        } else if (err && (err.name === "NotAllowedError" || err.name === "SecurityError")) {
          FS.callPy("_shim_mod.web_file_cb('unavailable_open', '')");
        } else {
          FS.callPy("_shim_mod.web_file_cb('failed_open', " + FS.q((err && err.message) || String(err)) + ")");
        }
      }
    }
  };
  window.CircuitFS = FS;
  var meta = null;
  var queue = [];
  var mouseX = 0, mouseY = 0;
  var curMods = 0;
  var running = false;
  var lastTickAt = 0;
  var lastEncodeAt = 0, lastEncode = "";
  var logicalW = LOGIC_W, logicalH = LOGIC_H;
  var cssW = 0, cssH = 0;

  function showErr(err) {
    if (errBox) errBox.textContent = String(err && err.stack ? err.stack : err);
    if (loading) loading.style.display = "flex";
  }

  function fit() {
    var vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
    var s = Math.min(vw / logicalW, vh / logicalH);
    if (!(s > 0)) s = 1;
    var w = Math.max(1, Math.floor(logicalW * s)), h = Math.max(1, Math.floor(logicalH * s));
    if (w !== cssW || h !== cssH) {
      cssW = w; cssH = h;
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
    }
  }

  function toLogic(clientX, clientY) {
    var r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return [0, 0];
    var x = Math.round((clientX - r.left) / r.width * logicalW);
    var y = Math.round((clientY - r.top) / r.height * logicalH);
    if (x < 0) x = 0;
    if (y < 0) y = 0;
    if (x > logicalW - 1) x = logicalW - 1;
    if (y > logicalH - 1) y = logicalH - 1;
    return [x, y];
  }

  function push(d) { queue.push(d); }

  function btnOf(e) { return e.button === 0 ? 1 : (e.button === 2 ? 3 : 2); }

  function modsOf(e) {
    var m = 0;
    if (!meta) return 0;
    if (e.shiftKey) m |= meta.mods.shift;
    if (e.ctrlKey || e.metaKey) m |= meta.mods.ctrl;
    if (e.altKey) m |= meta.mods.alt;
    return m;
  }

  function keyName(e) {
    var k = e.key || "";
    if (e.code === "NumpadEnter") return "kp_enter";
    if (k.length === 1) {
      var lk = k.toLowerCase();
      if (lk >= "a" && lk <= "z") return lk;
      if (lk >= "0" && lk <= "9") return lk;
      if (k === " ") return "space";
      var sp = { "/": "slash", ".": "period", ",": "comma", "-": "minus", "=": "equals",
                 ";": "semicolon", "[": "leftbracket", "]": "rightbracket", "\\": "backslash",
                 "'": "quote", "`": "backquote" };
      return sp[k] || "";
    }
    var m = { "Enter": "return", "Backspace": "backspace", "Tab": "tab", "Escape": "escape",
              "Delete": "delete", "ArrowLeft": "left", "ArrowRight": "right", "ArrowUp": "up",
              "ArrowDown": "down", "Home": "home", "End": "end", "PageUp": "pageup",
              "PageDown": "pagedown", "Insert": "insert" };
    if (m[k]) return m[k];
    if (/^F([1-9]|1[0-2])$/.test(k)) return k.toLowerCase();
    return "";
  }

  function bindEvents() {
    canvas.addEventListener("mousedown", function (e) {
      e.preventDefault();
      try { ime.focus({ preventScroll: true }); } catch (x) { }
      var p = toLogic(e.clientX, e.clientY);
      mouseX = p[0]; mouseY = p[1];
      curMods = modsOf(e);
      push({ t: "md", x: p[0], y: p[1], b: btnOf(e) });
    });

    window.addEventListener("mouseup", function (e) {
      var p = toLogic(e.clientX, e.clientY);
      push({ t: "mu", x: p[0], y: p[1], b: btnOf(e) });
    });

    window.addEventListener("mousemove", function (e) {
      var p = toLogic(e.clientX, e.clientY);
      var rx = p[0] - mouseX, ry = p[1] - mouseY;
      mouseX = p[0]; mouseY = p[1];
      push({ t: "mm", x: p[0], y: p[1], rx: rx, ry: ry,
             bs: [(e.buttons & 1) ? 1 : 0, (e.buttons & 4) ? 1 : 0, (e.buttons & 2) ? 1 : 0] });
    });

    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    canvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      var dy = e.deltaY < 0 ? 1 : (e.deltaY > 0 ? -1 : 0);
      if (dy) push({ t: "wh", y: dy, x: 0 });
    }, { passive: false });

    window.addEventListener("keydown", function (e) {
      if (e.isComposing || e.keyCode === 229) return;   /* 输入法组合期间交给输入法 */
      var name = keyName(e);
      if (!name) return;
      e.preventDefault();
      curMods = modsOf(e);
      if (e.repeat) return;                             /* pygame 默认不重复 KEYDOWN */
      push({ t: "kd", k: name, mod: curMods, u: (e.key.length === 1 ? e.key : "") });
      if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        push({ t: "ti", text: e.key });
      }
    }, true);

    window.addEventListener("keyup", function (e) {
      var name = keyName(e);
      if (!name) return;
      e.preventDefault();
      curMods = modsOf(e);
      push({ t: "ku", k: name, mod: curMods });
    }, true);

    var composing = false;
    ime.addEventListener("compositionstart", function () { composing = true; });
    ime.addEventListener("compositionupdate", function () { composing = true; });
    ime.addEventListener("compositionend", function (e) {
      composing = false;
      if (e.data) push({ t: "ti", text: e.data });
      ime.value = "";
    });
    ime.addEventListener("input", function () {
      if (!composing) ime.value = "";
    });

    window.addEventListener("resize", fit);

    window.addEventListener("hashchange", function () {
      var code = String(location.hash || "").replace(/^#/, "");
      if (!code || code === lastEncode) return;
      try { rt.decode(code, ""); } catch (e) { }
      lastEncode = code;
      lastEncodeAt = performance.now();
    });
  }

  function syncUrl(now) {
    if (now - lastEncodeAt < 700) return;
    lastEncodeAt = now;
    var code;
    try { code = rt.encode(); } catch (e) { return; }
    if (code && code !== lastEncode) {
      lastEncode = code;
      try { history.replaceState(null, "", "#" + code); } catch (e) { }
    }
  }

  function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    var now = performance.now();
    if (now - lastTickAt < 33) return;
    lastTickAt = now;
    var evJson = queue.length ? JSON.stringify(queue) : "";
    queue.length = 0;
    var out;
    try {
      out = rt.tick(evJson, mouseX, mouseY, curMods, now / 1000);
    } catch (err) {
      running = false;
      showErr(err);
      return;
    }
    var d = JSON.parse(out);
    if (d.e) window.__tickErr = d.e;
    if (d.w !== logicalW || d.h !== logicalH) {
      logicalW = d.w; logicalH = d.h;
      fit();
    }
    window.CircuitRenderer.render(canvas, d.c, d.w, d.h);
    window.__frames++;
    syncUrl(now);
  }

  function start() {
    var hash = String(location.hash || "").replace(/^#/, "");
    meta = rt.boot(LOGIC_W, LOGIC_H, hash);
    lastEncode = hash;
    lastEncodeAt = performance.now() + 500;
    fit();
    bindEvents();
    loading.style.display = "none";
    running = true;
    window.__ready = true;
    window.__frames = 0;
    try { ime.focus({ preventScroll: true }); } catch (e) { }
    requestAnimationFrame(frame);
  }

  rt.init(function (msg) { if (loadTxt) loadTxt.textContent = msg; })
    .then(start)
    .catch(function (err) {
      if (loadTxt) loadTxt.textContent = "加载失败";
      showErr(err);
    });
})();
