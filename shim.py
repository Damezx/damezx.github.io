# -*- coding: utf-8 -*-
"""pygame 录制兼容层（跑在浏览器 Pyodide 里，零服务器）。

桌面版 core.py 的界面绘制全部经由 pygame；这里把 pygame 的绘制调用录成
指令流，交给浏览器 Canvas 2D 重放，于是网页上看到的画面与桌面版
（电路模拟系统.py）完全同一套 draw_frame 画出来的。
"""
import sys
import types
import math
import json
import base64
import zlib
import os
import traceback

# ---------------------------------------------------------------------------
# 文本测量（走浏览器 Canvas measureText，保证文字宽度与最终显示一致）
# ---------------------------------------------------------------------------
_MCACHE = {}
_JS = None


def _measure(text, size, bold, italic, mono):
    key = (text, int(size), bool(bold), bool(italic), bool(mono))
    v = _MCACHE.get(key)
    if v is not None:
        return v
    global _JS
    try:
        if _JS is None:
            import js as _JS
        r = _JS.__cMeasure(str(text), int(size), bool(bold), bool(italic), bool(mono))
        w = int(math.ceil(float(r[0]) - 1e-6))
        h = int(r[1])
    except Exception:
        w = int(len(str(text)) * size * 0.62) + 1
        h = int(size * 1.38) + 1
    if w < 1:
        w = 1
    if h < 1:
        h = 1
    v = (w, h)
    if len(_MCACHE) > 80000:
        _MCACHE.clear()
    _MCACHE[key] = v
    return v


# ---------------------------------------------------------------------------
# 颜色 / 矩形工具
# ---------------------------------------------------------------------------
def _col(c):
    if isinstance(c, (tuple, list)):
        n = len(c)
        if n >= 4:
            return [int(c[0]), int(c[1]), int(c[2]), int(c[3])]
        if n == 3:
            return [int(c[0]), int(c[1]), int(c[2])]
        if n == 1:
            return [int(c[0]), int(c[0]), int(c[0])]
    try:
        return [int(c.r), int(c.g), int(c.b), int(getattr(c, "a", 255))]
    except Exception:
        pass
    try:
        v = int(c)
        return [v & 255, (v >> 8) & 255, (v >> 16) & 255, 255]
    except Exception:
        return [0, 0, 0]


def _norm(v):
    if isinstance(v, Rect):
        return (v.x, v.y, v.w, v.h)
    if hasattr(v, "x") and hasattr(v, "y") and hasattr(v, "w") and hasattr(v, "h"):
        return (int(v.x), int(v.y), int(v.w), int(v.h))
    try:
        if len(v) == 2 and hasattr(v[0], "__len__"):
            return (int(v[0][0]), int(v[0][1]), int(v[1][0]), int(v[1][1]))
    except Exception:
        pass
    return (int(v[0]), int(v[1]), int(v[2]), int(v[3]))


