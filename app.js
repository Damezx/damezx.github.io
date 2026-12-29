/* 电路建模模拟器 · 纯前端完整版界面
 * 元件库、引脚定义、MNA 求解器全部来自浏览器内运行的原版 core.py（Pyodide），
 * 13154 个元件与桌面版一致；界面仅负责 Canvas 绘制与交互。
 */
(() => {
  "use strict";
  const R = window.CircuitRuntime;
  const W = 960, H = 600, SIM_DT = 2e-5;
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");
  const stage = document.getElementById("stage");
  const listBox = document.getElementById("list");
  const catSel = document.getElementById("catSel");
  const searchBox = document.getElementById("search");
  const infoBox = document.getElementById("info");
  const statusEl = document.getElementById("status");
  const fileIn = document.getElementById("file");

  let CATALOG = [], KS = {}, ALL_ITEMS = [], curCat = "", curQuery = "";
  let comps = [], wires = [], results = [], info = "";
  let sel = -1, ghost = null, drag = null, wireDrag = null, hoverPin = null;
  let undoStack = [], simTime = 0, lastT = performance.now(), dirty = true, animT = 0;
  let dragPos = null, lastMouse = null, downInfo = null;

  function tip(t) {
    const m = document.getElementById("msg");
    m.textContent = t; m.classList.add("show");
    clearTimeout(tip._t); tip._t = setTimeout(() => m.classList.remove("show"), 2200);
  }
  function snapshot() {
    undoStack.push({ comps: JSON.parse(JSON.stringify(comps)), wires: JSON.stringify(wires) });
    if (undoStack.length > 60) undoStack.shift();
  }
  function nextId() {
    let i = 1;
    while (comps.some(c => c.id === "c" + i)) i++;
    return "c" + i;
  }
  function makeComp(item, x, y) {
    const c = { id: nextId(), kind: item.kind, name: item.name, x, y, rot: 0 };
    if (item.value !== undefined) c.value = item.value;
    if (item.unit) c.unit = item.unit;
    if (item.extra) Object.assign(c, item.extra);
    return c;
  }

  // ---------- URL 压缩（与桌面版 zlib + base64url 互通）----------
  function b64u(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64u(str) {
    const b = atob(str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - str.length % 4) % 4));
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  async function encodeUrl() {
    const payload = { c: comps, w: wires.map(w => ({ a: w.a, b: w.b })), l: 1 };
    const raw = new TextEncoder().encode(JSON.stringify(payload));
    const buf = await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
    return b64u(new Uint8Array(buf));
  }
  async function decodeUrl(code) {
    const buf = await new Response(new Blob([unb64u(code)]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
    loadData(JSON.parse(new TextDecoder().decode(buf)));
  }
  function exportData() {
    return {
      components: comps.map(c => Object.assign({}, c)),
      wires: wires.map(w => ({ a: [comps[w.a[0]].id, w.a[1]], b: [comps[w.b[0]].id, w.b[1]] })),
      belts: [], level: 1
    };
  }
  function loadData(data) {
    const src = data.components || data.c || [];
    snapshot();
    comps = src.map(c => Object.assign({}, c));
    if (!comps.every(c => c.id)) comps.forEach((c, i) => { c.id = c.id || "c" + (i + 1); });
    const idMap = {};
    comps.forEach((c, i) => { idMap[c.id] = i; });
    const rawWires = data.wires || data.w || [];
    wires = [];
    for (const w of rawWires) {
      const a = w.a, b = w.b;
      const ai = typeof a[0] === "number" ? a[0] : idMap[a[0]];
      const bi = typeof b[0] === "number" ? b[0] : idMap[b[0]];
      if (ai !== undefined && bi !== undefined && ai >= 0 && bi >= 0)
        wires.push({ a: [ai, a[1]], b: [bi, b[1]] });
    }
    sel = -1; drag = null; wireDrag = null; ghost = null;
    R.resetMem(); simTime = 0; dirty = true; renderInfo();
  }

  // ---------- 分类与搜索 ----------
  function buildLeft() {
    catSel.innerHTML = "";
    const all = document.createElement("option"); all.value = ""; all.textContent = "全部分类 (" + ALL_ITEMS.length + ")";
    catSel.appendChild(all);
    for (const c of CATALOG) {
      const o = document.createElement("option"); o.value = c.cat;
      o.textContent = c.cat + " (" + c.items.length + ")";
      catSel.appendChild(o);
    }
    catSel.value = curCat;
    renderList();
  }
  function renderList() {
    const q = curQuery.trim().toLowerCase();
    const src = curCat ? ALL_ITEMS.filter(it => it.cat === curCat) : ALL_ITEMS;
    const matched = q ? src.filter(it =>
      it.name.toLowerCase().includes(q) || it.kind.toLowerCase().includes(q)) : src;
    const LIMIT = 250;
    listBox.innerHTML = "";
    for (let i = 0; i < Math.min(LIMIT, matched.length); i++) {
      const it = matched[i];
      const el = document.createElement("div");
      el.className = "item";
      el.title = it.name + " · " + it.kind;
      const tag = document.createElement("span");
      tag.textContent = it.name;
      el.appendChild(tag);
      el.onclick = () => {
        ghost = it;
        tip("点击画布放置「" + it.name + "」，按 R 旋转，Esc 取消");
      };
      listBox.appendChild(el);
    }
    if (matched.length > LIMIT) {
      const m = document.createElement("div");
      m.className = "more";
      m.textContent = "共 " + matched.length + " 个，显示前 " + LIMIT + " 个 · 搜索可筛选";
      listBox.appendChild(m);
    } else if (!matched.length) {
      const m = document.createElement("div");
      m.className = "more"; m.textContent = "没有匹配的元件";
      listBox.appendChild(m);
    }
  }

  // ---------- 坐标 ----------
  let scale = 1, userZoom = 1;
  function fit() {
    scale = Math.min(stage.clientWidth / W, stage.clientHeight / H) * userZoom;
    canvas.style.width = Math.floor(W * scale) + "px";
    canvas.style.height = Math.floor(H * scale) + "px";
  }
  addEventListener("resize", fit);
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    userZoom = Math.max(0.6, Math.min(3, userZoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    fit();
  }, { passive: false });
  function mpos(e) {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  }
  function hitPin(p) {
    for (let ci = 0; ci < comps.length; ci++) {
      const c = comps[ci];
      for (let pi = 0; pi < R.pinCount(c); pi++) {
        const q = R.pinPos(c, pi);
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) <= 13) return [ci, pi];
      }
    }
    return null;
  }
  function hitComp(p) {
    for (let i = comps.length - 1; i >= 0; i--) {
      const c = comps[i];
      if (Math.abs(p[0] - c.x) <= 30 && Math.abs(p[1] - c.y) <= 30) return i;
    }
    return -1;
  }
  function hitWire(p) {
    for (let i = wires.length - 1; i >= 0; i--) {
      const w = wires[i];
      const a = R.pinPos(comps[w.a[0]], w.a[1]);
      const b = R.pinPos(comps[w.b[0]], w.b[1]);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      if (len2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
      if (Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= 7) return i;
    }
    return -1;
  }

  // ---------- 符号绘制（按原版 kind 分类）----------
  function kindGroup(c) {
    const k = c.kind;
    if (k === "ground") return "ground";
    if (KS.SOURCE_KINDS.has(k)) return "source";
    if (KS.DIODE_KINDS.has(k)) return "diode";
    if (KS.CAPACITOR_KINDS.has(k)) return "cap";
    if (KS.RESISTOR_KINDS.has(k)) return "res";
    if (k.includes("induct") || k.includes("coil") || k === "xfmr") return "ind";
    if (k === "npn" || k === "pnp" || k === "phototransistor") return "bjt";
    if (k.includes("switch") || k === "reed" || k === "tactile" || k === "relay_contact") return "switch";
    if (k === "lamp" || k.includes("bulb")) return "lamp";
    if (k.includes("motor")) return "motor";
    return "box";
  }
  function fmt(v, unit) {
    try { return R.fmt(v, unit); } catch (e) { return String(v) + (unit || ""); }
  }
  function drawGlow(g, x, y, r, col) {
    const gr = g.createRadialGradient(x, y, 2, x, y, r);
    gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  function drawComp(g, c, res, selected) {
    g.save();
    g.translate(c.x, c.y);
    g.rotate(((c.rot || 0) * Math.PI) / 180);
    const k = c.kind, grp = kindGroup(c);
    const lit = res && Math.abs(res.i) > 1e-4 && (res.v > 0.5 || res.p > 0.05);
    const wireCol = "#9aa9bd";
    const pins = R.pinOffsets(c);

    if (grp === "source") {
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-9, 0); g.moveTo(9, 0); g.lineTo(22, 0); g.stroke();
      if (k === "ac_source") {
        g.beginPath(); g.arc(0, 0, 11, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(-6, 0); g.quadraticCurveTo(-3, -7, 0, 0);
        g.quadraticCurveTo(3, 7, 6, 0); g.stroke();
      } else {
        g.lineWidth = 3; g.strokeStyle = "#f0b449";
        g.beginPath(); g.moveTo(-8, -13); g.lineTo(-8, 13); g.stroke();
        g.lineWidth = 1.5; g.strokeStyle = wireCol;
        g.beginPath(); g.moveTo(8, -7); g.lineTo(8, 7); g.stroke();
      }
      g.fillStyle = "#dfe6f0"; g.font = "10px sans-serif"; g.textAlign = "center";
      g.fillText(fmt(c.value || 0, c.unit || "V"), 0, 27);
    } else if (grp === "ground") {
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 12); g.stroke();
      for (let i = 0; i < 3; i++) {
        g.beginPath(); g.moveTo(-12 + i * 3, 12 + i * 5); g.lineTo(12 - i * 3, 12 + i * 5); g.stroke();
      }
    } else if (grp === "res") {
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-15, 0); g.moveTo(15, 0); g.lineTo(22, 0); g.stroke();
      g.strokeStyle = "#e6c07b"; g.lineWidth = 2;
      g.beginPath(); g.rect(-15, -7, 30, 14); g.stroke();
      if (c.value !== undefined) {
        g.fillStyle = "#dfe6f0"; g.font = "10px sans-serif"; g.textAlign = "center";
        g.fillText(fmt(c.value, c.unit || "Ω"), 0, -12);
      }
    } else if (grp === "cap") {
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-5, 0); g.moveTo(5, 0); g.lineTo(22, 0); g.stroke();
      g.strokeStyle = "#9fd0ff"; g.lineWidth = 3;
      g.beginPath(); g.moveTo(-4, -13); g.lineTo(-4, 13); g.moveTo(4, -13); g.lineTo(4, 13); g.stroke();
    } else if (grp === "ind") {
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-15, 0); g.moveTo(15, 0); g.lineTo(22, 0); g.stroke();
      g.strokeStyle = "#e6c07b"; g.lineWidth = 2; g.beginPath();
      for (let i = 0; i < 4; i++) g.arc(-11 + i * 7.5, 0, 3.8, Math.PI, 0);
      g.stroke();
    } else if (grp === "switch") {
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-10, 0); g.moveTo(10, 0); g.lineTo(22, 0); g.stroke();
      g.fillStyle = "#f0b449";
      g.beginPath(); g.arc(-10, 0, 3, 0, Math.PI * 2); g.arc(10, 0, 3, 0, Math.PI * 2); g.fill();
      g.strokeStyle = c.closed ? "#5fd08a" : "#f0b449"; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(-10, 0);
      if (c.closed) g.lineTo(10, 0); else g.lineTo(9, -11);
      g.stroke();
    } else if (grp === "diode") {
      const isLed = k === "led" || (c.name && c.name.includes("LED"));
      let col = "#ffb86c";
      if (isLed) {
        const wl = Number(c.wavelength || 650);
        col = wl >= 620 ? "#ff5252" : wl >= 495 ? "#5fd08a" : "#6aa9ff";
      }
      if (lit && isLed) {
        const glow = c.wavelength >= 620 ? "rgba(255,82,82,0.45)"
          : c.wavelength >= 495 ? "rgba(95,208,138,0.45)" : "rgba(106,169,255,0.45)";
        drawGlow(g, 0, 0, 36, glow);
      }
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-11, 0); g.moveTo(11, 0); g.lineTo(22, 0); g.stroke();
      g.strokeStyle = lit ? col : "#c9d6e8"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-11, -10); g.lineTo(11, 0); g.lineTo(-11, 10); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(11, -10); g.lineTo(11, 10); g.stroke();
      if (isLed) {
        g.strokeStyle = lit ? col : "#7f8ea3"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-7, -13); g.lineTo(-14, -19); g.moveTo(-1, -15); g.lineTo(-8, -21); g.stroke();
      }
    } else if (grp === "lamp") {
      if (lit && res.p > 0.2) drawGlow(g, 0, 0, 34, "rgba(255,220,90,0.55)");
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-14, 0); g.moveTo(14, 0); g.lineTo(22, 0); g.stroke();
      g.strokeStyle = lit ? "#ffe066" : "#c9d6e8";
      g.fillStyle = lit ? "rgba(255,220,90,0.35)" : "#1b2430";
      g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(-9, -9); g.lineTo(9, 9); g.moveTo(9, -9); g.lineTo(-9, 9); g.stroke();
    } else if (grp === "motor") {
      g.strokeStyle = wireCol; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-15, 0); g.moveTo(15, 0); g.lineTo(22, 0); g.stroke();
      g.strokeStyle = "#9fd0ff"; g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 15, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#9fd0ff"; g.font = "bold 15px sans-serif"; g.textAlign = "center";
      g.fillText("M", 0, 5);
    } else if (grp === "bjt") {
      g.strokeStyle = "#c9d6e8"; g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 17, -Math.PI / 2, Math.PI / 2, k === "npn"); g.stroke();
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(0, 0);
      g.moveTo(0, -17); g.lineTo(0, -7); g.moveTo(0, 7); g.lineTo(0, 17);
      g.moveTo(-7, -11); g.lineTo(0, -7); g.moveTo(-7, 11); g.lineTo(0, 7); g.stroke();
    } else {
      // 芯片 / 模块 / 显示 / 传感器等：方框 + 名称（引脚按原版 pin_offset 定位）
      const xs = pins.map(p => Math.abs(p[0])), ys = pins.map(p => Math.abs(p[1]));
      const hw = Math.max(20, Math.min(90, (xs.length ? Math.max(...xs) : 22) + 10));
      const hh = Math.max(16, Math.min(60, (ys.length ? Math.max(...ys) : 16) + 10));
      g.fillStyle = "#1b2430"; g.strokeStyle = "#52647c"; g.lineWidth = 1.5;
      g.beginPath(); g.rect(-hw, -hh, hw * 2, hh * 2); g.fill(); g.stroke();
      g.fillStyle = "#c9d6e8"; g.font = "10px sans-serif"; g.textAlign = "center";
      const nm = (c.name || k).slice(0, 10);
      g.fillText(nm, 0, 3);
    }

    for (let pi = 0; pi < pins.length; pi++) {
      const o = pins[pi];
      g.fillStyle = "#0d1117"; g.beginPath(); g.arc(o[0], o[1], 5.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#e8c56b"; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = "#ffd65c"; g.beginPath(); g.arc(o[0], o[1], 2.5, 0, Math.PI * 2); g.fill();
    }
    if (selected) {
      g.strokeStyle = "#5fd08a"; g.lineWidth = 1.5; g.setLineDash([5, 4]);
      g.strokeRect(-32, -32, 64, 64); g.setLineDash([]);
    }
    g.restore();
  }

  function draw() {
    ctx.fillStyle = "#0d1117"; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#18202c"; ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y <= H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    for (let wi = 0; wi < wires.length; wi++) {
      const w = wires[wi];
      const a = R.pinPos(comps[w.a[0]], w.a[1]);
      const b = R.pinPos(comps[w.b[0]], w.b[1]);
      const r = results[w.a[0]];
      const cur = r ? r.i : 0;
      const hot = Math.abs(cur) > 1e-4;
      ctx.strokeStyle = hot ? "#f0b449" : "#5c7089";
      ctx.lineWidth = hot ? 3 : 2;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      if (hot) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const speed = Math.min(160, 20 + Math.abs(cur) * 2500);
        const cnt = Math.max(2, Math.min(12, Math.floor(len / 40)));
        const dir = cur >= 0 ? 1 : -1;
        ctx.fillStyle = "#fff1b8";
        for (let j = 0; j < cnt; j++) {
          const phase = ((animT * speed / Math.max(40, len)) + j / cnt) % 1;
          const t = dir > 0 ? phase : 1 - phase;
          ctx.beginPath();
          ctx.arc(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    for (let i = 0; i < comps.length; i++) drawComp(ctx, comps[i], results[i], i === sel);
    if (wireDrag && dragPos) {
      const a = R.pinPos(comps[wireDrag[0]], wireDrag[1]);
      ctx.strokeStyle = "#5fd08a"; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(dragPos[0], dragPos[1]); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (ghost && dragPos) {
      ctx.save(); ctx.globalAlpha = 0.6;
      drawComp(ctx, makeComp(ghost, dragPos[0], dragPos[1]), null, false);
      ctx.restore();
    }
    if (hoverPin) {
      const q = R.pinPos(comps[hoverPin[0]], hoverPin[1]);
      ctx.strokeStyle = "#5fd08a"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(q[0], q[1], 9, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = "#7f8ea3"; ctx.font = "12px sans-serif"; ctx.textAlign = "left";
    ctx.fillText(info || "", 14, H - 14);
  }

  function renderInfo() {
    const c = sel >= 0 ? comps[sel] : null;
    const r = sel >= 0 ? results[sel] : null;
    let html = "";
    if (c) {
      html += "<h3>" + (c.name || c.kind) + "</h3>";
      html += '<div class="kv"><span>电压</span><b>' + (r ? fmt(r.v, "V") : "-") + "</b></div>";
      html += '<div class="kv"><span>电流</span><b>' + (r ? fmt(r.i, "A") : "-") + "</b></div>";
      html += '<div class="kv"><span>功率</span><b>' + (r ? fmt(r.p, "W") : "-") + "</b></div>";
      html += '<div class="kv"><span>状态</span><b>' + (r ? (r.extra || "-") : "-") + "</b></div>";
      if (typeof c.value === "number") {
        html += '<div style="margin-top:8px;color:#8b98a9;font-size:11px;">数值（' + (c.unit || "") + '）</div>';
        html += '<input id="valEdit" type="text" value="' + c.value + '">';
      }
      if (kindGroup(c) === "switch")
        html += '<button id="btnToggle" style="margin-top:6px;width:100%;">' + (c.closed ? "断开开关" : "闭合开关") + "</button>";
      html += '<button id="btnDel" style="margin-top:6px;width:100%;">删除元件</button>';
    } else {
      html += "<h3>电路概况</h3>";
      html += '<div class="kv"><span>元件总数</span><b>' + ALL_ITEMS.length + "</b></div>";
      html += '<div class="kv"><span>已放置</span><b>' + comps.length + "</b></div>";
      html += '<div class="kv"><span>导线数</span><b>' + wires.length + "</b></div>";
      html += '<div class="kv"><span>仿真时间</span><b>' + simTime.toFixed(3) + " s</b></div>";
    }
    html += '<div class="hint">点左侧选元件 → 点画布放置<br>拖引脚连线 · 拖元件移动 · R 旋转<br>Delete 删除 · 点开关切换 · Ctrl+Z 撤销<br>网址 # 后存电路，复制即可分享</div>';
    infoBox.innerHTML = html;
    const ed = document.getElementById("valEdit");
    if (ed && c) ed.onchange = () => {
      const v = parseFloat(ed.value);
      if (Number.isFinite(v) && v >= 0) { snapshot(); c.value = v; dirty = true; renderInfo(); }
      else tip("请输入数字");
    };
    const tg = document.getElementById("btnToggle");
    if (tg) tg.onclick = () => { snapshot(); c.closed = !c.closed; dirty = true; renderInfo(); };
    const dl = document.getElementById("btnDel");
    if (dl) dl.onclick = deleteSel;
  }
  function deleteSel() {
    const wi = hitWire(lastMouse || [-999, -999]);
    if (sel >= 0) {
      snapshot();
      wires = wires.filter(w => w.a[0] !== sel && w.b[0] !== sel);
      for (const w of wires) { if (w.a[0] > sel) w.a[0]--; if (w.b[0] > sel) w.b[0]--; }
      comps.splice(sel, 1); sel = -1; dirty = true;
    } else if (wi >= 0) {
      snapshot(); wires.splice(wi, 1); dirty = true; tip("已删除导线");
    }
    renderInfo();
  }
  function scheduleUrl() {
    clearTimeout(scheduleUrl._t);
    scheduleUrl._t = setTimeout(() => {
      encodeUrl().then(code => {
        try {
          const u = new URL(location.href); u.hash = code;
          history.replaceState(null, "", u.toString());
        } catch (e) {}
      }).catch(() => {});
    }, 800);
  }
  function share() {
    encodeUrl().then(code => {
      const u = new URL(location.href); u.hash = code;
      navigator.clipboard.writeText(u.toString())
        .then(() => tip("分享链接已复制，打开就能看到这份电路"))
        .catch(() => { try { history.replaceState(null, "", u.toString()); } catch (e) {} tip("链接已在地址栏，手动复制即可"); });
    });
  }

  // ---------- 交互 ----------
  canvas.addEventListener("contextmenu", e => e.preventDefault());
  canvas.addEventListener("mousedown", e => {
    e.preventDefault();
    const p = mpos(e); lastMouse = p; dragPos = p;
    if (e.button === 2) { deleteSel(); return; }
    const pin = hitPin(p);
    if (pin) { wireDrag = pin; return; }
    if (ghost) {
      snapshot();
      comps.push(makeComp(ghost, Math.round(p[0] / 10) * 10, Math.round(p[1] / 10) * 10));
      sel = comps.length - 1; dirty = true; renderInfo(); scheduleUrl();
      return;
    }
    const ci = hitComp(p);
    if (ci >= 0) {
      sel = ci;
      drag = { ci, dx: p[0] - comps[ci].x, dy: p[1] - comps[ci].y, moved: false };
      downInfo = { ci, closed: comps[ci].closed };
      renderInfo();
      return;
    }
    sel = -1; renderInfo();
    const wi = hitWire(p);
    if (wi >= 0) { snapshot(); wires.splice(wi, 1); dirty = true; tip("已删除导线"); }
  });
  canvas.addEventListener("mousemove", e => {
    const p = mpos(e); lastMouse = p; dragPos = p;
    hoverPin = hitPin(p);
    if (drag) {
      if (Math.hypot(p[0] - drag.dx - comps[drag.ci].x, p[1] - drag.dy - comps[drag.ci].y) > 2)
        drag.moved = true;
      if (drag.moved) {
        if (!drag.snapped) { snapshot(); drag.snapped = true; }
        comps[drag.ci].x = Math.round((p[0] - drag.dx) / 10) * 10;
        comps[drag.ci].y = Math.round((p[1] - drag.dy) / 10) * 10;
        dirty = true;
      }
    }
  });
  addEventListener("mouseup", e => {
    if (wireDrag) {
      const p = mpos(e), pin = hitPin(p);
      if (pin && (pin[0] !== wireDrag[0] || pin[1] !== wireDrag[1])) {
        const exists = wires.some(w =>
          (w.a[0] === wireDrag[0] && w.a[1] === wireDrag[1] && w.b[0] === pin[0] && w.b[1] === pin[1]) ||
          (w.b[0] === wireDrag[0] && w.b[1] === wireDrag[1] && w.a[0] === pin[0] && w.a[1] === pin[1]));
        if (!exists) { snapshot(); wires.push({ a: wireDrag.slice(), b: pin.slice() }); dirty = true; }
      }
      wireDrag = null; scheduleUrl();
    }
    if (drag && !drag.moved && downInfo && comps[drag.ci] && kindGroup(comps[drag.ci]) === "switch") {
      snapshot(); comps[drag.ci].closed = !comps[drag.ci].closed;
      dirty = true; renderInfo(); scheduleUrl();
    }
    drag = null; downInfo = null;
  });
  addEventListener("keydown", e => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT")) return;
    const k = e.key.toLowerCase();
    if (k === "r") {
      if (ghost) ghost = Object.assign({}, ghost, { rot: ((ghost.rot || 0) + 90) % 360 });
      else if (sel >= 0) { snapshot(); comps[sel].rot = ((comps[sel].rot || 0) + 90) % 360; dirty = true; }
    } else if (k === "delete" || k === "backspace") {
      e.preventDefault(); deleteSel(); scheduleUrl();
    } else if (k === "escape") {
      ghost = null; wireDrag = null; sel = -1; renderInfo();
    } else if ((e.ctrlKey || e.metaKey) && k === "z") {
      e.preventDefault();
      if (undoStack.length) {
        const s = undoStack.pop(); comps = s.comps; wires = JSON.parse(s.wires);
        sel = -1; R.resetMem(); dirty = true; renderInfo(); scheduleUrl();
      }
    }
  });

  document.getElementById("btnShare").onclick = share;
  document.getElementById("btnUndo").onclick = () => {
    if (!undoStack.length) { tip("没有可撤销的操作"); return; }
    const s = undoStack.pop(); comps = s.comps; wires = JSON.parse(s.wires);
    sel = -1; R.resetMem(); dirty = true; renderInfo(); scheduleUrl();
  };
  document.getElementById("btnSave").onclick = () => {
    const blob = new Blob([JSON.stringify(exportData(), null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "circuit.circuit"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  document.getElementById("btnOpen").onclick = () => fileIn.click();
  fileIn.onchange = () => {
    const f = fileIn.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try { loadData(JSON.parse(r.result)); scheduleUrl(); tip("已打开 " + f.name); }
      catch (e) { tip("文件解析失败"); }
      fileIn.value = "";
    };
    r.readAsText(f, "utf-8");
  };
  catSel.onchange = () => { curCat = catSel.value; renderList(); };
  searchBox.oninput = () => { curQuery = searchBox.value; renderList(); };

  // ---------- 主循环：调用原版 Python 求解器 ----------
  function hasStorage() {
    return comps.some(c => KS.CAPACITOR_KINDS.has(c.kind) || c.kind.includes("induct") ||
                          c.kind === "ac_source" || c.kind === "cap" || c.kind === "inductor");
  }
  function loop(now) {
    const dtReal = Math.min(0.05, (now - lastT) / 1000);
    lastT = now; animT += dtReal;
    if (dirty || hasStorage()) {
      if (!results.length || comps.length !== results.length) results = new Array(comps.length);
      if (hasStorage()) {
        const steps = Math.min(60, Math.max(1, Math.ceil(dtReal / SIM_DT)));
        for (let j = 0; j < steps; j++) {
          const d = R.solve(comps, wires, SIM_DT);
          results = d.results || []; info = d.info || "";
          simTime += SIM_DT;
        }
      } else {
        const d = R.solve(comps, wires, null);
        results = d.results || []; info = d.info || "";
      }
      dirty = false;
      if (sel >= 0 && !document.getElementById("valEdit")) renderInfo();
      else if (Math.floor(animT * 2) !== Math.floor((animT - dtReal) * 2)) renderInfo();
    }
    statusEl.textContent = info || "就绪";
    draw();
    requestAnimationFrame(loop);
  }

  async function start() {
    await R.init(t => { document.getElementById("loadtxt").textContent = t; });
    CATALOG = R.getCatalog();
    KS = R.allKindSets();
    ALL_ITEMS = [];
    for (const c of CATALOG) for (const it of c.items) ALL_ITEMS.push(Object.assign({ cat: c.cat }, it));
    buildLeft();
    document.getElementById("loading").style.display = "none";
    const code = location.hash.slice(1);
    if (code) decodeUrl(code).catch(() => tip("网址里的电路数据无法解析"));
    requestAnimationFrame(loop);
  }
  fit();
  start().catch(e => {
    document.getElementById("loadtxt").textContent = "加载失败：" + e;
    console.error(e);
  });
})();
