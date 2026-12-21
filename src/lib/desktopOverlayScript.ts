/**
 * Generates a self-contained, zero-dependency Python (Tkinter) transparent
 * always-on-top desktop annotation overlay so students can write directly
 * over ANY native application outside the browser (PowerPoint, Word, Zoom,
 * PDF viewers, etc.) on Windows, macOS, and Linux.
 */

export function buildDesktopOverlayPythonScript(): string {
  return `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
كتبي — أداة الكتابة على الشاشة فوق أي تطبيق خارج المتصفح
تشغيل سريع بدون أي مكتبات خارجية:
  python kutubi_desktop_overlay.py
"""

import sys
import tkinter as tk

TRANSPARENT_KEY = "#010203"
BG_DARK = "#121620"
GOLD = "#D4B47C"
NAVY = "#142544"
LIGHT = "#F2EFE8"

COLORS = [
    ("#EF4444", "أحمر"),
    ("#2563EB", "أزرق"),
    ("#059669", "أخضر"),
    ("#F59E0B", "ذهبي"),
    ("#111827", "أسود"),
    ("#FFFFFF", "أبيض"),
]


class KutubiDesktopOverlay:
    def __init__(self):
        self.root = tk.Tk()
        self.root.title("كتبي — اكتب فوق الشاشة")
        self.root.attributes("-topmost", True)
        self.root.overrideredirect(True)

        w = self.root.winfo_screenwidth()
        h = self.root.winfo_screenheight()
        self.root.geometry(f"{w}x{h}+0+0")

        # True transparent overlay window on Windows; translucent fallback elsewhere
        self.is_windows = sys.platform.startswith("win")
        if self.is_windows:
            self.root.config(bg=TRANSPARENT_KEY)
            self.root.attributes("-transparentcolor", TRANSPARENT_KEY)
            self.canvas_bg = TRANSPARENT_KEY
        else:
            self.root.attributes("-alpha", 0.35)
            self.canvas_bg = "#FFFFFF"

        self.canvas = tk.Canvas(
            self.root,
            width=w,
            height=h,
            bg=self.canvas_bg,
            highlightthickness=0,
            cursor="crosshair",
        )
        self.canvas.pack(fill=tk.BOTH, expand=True)

        self.tool = "pen"
        self.color = "#EF4444"
        self.pen_size = 4
        self.eraser_radius = 18
        self.draw_enabled = True
        self.last_x = None
        self.last_y = None
        self.strokes = []
        self.current_stroke = []

        self.canvas.bind("<ButtonPress-1>", self.on_down)
        self.canvas.bind("<B1-Motion>", self.on_move)
        self.canvas.bind("<ButtonRelease-1>", self.on_up)
        self.root.bind("<Escape>", lambda _e: self.root.destroy())
        self.root.bind("<Control-z>", lambda _e: self.undo())

        self.build_toolbar()

    def build_toolbar(self):
        self.bar = tk.Toplevel(self.root)
        self.bar.title("أدوات كتبي")
        self.bar.attributes("-topmost", True)
        self.bar.overrideredirect(True)
        self.bar.config(bg=BG_DARK, highlightbackground=GOLD, highlightthickness=1)

        sw = self.root.winfo_screenwidth()
        bar_w = 560
        bar_h = 48
        self.bar.geometry(f"{bar_w}x{bar_h}+{(sw - bar_w)//2}+18")

        self.bar.bind("<ButtonPress-1>", self.start_drag_bar)
        self.bar.bind("<B1-Motion>", self.drag_bar)

        row = tk.Frame(self.bar, bg=BG_DARK)
        row.pack(fill=tk.BOTH, expand=True, padx=8, pady=6)

        self.btn_pen = self._btn(row, "قلم", lambda: self.set_tool("pen"), active=True)
        self.btn_pen.pack(side=tk.RIGHT, padx=2)

        self.btn_eraser = self._btn(row, "ممحاة", lambda: self.set_tool("eraser"))
        self.btn_eraser.pack(side=tk.RIGHT, padx=2)

        self.btn_toggle = self._btn(row, "إيقاف الرسم", self.toggle_draw_mode)
        self.btn_toggle.pack(side=tk.RIGHT, padx=4)

        self._btn(row, "تراجع", self.undo).pack(side=tk.RIGHT, padx=2)
        self._btn(row, "مسح", self.clear_all).pack(side=tk.RIGHT, padx=2)
        self._btn(row, "إغلاق", self.root.destroy, danger=True).pack(side=tk.LEFT, padx=2)

        for hex_col, _name in COLORS:
            swatch = tk.Button(
                row,
                bg=hex_col,
                activebackground=hex_col,
                width=2,
                height=1,
                relief=tk.FLAT,
                bd=1,
                command=lambda c=hex_col: self.set_color(c),
            )
            swatch.pack(side=tk.LEFT, padx=2)

        self.size_var = tk.IntVar(value=4)
        scale = tk.Scale(
            row,
            from_=2,
            to=24,
            orient=tk.HORIZONTAL,
            variable=self.size_var,
            showvalue=False,
            length=64,
            bg=BG_DARK,
            fg=LIGHT,
            highlightthickness=0,
            troughcolor="#263042",
            command=self.on_size_change,
        )
        scale.pack(side=tk.LEFT, padx=4)

    def _btn(self, parent, label, cmd, active=False, danger=False):
        bg = "#B91C1C" if danger else (GOLD if active else NAVY)
        fg = "#FFFFFF" if danger else (BG_DARK if active else LIGHT)
        return tk.Button(
            parent,
            text=label,
            command=cmd,
            bg=bg,
            fg=fg,
            activebackground=GOLD,
            activeforeground=BG_DARK,
            relief=tk.FLAT,
            padx=8,
            pady=3,
            font=("Segoe UI", 9, "bold"),
            cursor="hand2",
        )

    def start_drag_bar(self, event):
        self._bx = event.x
        self._by = event.y

    def drag_bar(self, event):
        nx = self.bar.winfo_x() + (event.x - self._bx)
        ny = self.bar.winfo_y() + (event.y - self._by)
        self.bar.geometry(f"+{nx}+{ny}")

    def set_tool(self, tool):
        self.tool = tool
        self.btn_pen.config(bg=GOLD if tool == "pen" else NAVY, fg=BG_DARK if tool == "pen" else LIGHT)
        self.btn_eraser.config(bg=GOLD if tool == "eraser" else NAVY, fg=BG_DARK if tool == "eraser" else LIGHT)
        self.canvas.config(cursor="circle" if tool == "eraser" else "crosshair")

    def set_color(self, hex_col):
        self.color = hex_col
        self.set_tool("pen")

    def on_size_change(self, val):
        v = int(float(val))
        self.pen_size = v
        self.eraser_radius = max(10, v * 3)

    def toggle_draw_mode(self):
        self.draw_enabled = not self.draw_enabled
        if self.draw_enabled:
            self.root.deiconify()
            self.btn_toggle.config(text="إيقاف الرسم", bg=NAVY, fg=LIGHT)
        else:
            # Temporarily hide overlay so user can click apps underneath freely
            self.root.withdraw()
            self.btn_toggle.config(text="متابعة الرسم", bg=GOLD, fg=BG_DARK)

    def on_down(self, event):
        self.last_x, self.last_y = event.x, event.y
        self.current_stroke = []
        if self.tool == "eraser":
            self.erase_at(event.x, event.y)

    def on_move(self, event):
        if self.last_x is None or self.last_y is None:
            self.last_x, self.last_y = event.x, event.y
            return
        if self.tool == "pen":
            item = self.canvas.create_line(
                self.last_x,
                self.last_y,
                event.x,
                event.y,
                fill=self.color,
                width=self.pen_size,
                capstyle=tk.ROUND,
                smooth=True,
            )
            self.current_stroke.append(item)
        else:
            self.erase_at(event.x, event.y)
        self.last_x, self.last_y = event.x, event.y

    def on_up(self, _event):
        if self.current_stroke:
            self.strokes.append(self.current_stroke)
            self.current_stroke = []
        self.last_x = None
        self.last_y = None

    def erase_at(self, x, y):
        r = self.eraser_radius
        hits = self.canvas.find_overlapping(x - r, y - r, x + r, y + r)
        for item in hits:
            self.canvas.delete(item)

    def undo(self):
        if not self.strokes:
            return
        for item in self.strokes.pop():
            self.canvas.delete(item)

    def clear_all(self):
        self.canvas.delete("all")
        self.strokes.clear()

    def run(self):
        self.root.mainloop()


if __name__ == "__main__":
    KutubiDesktopOverlay().run()
`;
}

export function downloadDesktopOverlayScript(): void {
  const code = buildDesktopOverlayPythonScript();
  const blob = new Blob([code], { type: 'text/x-python;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'kutubi_desktop_overlay.py';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