class Rect(object):
    __slots__ = ("x", "y", "w", "h")

    def __init__(self, *args):
        if not args:
            x = y = w = h = 0
        elif len(args) == 1:
            x, y, w, h = _norm(args[0])
        elif len(args) == 2:
            a0, a1 = args
            if isinstance(a0, Rect):
                x, y = a0.x, a0.y
            else:
                x, y = int(a0[0]), int(a0[1])
            if isinstance(a1, Rect):
                w, h = a1.w, a1.h
            else:
                w, h = int(a1[0]), int(a1[1])
        else:
            x, y, w, h = args[0], args[1], args[2], args[3]
        self.x = int(x)
        self.y = int(y)
        self.w = int(w)
        self.h = int(h)

    # ---- 基础属性 ----
    @property
    def left(self):
        return self.x

    @left.setter
    def left(self, v):
        self.x = int(v)

    @property
    def right(self):
        return self.x + self.w

    @right.setter
    def right(self, v):
        self.x = int(v) - self.w

    @property
    def top(self):
        return self.y

    @top.setter
    def top(self, v):
        self.y = int(v)

    @property
    def bottom(self):
        return self.y + self.h

    @bottom.setter
    def bottom(self, v):
        self.y = int(v) - self.h

    @property
    def width(self):
        return self.w

    @width.setter
    def width(self, v):
        self.w = int(v)

    @property
    def height(self):
        return self.h

    @height.setter
    def height(self, v):
        self.h = int(v)

    @property
    def centerx(self):
        return self.x + self.w // 2

    @centerx.setter
    def centerx(self, v):
        self.x = int(v) - self.w // 2

    @property
    def centery(self):
        return self.y + self.h // 2

    @centery.setter
    def centery(self, v):
        self.y = int(v) - self.h // 2

    @property
    def center(self):
        return (self.centerx, self.centery)

    @center.setter
    def center(self, v):
        self.centerx = v[0]
        self.centery = v[1]

    @property
    def topleft(self):
        return (self.x, self.y)

    @topleft.setter
    def topleft(self, v):
        self.x = int(v[0])
        self.y = int(v[1])

    @property
    def topright(self):
        return (self.right, self.y)

    @topright.setter
    def topright(self, v):
        self.right = int(v[0])
        self.y = int(v[1])

    @property
    def bottomleft(self):
        return (self.x, self.bottom)

    @bottomleft.setter
    def bottomleft(self, v):
        self.x = int(v[0])
        self.bottom = int(v[1])

    @property
    def bottomright(self):
        return (self.right, self.bottom)

    @bottomright.setter
    def bottomright(self, v):
        self.right = int(v[0])
        self.bottom = int(v[1])

    @property
    def midtop(self):
        return (self.centerx, self.y)

    @midtop.setter
    def midtop(self, v):
        self.centerx = v[0]
        self.y = int(v[1])

    @property
    def midbottom(self):
        return (self.centerx, self.bottom)

    @midbottom.setter
    def midbottom(self, v):
        self.centerx = v[0]
        self.bottom = int(v[1])

    @property
    def midleft(self):
        return (self.x, self.centery)

    @midleft.setter
    def midleft(self, v):
        self.x = int(v[0])
        self.centery = v[1]

    @property
    def midright(self):
        return (self.right, self.centery)

    @midright.setter
    def midright(self, v):
        self.right = int(v[0])
        self.centery = v[1]

    @property
    def size(self):
        return (self.w, self.h)

    @size.setter
    def size(self, v):
        self.w = int(v[0])
        self.h = int(v[1])

    # ---- 常用方法 ----
    def copy(self):
        return Rect(self.x, self.y, self.w, self.h)

    def move(self, dx, dy):
        return Rect(self.x + int(dx), self.y + int(dy), self.w, self.h)

    def move_ip(self, dx, dy):
        self.x += int(dx)
        self.y += int(dy)

    def inflate(self, dx, dy):
        return Rect(self.x - int(dx) // 2, self.y - int(dy) // 2,
                    self.w + int(dx), self.h + int(dy))

    def inflate_ip(self, dx, dy):
        r = self.inflate(dx, dy)
        self.x, self.y, self.w, self.h = r.x, r.y, r.w, r.h

    def collidepoint(self, *a):
        if len(a) == 1:
            px, py = int(a[0][0]), int(a[0][1])
        else:
            px, py = int(a[0]), int(a[1])
        return self.x <= px < self.x + self.w and self.y <= py < self.y + self.h

    def colliderect(self, other):
        o = _norm(other)
        return not (self.x + self.w <= o[0] or o[0] + o[2] <= self.x or
                    self.y + self.h <= o[1] or o[1] + o[3] <= self.y)

    def contains(self, other):
        o = _norm(other) if not isinstance(other, Rect) else (other.x, other.y, other.w, other.h)
        return (self.x <= o[0] and self.y <= o[1] and
                o[0] + o[2] <= self.x + self.w and o[1] + o[3] <= self.y + self.h)

    def clip(self, other):
        o = _norm(other)
        x1 = max(self.x, o[0])
        y1 = max(self.y, o[1])
        x2 = min(self.x + self.w, o[0] + o[2])
        y2 = min(self.y + self.h, o[1] + o[3])
        if x2 <= x1 or y2 <= y1:
            return Rect(0, 0, 0, 0)
        return Rect(x1, y1, x2 - x1, y2 - y1)

    def clip_ip(self, other):
        r = self.clip(other)
        self.x, self.y, self.w, self.h = r.x, r.y, r.w, r.h

    def unionall(self, others):
        r = Rect(self.x, self.y, self.w, self.h)
        for o in others:
            r = r.union(o)
        return r

    def unionall_ip(self, others):
        r = self.unionall(others)
        self.x, self.y, self.w, self.h = r.x, r.y, r.w, r.h

    def union(self, other):
        o = _norm(other)
        x1 = min(self.x, o[0])
        y1 = min(self.y, o[1])
        x2 = max(self.x + self.w, o[0] + o[2])
        y2 = max(self.y + self.h, o[1] + o[3])
        return Rect(x1, y1, x2 - x1, y2 - y1)

    def union_ip(self, other):
        r = self.union(other)
        self.x, self.y, self.w, self.h = r.x, r.y, r.w, r.h

    def clamp(self, other):
        o = _norm(other)
        x = min(max(self.x, o[0]), o[0] + o[2] - self.w)
        y = min(max(self.y, o[1]), o[1] + o[3] - self.h)
        return Rect(x, y, self.w, self.h)

    def clamp_ip(self, other):
        r = self.clamp(other)
        self.x, self.y = r.x, r.y

    # ---- 序列协议 ----
    def __len__(self):
        return 4

    def __getitem__(self, i):
        return (self.x, self.y, self.w, self.h)[i]

    def __iter__(self):
        return iter((self.x, self.y, self.w, self.h))

    def __repr__(self):
        return "Rect(%d, %d, %d, %d)" % (self.x, self.y, self.w, self.h)


