# -*- coding: utf-8 -*-
"""把 core.py 转成可在 macOS 独立运行的 core_mac.py，并生成 .icns 所需图标集。
仅用于 GitHub Actions 的 macOS 云构建，不修改仓库中的 core.py。
"""
import os
from PIL import Image

MAC_FONT = '''def _mac_font(sz, bold=False, mono=False):
    """macOS 系统自带中文字体，避免中文显示为方块。"""
    if sys.platform != "darwin":
        return None
    cands = (
        ["/System/Library/Fonts/PingFang.ttc",
         "/System/Library/Fonts/Hiragino Sans GB.ttc",
         "/System/Library/Fonts/STHeiti Medium.ttc",
         "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"]
        if not mono else
        ["/System/Library/Fonts/Supplemental/Courier New.ttf",
         "/System/Library/Fonts/Menlo.ttc"]
    )
    for p in cands:
        if os.path.exists(p):
            try:
                f = pygame.font.Font(p, sz)
                f.set_bold(bool(bold))
                return f
            except Exception:
                pass
    return None


'''

MAC_DIALOG = '''    file_dialog.last_error = None
    if os.name != "nt":
        try:
            import tkinter as _tk
            from tkinter import filedialog as _fd
            _root = _tk.Tk()
            _root.withdraw()
            _types = ([("电路存档", "*.circuit"), ("所有文件", "*.*")] if kind == "circuit"
                      else [("图片", "*.png"), ("所有文件", "*.*")])
            _kw = {"initialdir": initial_dir} if initial_dir else {}
            if save:
                _ext = ".circuit" if kind == "circuit" else ".png"
                _res = _fd.asksaveasfilename(title="保存电路", defaultextension=_ext,
                                             initialfile=default_name, filetypes=_types, **_kw)
            else:
                _res = _fd.askopenfilename(title="打开电路", filetypes=_types, **_kw)
            _root.destroy()
            return _res or None
        except Exception as _e:
            file_dialog.last_error = str(_e)
            return None
    hwnd = _owner_hwnd()'''

OLD_GET = '''def get_font(size, bold=False):'''
OLD_FONT1 = '''        FONT_CACHE[key] = pygame.font.SysFont(
            "microsoftyahei,simhei,notosanscjksc,simsun", sz, bold=bold)'''
NEW_FONT1 = '''        FONT_CACHE[key] = _mac_font(sz, bold=bold) or pygame.font.SysFont(
            "microsoftyahei,simhei,notosanscjksc,simsun,pingfangsc,heiti sc", sz, bold=bold)'''
OLD_FONT2 = '''        if digital:
            f = pygame.font.SysFont("consolas,dejavusansmono,couriernew", int(size), bold=bold)
        else:
            f = pygame.font.SysFont("microsoftyahei,simhei,notosanscjksc,simsun",
                                    int(size), bold=bold)'''
NEW_FONT2 = '''        if digital:
            f = _mac_font(int(size), bold=bold, mono=True) or pygame.font.SysFont("consolas,dejavusansmono,couriernew", int(size), bold=bold)
        else:
            f = _mac_font(int(size), bold=bold) or pygame.font.SysFont("microsoftyahei,simhei,notosanscjksc,simsun",
                                    int(size), bold=bold)'''
OLD_DIALOG = '''    file_dialog.last_error = None
    if os.name != "nt":
        file_dialog.last_error = "非 Windows 系统"
        return None
    hwnd = _owner_hwnd()'''


def main():
    src = open("core.py", encoding="utf-8").read()
    for marker, old, new in (
        ("get_font", OLD_GET, MAC_FONT + OLD_GET),
        ("font1", OLD_FONT1, NEW_FONT1),
        ("font2", OLD_FONT2, NEW_FONT2),
        ("file_dialog", OLD_DIALOG, MAC_DIALOG),
    ):
        assert old in src, "patch marker missing: " + marker
        assert src.count(old) == 1, "patch marker not unique: " + marker
        src = src.replace(old, new, 1)
    open("core_mac.py", "w", encoding="utf-8").write(src)
    print("core_mac.py written:", len(src))

    im = Image.open("mac_icon.png").convert("RGBA").resize((1024, 1024), Image.LANCZOS)
    os.makedirs("mac_icon.iconset", exist_ok=True)
    for s in (16, 32, 128, 256, 512):
        im.resize((s, s), Image.LANCZOS).save("mac_icon.iconset/icon_%dx%d.png" % (s, s))
        im.resize((s * 2, s * 2), Image.LANCZOS).save("mac_icon.iconset/icon_%dx%d@2x.png" % (s, s))
    print("iconset ready")


if __name__ == "__main__":
    main()
