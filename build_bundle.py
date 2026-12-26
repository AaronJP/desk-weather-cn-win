#!/usr/bin/env python3
# 把 Linux 版零改动的 CommonJS 模块各自包进 IIFE，避免多个 <script> 共享全局作用域时常量重名
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")
MODULES = ["astro", "cities_cn", "lang", "icons", "weather"]

parts = [
    "// 由 build_bundle.py 自动生成：逐个包裹原版模块，源码零改动\n",
]
for name in MODULES:
    text = open(os.path.join(SRC, name + ".js"), encoding="utf-8").read()
    parts.append(f'(function () {{\n  window.__begin("./{name}");\n{text}\n  window.__end();\n}})();\n')

out = os.path.join(SRC, "bundle.js")
open(out, "w", encoding="utf-8").write("\n".join(parts))
print("已生成", out, os.path.getsize(out), "bytes; 模块:", ", ".join(MODULES))