# ---------------------------------------------------------------------------
# Surface：录制绘制命令
# ---------------------------------------------------------------------------
class Surface(object):
    def __init__(self, size, flags=0, depth=0, masks=None):
        self.w = int(size[0])
        self.h = int(size[1])
        self.cmds = []
        self.clip = None
        self.alpha = None

    def get_size(self):
        return (self.w, self.h)

    def get_width(self):
        return self.w

    def get_height(self):
        return self.h

    def get_rect(self, **kw):
        r = Rect(0, 0, self.w, self.h)
        for k, v in kw.items():
            setattr(r, k, v)
        return r

    def fill(self, color, rect=None, special_flags=0):
        c = _col(color)
        opaque = (len(c) < 4) or (c[3] >= 255)
        if rect is None:
            r = [0, 0, self.w, self.h]
            if opaque:
                # 整面不透明填充会把之前的绘制全部盖住：丢弃旧指令，避免缓存表面每帧越积越大
                self.cmds = []
        else:
            r = list(_norm(rect))
        self.cmds.append(["F", c, r])
        return Rect(r[0], r[1], r[2], r[3])

    def blit(self, src, dest, area=None, special_flags=0):
        if isinstance(dest, Rect) or (hasattr(dest, "x") and hasattr(dest, "y")):
            dx, dy = int(dest.x), int(dest.y)
        else:
            dx, dy = int(dest[0]), int(dest[1])
        try:
            subs = src.cmds
        except Exception:
            return Rect(dx, dy, 0, 0)
        if area is None:
            self.cmds.append(["B", dx, dy, subs])
            return Rect(dx, dy, src.w, src.h)
        # 带源矩形裁切：源内容整体平移 -ax,-ay，目标区再与当前 clip 取交集
        # （帮助页/长列表把内容缓存成一张长图后靠 area 滚动，必须支持这一参数）
        ax, ay, aw, ah = _norm(area)
        ax, ay, aw, ah = int(ax), int(ay), int(aw), int(ah)
        if aw <= 0 or ah <= 0:
            return Rect(dx, dy, 0, 0)
        prev = self.clip
        cx0, cy0, cx1, cy1 = dx, dy, dx + aw, dy + ah
        if prev is not None:
            cx0 = max(cx0, int(prev[0]))
            cy0 = max(cy0, int(prev[1]))
            cx1 = min(cx1, int(prev[0]) + int(prev[2]))
            cy1 = min(cy1, int(prev[1]) + int(prev[3]))
        if cx1 <= cx0 or cy1 <= cy0:
            return Rect(dx, dy, aw, ah)
        self.cmds.append(["C", [cx0, cy0, cx1 - cx0, cy1 - cy0]])
        self.cmds.append(["B", dx - ax, dy - ay, subs])
        self.cmds.append(["C", prev])
        return Rect(dx, dy, aw, ah)

    def set_clip(self, rect):
        if rect is None:
            self.clip = None
            self.cmds.append(["C", None])
        else:
            r = list(_norm(rect))
            if r[2] < 0:
                r[2] = 0
            if r[3] < 0:
                r[3] = 0
            self.clip = r
            self.cmds.append(["C", r])

    def get_clip(self):
        if self.clip is None:
            return Rect(0, 0, self.w, self.h)
        return Rect(self.clip[0], self.clip[1], self.clip[2], self.clip[3])

    def copy(self):
        s = Surface((self.w, self.h))
        s.cmds = list(self.cmds)
        s.clip = self.clip
        return s

    def get_at(self, pos):
        return (0, 0, 0, 0)

    def set_at(self, pos, color):
        pass

    def set_alpha(self, a, flags=0):
        self.alpha = a

    def convert(self, *a, **k):
        return self

    def convert_alpha(self, *a, **k):
        return self

    def lock(self):
        pass

    def unlock(self):
        pass

    def get_flags(self):
        return 0


# ---------------------------------------------------------------------------
# pygame.draw
# ---------------------------------------------------------------------------
class _Draw(object):
    @staticmethod
    def rect(surface, color, rect, width=0, border_radius=0, **kw):
        x, y, w, h = _norm(rect)
        br = border_radius
        try:
            if isinstance(br, (tuple, list)):
                br = int(max(br)) if len(br) else 0
            else:
                br = int(br)
        except Exception:
            br = 0
        if br < 0:
            br = 0
        try:
            wd = int(width)
        except Exception:
            wd = 0
        surface.cmds.append(["r", _col(color), [x, y, w, h], wd, br])
        return Rect(x, y, w, h)

    @staticmethod
    def circle(surface, color, center, radius, width=0, **kw):
        try:
            cx, cy = int(center[0]), int(center[1])
        except Exception:
            cx = cy = 0
        r = int(radius)
        try:
            wd = int(width)
        except Exception:
            wd = 0
        surface.cmds.append(["c", _col(color), [cx, cy], r, wd])
        return Rect(cx - r, cy - r, r * 2, r * 2)

    @staticmethod
    def line(surface, color, start, end, width=1, **kw):
        try:
            a = [int(start[0]), int(start[1])]
            b = [int(end[0]), int(end[1])]
        except Exception:
            a = [0, 0]
            b = [0, 0]
        try:
            wd = int(width)
        except Exception:
            wd = 1
        if wd < 1:
            wd = 1
        surface.cmds.append(["l", _col(color), a, b, wd])
        return Rect(min(a[0], b[0]), min(a[1], b[1]),
                    abs(b[0] - a[0]) + 1, abs(b[1] - a[1]) + 1)

    @staticmethod
    def polygon(surface, color, points, width=0, **kw):
        pts = [[int(p[0]), int(p[1])] for p in points] if points is not None else []
        try:
            wd = int(width)
        except Exception:
            wd = 0
        surface.cmds.append(["p", _col(color), pts, wd])
        if pts:
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            return Rect(min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))
        return Rect(0, 0, 0, 0)

    @staticmethod
    def lines(surface, color, closed, points, width=1, **kw):
        pts = [[int(p[0]), int(p[1])] for p in points] if points is not None else []
        try:
            wd = int(width)
        except Exception:
            wd = 1
        if wd < 1:
            wd = 1
        surface.cmds.append(["L", _col(color), bool(closed), pts, wd])
        if pts:
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            return Rect(min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))
        return Rect(0, 0, 0, 0)

    @staticmethod
    def aaline(surface, color, start, end, width=1, **kw):
        return _Draw.line(surface, color, start, end, 1)

    @staticmethod
    def aalines(surface, color, closed, points, width=1, **kw):
        # pygame.draw.aalines(surface, color, closed, points) 没有 width 参数
        if isinstance(width, (list, tuple)):
            points, width = width, 1
        return _Draw.lines(surface, color, closed, points, 1)

    @staticmethod
    def arc(surface, color, rect, start_angle, stop_angle, width=1, **kw):
        x, y, w, h = _norm(rect)
        try:
            sa = float(start_angle)
            ea = float(stop_angle)
        except Exception:
            sa, ea = 0.0, 3.14
        try:
            wd = int(width)
        except Exception:
            wd = 1
        if wd < 1:
            wd = 1
        surface.cmds.append(["a", _col(color), [x, y, w, h], sa, ea, wd])
        return Rect(x, y, w, h)

    @staticmethod
    def ellipse(surface, color, rect, width=0, **kw):
        x, y, w, h = _norm(rect)
        try:
            wd = int(width)
        except Exception:
            wd = 0
        surface.cmds.append(["e", _col(color), [x, y, w, h], wd])
        return Rect(x, y, w, h)


