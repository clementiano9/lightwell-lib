#!/usr/bin/env python3
"""WCAG 2 contrast check for ux-steps/design-tokens.css. Exit 1 if any text pair < 4.5 or graphic pair < 3."""
import re, sys, pathlib

css = pathlib.Path(__file__).resolve().parent.parent.joinpath("design-tokens.css").read_text()

def block(selector_pattern):
    m = re.search(selector_pattern + r"\s*\{(.*?)\n\}", css, re.S)
    return dict(re.findall(r"--([\w-]+):\s*(#[0-9A-Fa-f]{6})\s*;", m.group(1)))

light = block(r"\n:root")
dark = {**light, **block(r':root\[data-theme="dark"\]')}

def rgb(h): h = h.lstrip("#"); return [int(h[i:i + 2], 16) for i in (0, 2, 4)]
def lin(c): c /= 255; return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
def lum(h): r, g, b = (lin(c) for c in rgb(h)); return 0.2126 * r + 0.7152 * g + 0.0722 * b
def cr(a, b):
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)

TEXT, GRAPHIC, INFO = 4.5, 3.0, 0.0
pairs = [
    ("ink", "paper", TEXT), ("ink", "glass", TEXT), ("ink", "ledge", TEXT),
    ("ink-2", "paper", TEXT), ("ink-2", "glass", TEXT), ("ink-2", "ledge", TEXT),
    ("ink-3", "paper", TEXT), ("ink-3", "glass", TEXT), ("ink-3", "ledge", TEXT),
    ("live", "paper", TEXT), ("live", "glass", TEXT), ("live", "ledge", TEXT),
    ("pencil", "paper", TEXT), ("pencil", "glass", TEXT), ("pencil", "ledge", TEXT),
    ("failed", "paper", TEXT), ("failed", "glass", TEXT), ("failed", "ledge", TEXT),
    ("latent-ink", "latent", TEXT),
    ("ink", "select", TEXT), ("live", "select", TEXT),
    ("live", "paper", GRAPHIC), ("live", "glass", GRAPHIC),
    ("ink-3", "glass", GRAPHIC), ("latent-ink", "latent", GRAPHIC),
    ("glass", "paper", INFO), ("rule", "paper", INFO), ("latent", "glass", INFO), ("ink-3", "latent", INFO),
]

bad = 0
for name, theme in (("light", light), ("dark", dark)):
    print(f"== {name}")
    for k in ("paper", "glass", "ledge", "rule", "ink", "ink-2", "ink-3", "latent", "latent-ink", "live", "pencil", "failed", "select"):
        print(f"  {k:11}{theme[k].upper()}")
    for fg, bg, need in pairs:
        r = cr(theme[fg], theme[bg])
        kind = "text" if need == TEXT else "graphic" if need == GRAPHIC else "info"
        ok = r >= need
        if not ok:
            bad += 1
        print(f"  {fg:10} on {bg:7} {r:6.2f}  {kind:8}{'' if ok else '  FAIL (needs ' + str(need) + ')'}")
print(f"\nfailures: {bad}")
sys.exit(1 if bad else 0)
