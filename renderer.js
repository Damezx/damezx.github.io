/* 录制指令流 → Canvas 2D 重放（桌面版 draw_frame 画出的界面在这里原样还原） */
(function () {
  "use strict";
  var CJK = '"Microsoft YaHei","PingFang SC","SimHei","Noto Sans CJK SC","WenQuanYi Micro Hei",sans-serif';
  var MONO = '"Consolas","DejaVu Sans Mono","Courier New",monospace';
  var mctxCanvas = null;

  function mctx() {
    if (!mctxCanvas) mctxCanvas = document.createElement("canvas").getContext("2d");
    return mctxCanvas;
  }

  function fontCss(size, bold, italic, mono) {
    size = Math.round(size) || 12;
    return (italic ? "italic " : "") + (bold ? "bold " : "") + size + "px " + (mono ? MONO : CJK);
  }

  /* 测量文字：返回 [宽, 高, 上升(基线到顶)]，供 Python 端与绘制端共用 */
  window.__cMeasure = function (text, size, bold, italic, mono) {
    var c = mctx();
    c.font = fontCss(size, bold, italic, mono);
    var m = c.measureText(String(text));
    var asc = (m.fontBoundingBoxAscent !== undefined) ? m.fontBoundingBoxAscent : size * 0.82;
    var desc = (m.fontBoundingBoxDescent !== undefined) ? m.fontBoundingBoxDescent : size * 0.24;
    var h = Math.max(1, Math.ceil(asc + desc));
    return [m.width, h, asc];
  };

  function cssColor(col) {
    if (!col || typeof col === "number") return "#000";
    var r = col[0] | 0, g = col[1] | 0, b = col[2] | 0;
    var a = col.length > 3 ? (col[3] | 0) : 255;
    if (a >= 255) return "rgb(" + r + "," + g + "," + b + ")";
    return "rgba(" + r + "," + g + "," + b + "," + (a / 255) + ")";
  }

  function beginRect(ctx, x, y, w, h, rad) {
    ctx.beginPath();
    if (rad > 0.5 && w > 0 && h > 0) {
      rad = Math.min(rad, w / 2, h / 2);
      if (ctx.roundRect) {
        ctx.roundRect(x, y, w, h, rad);
      } else {
        ctx.moveTo(x + rad, y);
        ctx.lineTo(x + w - rad, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
        ctx.lineTo(x + w, y + h - rad);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
        ctx.lineTo(x + rad, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
        ctx.lineTo(x, y + rad);
        ctx.quadraticCurveTo(x, y, x + rad, y);
        ctx.closePath();
      }
    } else {
      ctx.rect(x, y, w, h);
    }
  }

  /* 递归重放一段指令；每层自己管理 clip 的 save/restore 深度 */
  function replay(ctx, cmds) {
    var clipSaves = 0;
    var i, n = cmds.length;
    for (i = 0; i < n; i++) {
      var c = cmds[i];
      if (!c) continue;
      var op = c[0];
      switch (op) {
        case "F": {
          ctx.fillStyle = cssColor(c[1]);
          var r = c[2];
          ctx.fillRect(r[0], r[1], r[2], r[3]);
          break;
        }
        case "r": {
          var col = cssColor(c[1]), rr = c[2], wd = c[3] || 0, rad = c[4] || 0;
          var x = rr[0], y = rr[1], w = rr[2], h = rr[3];
          if (w <= 0 || h <= 0) break;
          if (wd > 0) {
            var hw = wd / 2;
            beginRect(ctx, x + hw, y + hw, Math.max(0, w - wd), Math.max(0, h - wd), Math.max(0, rad - hw));
            ctx.strokeStyle = col;
            ctx.lineWidth = wd;
            ctx.stroke();
          } else {
            beginRect(ctx, x, y, w, h, rad);
            ctx.fillStyle = col;
            ctx.fill();
          }
          break;
        }
        case "c": {
          var cc = cssColor(c[1]), cx = c[2][0], cy = c[2][1], cr = c[3], cw = c[4] || 0;
          if (cr <= 0) break;
          ctx.beginPath();
          if (cw > 0) {
            ctx.arc(cx, cy, Math.max(0.5, cr - cw / 2), 0, Math.PI * 2);
            ctx.strokeStyle = cc;
            ctx.lineWidth = cw;
            ctx.stroke();
          } else {
            ctx.arc(cx, cy, cr, 0, Math.PI * 2);
            ctx.fillStyle = cc;
            ctx.fill();
          }
          break;
        }
        case "l": {
          var lc = cssColor(c[1]), la = c[2], lb = c[3], lw = c[4] || 1;
          ctx.strokeStyle = lc;
          ctx.lineWidth = lw;
          ctx.lineCap = "butt";
          ctx.beginPath();
          ctx.moveTo(la[0], la[1]);
          ctx.lineTo(lb[0], lb[1]);
          ctx.stroke();
          break;
        }
        case "p": {
          var pc = cssColor(c[1]), pts = c[2], pw = c[3] || 0;
          if (!pts || pts.length < 2) break;
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (var k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
          ctx.closePath();
          if (pw > 0) {
            ctx.strokeStyle = pc;
            ctx.lineWidth = pw;
            ctx.lineJoin = "miter";
            ctx.stroke();
          } else {
            ctx.fillStyle = pc;
            ctx.fill();
          }
          break;
        }
        case "L": {
          var lc2 = cssColor(c[1]), closed = c[2], pts2 = c[3], lw2 = c[4] || 1;
          if (!pts2 || pts2.length < 2) break;
          ctx.beginPath();
          ctx.moveTo(pts2[0][0], pts2[0][1]);
          for (var k2 = 1; k2 < pts2.length; k2++) ctx.lineTo(pts2[k2][0], pts2[k2][1]);
          if (closed) ctx.closePath();
          ctx.strokeStyle = lc2;
          ctx.lineWidth = lw2;
          ctx.lineJoin = "miter";
          ctx.stroke();
          break;
        }
        case "a": {
          var ac = cssColor(c[1]), ar = c[2], sa = c[3], ea = c[4], aw = c[5] || 1;
          var acx = ar[0] + ar[2] / 2, acy = ar[1] + ar[3] / 2;
          var rx = Math.max(0.5, ar[2] / 2), ry = Math.max(0.5, ar[3] / 2);
          ctx.beginPath();
          ctx.ellipse(acx, acy, rx, ry, 0, -sa, -ea, true);
          ctx.strokeStyle = ac;
          ctx.lineWidth = aw;
          ctx.stroke();
          break;
        }
        case "e": {
          var ec = cssColor(c[1]), er = c[2], ew = c[3] || 0;
          ctx.beginPath();
          ctx.ellipse(er[0] + er[2] / 2, er[1] + er[3] / 2,
            Math.max(0.5, er[2] / 2), Math.max(0.5, er[3] / 2), 0, 0, Math.PI * 2);
          if (ew > 0) {
            ctx.strokeStyle = ec;
            ctx.lineWidth = ew;
            ctx.stroke();
          } else {
            ctx.fillStyle = ec;
            ctx.fill();
          }
          break;
        }
        case "T": {
          var text = c[1], tsize = c[2], tbold = c[3], tital = c[4], tmono = c[5];
          ctx.font = fontCss(tsize, tbold, tital, tmono);
          ctx.textBaseline = "alphabetic";
          ctx.fillStyle = cssColor(c[6]);
          var mm = ctx.measureText(text);
          var asc = (mm.fontBoundingBoxAscent !== undefined) ? mm.fontBoundingBoxAscent : tsize * 0.82;
          ctx.fillText(text, 0, asc);
          break;
        }
        case "B": {
          ctx.save();
          ctx.translate(c[1], c[2]);
          replay(ctx, c[3]);
          ctx.restore();
          break;
        }
        case "R": {
          var ang = c[1], sw = c[2], sh = c[3], nw = c[4], nh = c[5], subs1 = c[6];
          ctx.save();
          ctx.translate(nw / 2, nh / 2);
          ctx.rotate(-ang * Math.PI / 180);
          ctx.translate(-sw / 2, -sh / 2);
          replay(ctx, subs1);
          ctx.restore();
          break;
        }
        case "S": {
          var snw = c[1], snh = c[2], ssw = c[3], ssh = c[4], subs2 = c[5];
          ctx.save();
          ctx.scale(snw / ssw, snh / ssh);
          replay(ctx, subs2);
          ctx.restore();
          break;
        }
        case "C": {
          if (clipSaves > 0) { ctx.restore(); clipSaves--; }
          if (c[1] != null) {
            ctx.save();
            clipSaves++;
            var cr2 = c[1];
            ctx.beginPath();
            ctx.rect(cr2[0], cr2[1], cr2[2], cr2[3]);
            ctx.clip();
          }
          break;
        }
        default:
          break;
      }
    }
    while (clipSaves > 0) { ctx.restore(); clipSaves--; }
  }

  function render(canvas, cmds, w, h) {
    var dpr = window.devicePixelRatio || 1;
    var pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#121418";
    ctx.fillRect(0, 0, w, h);
    if (cmds && cmds.length) replay(ctx, cmds);
  }

  /* 把一段指令流画到离屏画布并导出 PNG（桌面版的「截图 / 保存波形」用） */
  function exportPng(payload, filename) {
    try {
      var d = JSON.parse(payload);
      var c = document.createElement("canvas");
      c.width = d.w; c.height = d.h;
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#121418";
      ctx.fillRect(0, 0, d.w, d.h);
      replay(ctx, d.c);
      c.toBlob(function (blob) {
        if (!blob) return;
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename || "screenshot.png";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      }, "image/png");
    } catch (e) { /* ignore */ }
  }

  window.__cSavePng = exportPng;
  window.CircuitRenderer = { render: render, replay: replay };
})();