# ---------------------------------------------------------------------------
# pygame.font
# ---------------------------------------------------------------------------
class Font(object):
    def __init__(self, size=14, bold=False, italic=False, mono=False):
        self.size_px = int(size)
        self.bold = bool(bold)
        self.italic = bool(italic)
        self.mono = bool(mono)

    def size(self, text):
        return _measure(text, self.size_px, self.bold, self.italic, self.mono)

    def get_height(self):
        return _measure("Ag", self.size_px, self.bold, self.italic, self.mono)[1]

    def get_linesize(self):
        return self.get_height()

    def get_ascent(self):
        return int(self.size_px * 0.8)

    def get_descent(self):
        return self.get_height() - self.get_ascent()

    def render(self, text, antialias, color, background=None):
        text = str(text)
        w, h = _measure(text, self.size_px, self.bold, self.italic, self.mono)
        s = Surface((w, h))
        if background is not None:
            s.cmds.append(["F", _col(background), [0, 0, w, h]])
        s.cmds.append(["T", text, self.size_px, 1 if self.bold else 0,
                       1 if self.italic else 0, 1 if self.mono else 0,
                       _col(color)])
        return s


class _FontMod(object):
    @staticmethod
    def init():
        pass

    @staticmethod
    def quit():
        pass

    @staticmethod
    def SysFont(name, size, bold=False, italic=False):
        n = str(name).lower()
        mono = ("consolas" in n) or ("courier" in n) or ("mono" in n) or ("dejavu" in n)
        return Font(size, bold, italic, mono)

    @staticmethod
    def Font(path, size):
        n = str(path).lower()
        mono = ("mono" in n) or ("consol" in n) or ("cour" in n)
        return Font(size, False, False, mono)


# ---------------------------------------------------------------------------
# pygame.transform
# ---------------------------------------------------------------------------
class _Transform(object):
    @staticmethod
    def rotate(surface, angle):
        try:
            ang = float(angle) % 360.0
        except Exception:
            ang = 0.0
        if ang == 0.0:
            return surface
        sw, sh = surface.w, surface.h
        rad = math.radians(ang)
        c, s = abs(math.cos(rad)), abs(math.sin(rad))
        nw = max(1, int(round(sw * c + sh * s)))
        nh = max(1, int(round(sw * s + sh * c)))
        out = Surface((nw, nh))
        out.cmds.append(["R", ang, sw, sh, nw, nh, surface.cmds])
        return out

    @staticmethod
    def smoothscale(surface, size):
        if isinstance(size, (tuple, list)):
            nw, nh = int(size[0]), int(size[1])
        else:
            nw, nh = int(size), int(size)
        if nw < 1:
            nw = 1
        if nh < 1:
            nh = 1
        out = Surface((nw, nh))
        out.cmds.append(["S", nw, nh, surface.w, surface.h, surface.cmds])
        return out

    @staticmethod
    def scale(surface, size):
        return _Transform.smoothscale(surface, size)


# ---------------------------------------------------------------------------
# pygame.image
# ---------------------------------------------------------------------------
class _Image(object):
    @staticmethod
    def load(path):
        return Surface((16, 16))

    @staticmethod
    def save(surface, path, namehint=""):
        try:
            import js
            payload = json.dumps({"w": surface.w, "h": surface.h, "c": surface.cmds},
                                 ensure_ascii=False, separators=(",", ":"))
            nm = str(path).replace("\\", "/").rsplit("/", 1)[-1]
            js.__cSavePng(payload, nm)
            return True
        except Exception:
            return False

    @staticmethod
    def tostring(surface, fmt, flipped=False):
        return b""

    @staticmethod
    def tobytes(surface, fmt, flipped=False):
        return b""


# ---------------------------------------------------------------------------
# 状态量
# ---------------------------------------------------------------------------
_SCREEN = None
_W = 1280
_H = 800
_MX = 0
_MY = 0
_MODS = 0
_NOW = 0.0
_CUR_EVENTS = []


class _Display(object):
    @staticmethod
    def init():
        pass

    @staticmethod
    def quit():
        pass

    @staticmethod
    def set_mode(size, flags=0, depth=0, **kw):
        global _SCREEN, _W, _H
        w = int(size[0]) if size else _W
        h = int(size[1]) if size else _H
        if w < 1:
            w = 1
        if h < 1:
            h = 1
        if _SCREEN is None or _SCREEN.w != w or _SCREEN.h != h:
            _SCREEN = Surface((w, h))
            _W, _H = w, h
        return _SCREEN

    @staticmethod
    def get_surface():
        return _SCREEN

    @staticmethod
    def flip():
        pass

    @staticmethod
    def update(*a, **k):
        pass

    @staticmethod
    def set_caption(*a, **k):
        pass

    @staticmethod
    def set_icon(*a, **k):
        pass

    @staticmethod
    def set_allow_drop_file(*a, **k):
        pass

    @staticmethod
    def iconify():
        pass

    @staticmethod
    def get_wm_info():
        return {}

    @staticmethod
    def Info():
        return types.SimpleNamespace(current_w=_W, current_h=_H)


# ---------------------------------------------------------------------------
# 事件
# ---------------------------------------------------------------------------
KEYDOWN = 768
KEYUP = 769
TEXTINPUT = 771
MOUSEMOTION = 1024
MOUSEBUTTONDOWN = 1025
MOUSEBUTTONUP = 1026
MOUSEWHEEL = 1027
QUIT = 256
VIDEORESIZE = 32779
DROPFILE = 4096
WINDOWDROP = 4097
DROPBEGIN = 4098
DROPCOMPLETE = 4099

KMOD_LSHIFT = 1
KMOD_RSHIFT = 2
KMOD_SHIFT = 3
KMOD_LCTRL = 64
KMOD_RCTRL = 128
KMOD_CTRL = 192
KMOD_LALT = 256
KMOD_RALT = 512
KMOD_ALT = 768
KMOD_CAPS = 8192
KMOD_NUM = 4096


class _Event(object):
    def __init__(self, type_, data=None, **kw):
        self.type = int(type_)
        d = {}
        if isinstance(data, dict):
            d.update(data)
        if kw:
            d.update(kw)
        for k, v in d.items():
            setattr(self, k, v)
        self.dict = d

    def __repr__(self):
        return "Event(%s)" % self.dict


class _EventMod(object):
    Event = _Event

    @staticmethod
    def get(*a, **k):
        return list(_CUR_EVENTS)

    @staticmethod
    def clear(*a, **k):
        del _CUR_EVENTS[:]

    @staticmethod
    def pump():
        pass

    @staticmethod
    def post(ev):
        _CUR_EVENTS.append(ev)
        return True

    @staticmethod
    def push(ev):
        _CUR_EVENTS.append(ev)

    @staticmethod
    def wait(*a, **k):
        return _Event(QUIT)


# ---------------------------------------------------------------------------
# 键常量
# ---------------------------------------------------------------------------
def _build_keys():
    d = {}
    for ch in "abcdefghijklmnopqrstuvwxyz":
        d[ch] = ord(ch)
    for ch in "0123456789":
        d[ch] = ord(ch)
    d.update({
        "return": 13, "backspace": 8, "tab": 9, "escape": 27, "space": 32,
        "delete": 127, "kp_enter": 300, "slash": 47, "period": 46, "comma": 44,
        "minus": 45, "equals": 61, "semicolon": 59, "leftbracket": 91,
        "rightbracket": 93, "backslash": 92, "quote": 39, "backquote": 96,
        "left": 301, "right": 302, "up": 303, "down": 304, "home": 305,
        "end": 306, "pageup": 307, "pagedown": 308, "insert": 309,
        "f1": 310, "f2": 311, "f3": 312, "f4": 313, "f5": 314, "f6": 315,
        "f7": 316, "f8": 317, "f9": 318, "f10": 319, "f11": 320, "f12": 321,
    })
    for i in range(10):
        d["kp" + str(i)] = 330 + i
    return d


_KEYS_BY_NAME = _build_keys()


class _Key(object):
    @staticmethod
    def get_mods():
        return _MODS

    @staticmethod
    def get_pressed():
        return _Pressed()

    @staticmethod
    def start_text_input(*a, **k):
        pass

    @staticmethod
    def stop_text_input(*a, **k):
        pass

    @staticmethod
    def set_text_input_rect(*a, **k):
        pass

    @staticmethod
    def set_repeat(*a, **k):
        pass

    @staticmethod
    def name(code):
        for k, v in _KEYS_BY_NAME.items():
            if v == code:
                return k
        return ""


class _Pressed(object):
    def __getitem__(self, k):
        return False


class _Mouse(object):
    @staticmethod
    def get_pos():
        return (_MX, _MY)

    @staticmethod
    def get_pressed(*a):
        return (False, False, False)

    @staticmethod
    def set_cursor(*a, **k):
        pass

    @staticmethod
    def set_visible(*a):
        pass

    @staticmethod
    def set_pos(x, y):
        pass


class _Clock(object):
    def tick(self, fps=0):
        return 0

    def tick_busy_loop(self, fps=0):
        return 0

    def get_time(self):
        return 16

    def get_rawtime(self):
        return 0

    def get_fps(self):
        return 60.0


class _Time(object):
    @staticmethod
    def get_ticks():
        return int(_NOW * 1000)

    @staticmethod
    def Clock():
        return _Clock()

    @staticmethod
    def delay(ms):
        return int(ms)

    @staticmethod
    def wait(ms):
        return int(ms)


class _Sound(object):
    def __init__(self, *a, **k):
        pass

    def play(self, *a, **k):
        return None

    def stop(self):
        pass

    def fadeout(self, *a, **k):
        pass

    def set_volume(self, *a, **k):
        pass

    def get_length(self):
        return 0.2


class _Mixer(object):
    @staticmethod
    def init(*a, **k):
        return None

    @staticmethod
    def quit(*a, **k):
        pass

    @staticmethod
    def pre_init(*a, **k):
        pass

    @staticmethod
    def get_init():
        return (44100, -16, 2)

    @staticmethod
    def pause():
        pass

    @staticmethod
    def unpause():
        pass

    @staticmethod
    def stop():
        pass

    Sound = _Sound


# 模块装配
_pygame = types.ModuleType("pygame")
_pygame.Rect = Rect
_pygame.Surface = Surface
_pygame.draw = _Draw
_pygame.font = _FontMod
_pygame.transform = _Transform
_pygame.image = _Image
_pygame.display = _Display
_pygame.event = _EventMod
_pygame.key = _Key
_pygame.mouse = _Mouse
_pygame.time = _Time
_pygame.mixer = _Mixer
_pygame.error = RuntimeError
_pygame.SRCALPHA = 65536
_pygame.RESIZABLE = 16
_pygame.NOFRAME = 32
_pygame.FULLSCREEN = 0
_pygame.DOUBLEBUF = 0
_pygame.SYSTEM_CURSOR_ARROW = 1
_pygame.SYSTEM_CURSOR_IBEAM = 2
_pygame.VIDEORESIZE = VIDEORESIZE
_pygame.QUIT = QUIT
_pygame.KEYDOWN = KEYDOWN
_pygame.KEYUP = KEYUP
_pygame.TEXTINPUT = TEXTINPUT
_pygame.MOUSEMOTION = MOUSEMOTION
_pygame.MOUSEBUTTONDOWN = MOUSEBUTTONDOWN
_pygame.MOUSEBUTTONUP = MOUSEBUTTONUP
_pygame.MOUSEWHEEL = MOUSEWHEEL
_pygame.DROPFILE = DROPFILE
_pygame.WINDOWDROP = WINDOWDROP
_pygame.DROPBEGIN = DROPBEGIN
_pygame.DROPCOMPLETE = DROPCOMPLETE
_pygame.KMOD_LSHIFT = KMOD_LSHIFT
_pygame.KMOD_RSHIFT = KMOD_RSHIFT
_pygame.KMOD_SHIFT = KMOD_SHIFT
_pygame.KMOD_LCTRL = KMOD_LCTRL
_pygame.KMOD_RCTRL = KMOD_RCTRL
_pygame.KMOD_CTRL = KMOD_CTRL
_pygame.KMOD_LALT = KMOD_LALT
_pygame.KMOD_RALT = KMOD_RALT
_pygame.KMOD_ALT = KMOD_ALT
_pygame.KMOD_CAPS = KMOD_CAPS
_pygame.KMOD_NUM = KMOD_NUM
for _k, _v in _KEYS_BY_NAME.items():
    if len(_k) == 1:
        setattr(_pygame, "K_" + _k, _v)
    else:
        setattr(_pygame, "K_" + _k.upper(), _v)

_pygame.init = lambda *a, **k: (6, 0)
_pygame.quit = lambda *a, **k: None
_pygame.display.init = lambda *a, **k: None
_pygame.display.quit = lambda *a, **k: None

sys.modules["pygame"] = _pygame
for _sub in ("font", "draw", "image", "display", "event", "mouse", "key", "time",
             "transform", "mixer", "locals", "joystick", "gfxdraw", "mask", "math"):
    _sm = types.ModuleType("pygame." + _sub)
    _obj = getattr(_pygame, _sub, None)
    if _obj is not None:
        for _n in dir(_obj):
            if not _n.startswith("__"):
                try:
                    setattr(_sm, _n, getattr(_obj, _n))
                except Exception:
                    pass
    sys.modules["pygame." + _sub] = _sm
try:
    sys.modules["pygame"].locals = sys.modules["pygame.locals"]
except Exception:
    pass


# ---------------------------------------------------------------------------
# 浏览器驱动接口（供网页端 py_runtime.js 调用）
# ---------------------------------------------------------------------------
_WEB_ST = {"st": None}


def _sim():
    return sys.modules.get("__main__")


def web_meta():
    keys = {"keys": dict(_KEYS_BY_NAME),
            "mods": {"shift": KMOD_SHIFT, "ctrl": KMOD_CTRL, "alt": KMOD_ALT},
            "ev": {"kd": KEYDOWN, "ku": KEYUP, "ti": TEXTINPUT, "mm": MOUSEMOTION,
                   "md": MOUSEBUTTONDOWN, "mu": MOUSEBUTTONUP, "wh": MOUSEWHEEL}}
    return json.dumps(keys, ensure_ascii=False)


# ---------------------------------------------------------------------------
# 系统「另存为 / 打开」对话框（Chrome / Edge 的 File System Access API）
# 桌面版调的是 Windows 的 GetSaveFileNameW；网页里调不了 Win32，但 Chrome 允许
# 网页请求浏览器弹出同一个 Windows 系统文件对话框，把用户选中的文件真写进硬盘。
# JS 侧实现见 app.js 的 window.CircuitFS；不支持时自动退回窗口内自绘保存框。
# ---------------------------------------------------------------------------
_WEB_FILE = {"installed": False, "save_orig": None, "load_orig": None}


def _web_fs_supported():
    try:
        import js
        fs = getattr(js, "CircuitFS", None)
        return bool(fs is not None and fs.supported())
    except Exception:
        return False


def _web_fs_call(method, *args):
    try:
        import js
        fs = getattr(js, "CircuitFS", None)
        if fs is None or not bool(fs.supported()):
            return False
        fn = getattr(fs, method)
        fn(*args)
        return True
    except Exception:
        return False


def _web_circuit_json(st):
    return json.dumps({"components": st["comps"], "wires": st["wires"],
                       "belts": st.get("belts", []),
                       "level": st.get("level", 1)},
                      ensure_ascii=False, indent=1)


def _web_safe_name(name):
    base = os.path.basename(str(name or "").replace("\\", "/")) or "电路存档.circuit"
    out = []
    for ch in base[:80]:
        out.append("_" if (ch in '\\/:*?"<>|' or ord(ch) < 32) else ch)
    base = "".join(out).strip(". ") or "电路存档.circuit"
    if not base.lower().endswith((".circuit", ".json")):
        base += ".circuit"
    return base


def _install_web_files(sim):
    """在网页里把 core 的保存 / 读取换成「系统文件对话框」优先的版本。"""
    if _WEB_FILE["installed"]:
        return
    _WEB_FILE["installed"] = True
    _WEB_FILE["save_orig"] = getattr(sim, "save_circuit", None)
    _WEB_FILE["load_orig"] = getattr(sim, "load_circuit", None)

    def web_save_circuit(st=None):
        if st is None:
            st = _WEB_ST.get("st")
        if st is None:
            return False
        st["recent_open"] = False
        st["help"] = False
        st["task_open"] = False
        cur = st.get("current_file") or ""
        # 虚拟盘（浏览器内存）里已有的存档：照桌面版直接覆盖，不弹框
        if cur and not cur.startswith("/web/") and os.path.isfile(cur):
            return _WEB_FILE["save_orig"](st)
        if not _web_fs_supported():
            return _WEB_FILE["save_orig"](st)
        try:
            data = _web_circuit_json(st)
        except Exception:
            return _WEB_FILE["save_orig"](st)
        name = "电路存档.circuit"
        if cur:
            b = os.path.basename(cur)
            if b and b not in (".", "/"):
                name = b
        _web_fs_call("save", name, data)
        return True

    def web_load_circuit(st=None):
        if st is None:
            st = _WEB_ST.get("st")
        if st is None:
            return False
        st["recent_open"] = False
        st["help"] = False
        st["task_open"] = False
        if not _web_fs_supported() or not _web_fs_call("open"):
            return _WEB_FILE["load_orig"](st)
        return True

    sim.save_circuit = web_save_circuit
    sim.load_circuit = web_load_circuit


def web_file_cb(kind, name=""):
    """app.js 的系统对话框回调：保存完成 / 取消 / 失败。"""
    sim = _sim()
    st = _WEB_ST.get("st")
    if sim is None or st is None:
        return
    name = str(name or "")
    try:
        if kind == "saved":
            st["current_file"] = "/web/" + (name or "电路存档.circuit")
            st["last_dir"] = "/web"
            sim.toast(st, "已保存：%s" % (name or "电路存档.circuit"), 2.5)
        elif kind == "canceled":
            sim.toast(st, "已取消保存", 1.2)
        elif kind == "canceled_open":
            sim.toast(st, "已取消", 1.2)
        elif kind == "failed_open":
            sim.toast(st, "打开失败：%s" % (name or "未知错误"), 3.5)
        elif kind == "failed":
            sim.toast(st, "保存失败：%s" % (name or "未知错误"), 3.0)
        elif kind == "unavailable":
            sim.toast(st, "系统另存为窗口没能打开，已改用窗口内保存框", 2.6)
            orig = _WEB_FILE.get("save_orig")
            if orig:
                orig(st)
        elif kind == "unavailable_open":
            sim.toast(st, "系统打开窗口没能打开，已改用窗口内读取框", 2.4)
            orig = _WEB_FILE.get("load_orig")
            if orig:
                orig(st)
    except Exception:
        pass


def web_file_open(text, name=""):
    """app.js 的系统「打开」对话框选好文件后，把内容交回来走桌面版 read_circuit。"""
    sim = _sim()
    st = _WEB_ST.get("st")
    if sim is None or st is None:
        return
    base = _web_safe_name(name)
    tmp = "/tmp/" + base
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(str(text or ""))
        ok = sim.read_circuit(st, tmp)
    except Exception as exc:
        ok = False
        try:
            sim.toast(st, "打开失败：%s" % exc, 3.5)
        except Exception:
            pass
    try:
        sim.drop_recent(tmp)
    except Exception:
        pass
    if ok:
        st["current_file"] = "/web/" + base
        st["last_dir"] = "/web"
    try:
        os.remove(tmp)
    except Exception:
        pass


def web_boot(w, h, code):
    sim = _sim()
    global _SCREEN, _W, _H
    _W, _H = int(w), int(h)
    _SCREEN = Surface((_W, _H))
    try:
        sim.pygame.init()
    except Exception:
        pass
    st = sim.new_state()
    st["level_pick"] = None
    st["_screen_size"] = (_W, _H)
    try:
        sim.apply_prefs_to_state(st)
    except Exception:
        pass
    _WEB_ST["st"] = st
    try:
        _install_web_files(sim)
    except Exception:
        pass
    if code:
        try:
            web_decode(code, "")
        except Exception:
            pass
    return web_meta()


def web_decode(code, label=""):
    sim = _sim()
    st = _WEB_ST.get("st")
    if st is None:
        return False
    code = str(code or "").strip()
    if not code:
        return False
    pad = "=" * (-len(code) % 4)
    raw = zlib.decompress(base64.urlsafe_b64decode(code + pad))
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict):
        raise ValueError("数据格式不正确")
    tmp = "/tmp/_web_url.circuit"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"components": data.get("c", []), "wires": data.get("w", []),
                   "belts": data.get("b", []), "level": data.get("l", 1)}, f,
                  ensure_ascii=False)
    try:
        ok = sim.read_circuit(st, tmp)
    finally:
        try:
            os.remove(tmp)
        except Exception:
            pass
    st["current_file"] = None
    if ok and label:
        try:
            sim.toast(st, label, 3.0)
        except Exception:
            pass
    else:
        st["toast"] = ("", 0)
    return bool(ok)


def web_encode():
    st = _WEB_ST.get("st")
    if st is None:
        return ""
    payload = {"c": st.get("comps", []), "w": st.get("wires", []),
               "b": st.get("belts", []), "l": st.get("level", 1)}
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return base64.urlsafe_b64encode(zlib.compress(raw, 9)).decode("ascii").rstrip("=")


def _pygame_event(d):
    t = d.get("t")
    if t == "kd":
        k = _KEYS_BY_NAME.get(str(d.get("k") or ""), 0)
        return _Event(KEYDOWN, {"key": k, "mod": int(d.get("mod", 0)),
                                "unicode": str(d.get("u", "")), "scancode": 0})
    if t == "ku":
        k = _KEYS_BY_NAME.get(str(d.get("k") or ""), 0)
        return _Event(KEYUP, {"key": k, "mod": int(d.get("mod", 0)), "scancode": 0})
    if t == "ti":
        return _Event(TEXTINPUT, {"text": str(d.get("text", ""))})
    if t == "md":
        return _Event(MOUSEBUTTONDOWN, {"pos": (int(d.get("x", 0)), int(d.get("y", 0))),
                                        "button": int(d.get("b", 1)), "touch": False})
    if t == "mu":
        return _Event(MOUSEBUTTONUP, {"pos": (int(d.get("x", 0)), int(d.get("y", 0))),
                                      "button": int(d.get("b", 1)), "touch": False})
    if t == "mm":
        bs = d.get("bs") or [0, 0, 0]
        return _Event(MOUSEMOTION, {"pos": (int(d.get("x", 0)), int(d.get("y", 0))),
                                    "rel": (int(d.get("rx", 0)), int(d.get("ry", 0))),
                                    "buttons": (bool(bs[0]), bool(bs[1]), bool(bs[2])),
                                    "touch": False})
    if t == "wh":
        y = int(d.get("y", 0))
        return _Event(MOUSEWHEEL, {"x": int(d.get("x", 0)), "y": y, "flipped": False,
                                   "which": 0, "precise_x": float(d.get("x", 0)),
                                   "precise_y": float(y)})
    if t == "quit":
        return _Event(QUIT)
    return None


def web_tick(events_json, mx, my, mods, now):
    sim = _sim()
    st = _WEB_ST.get("st")
    global _MX, _MY, _MODS, _NOW
    _MX = int(mx)
    _MY = int(my)
    _MODS = int(mods)
    _NOW = float(now)
    state = _WEB_ST
    state["err"] = ""
    evs = []
    try:
        if events_json:
            evs = json.loads(events_json)
    except Exception:
        evs = []
    del _CUR_EVENTS[:]
    for d in evs:
        try:
            e = _pygame_event(d)
        except Exception:
            e = None
        if e is None:
            continue
        _CUR_EVENTS.append(e)
        try:
            sim.handle_event(e, st, _SCREEN)
        except Exception as exc:
            state["err"] = "handle_event: " + traceback.format_exc()
            try:
                sim.cancel_interaction(st)
                sim.toast(st, "操作未完成，已重置可继续：%s" % exc, 3.0)
            except Exception:
                pass
    del _CUR_EVENTS[:]
    try:
        sim._txt_repeat_tick(st)
    except Exception:
        pass
    try:
        if st.get("running") and (st.get("dirty") or st.get("has_storage")):
            sp = max(0.25, min(4.0, float(st.get("sim_speed", 1.0))))
            acc = st.get("_speed_acc", 0.0) + sp
            nsteps = int(acc)
            st["_speed_acc"] = acc - nsteps
            for _ in range(min(nsteps, 8)):
                sim.recompute(st, advance=True)
    except Exception:
        pass
    try:
        _SCREEN.cmds = []
        _SCREEN.clip = None
    except Exception:
        pass
    try:
        sim.draw_frame(_SCREEN, st, _NOW)
    except Exception as exc:
        state["err"] = "draw_frame: " + traceback.format_exc()
        try:
            sim.cancel_interaction(st)
            _SCREEN.cmds = []
            _SCREEN.clip = None
            sim.draw_frame(_SCREEN, st, _NOW)
        except Exception:
            _SCREEN.cmds = [["F", [18, 20, 24], [0, 0, _SCREEN.w, _SCREEN.h]]]
    try:
        sim.update_search_cursor(st)
    except Exception:
        pass
    return json.dumps({"w": _SCREEN.w, "h": _SCREEN.h, "c": _SCREEN.cmds,
                       "e": state.get("err", "")},
                      ensure_ascii=False, separators=(",", ":"))
