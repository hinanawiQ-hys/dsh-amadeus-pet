#!/usr/bin/env python3
"""把生成的姿势图规范化成统一规格的桌宠精灵图。

为什么要这一步：生成出来的图人物经常贴着画布边缘（下边距 0px），
直接当精灵用会像被画框切掉。这里统一做：
  1. 按 alpha 裁到人物实际范围
  2. 等比缩放进固定画布
  3. 水平居中、底边对齐，留出统一留白（给气泡和动效留位置）

用法：python3 tools/normalize-sprites.py [输入目录] [输出目录]
"""

from __future__ import annotations

import sys
import re
from pathlib import Path

from PIL import Image

# 输出画布：宽 × 高，人物底边距
CANVAS_W, CANVAS_H = 720, 1000
MARGIN_X = 60
MARGIN_TOP = 60
MARGIN_BOTTOM = 70


def normalize(src: Path, dst: Path) -> tuple[int, int, int, int, int, int]:
    im = Image.open(src).convert("RGBA")
    # 生成图透明区散落着 alpha=1..3 的不可见噪点，会把包围盒撑到画布边缘。
    # 仅清除这些近透明残留，保留真正轮廓的柔边；这不是修复缺失的人体。
    alpha = im.getchannel("A").point(lambda value: 0 if value < 4 else value)
    im.putalpha(alpha)

    box = alpha.getbbox()
    if box is None:
        raise SystemExit(f"{src}: 整张图全透明，没东西可裁")

    trimmed = im.crop(box)
    tw, th = trimmed.size

    # 等比缩放到画布可用区域内（不放大，避免糊）
    avail_w = CANVAS_W - MARGIN_X * 2
    avail_h = CANVAS_H - MARGIN_TOP - MARGIN_BOTTOM
    scale = min(avail_w / tw, avail_h / th, 1.0)
    new_w, new_h = max(1, round(tw * scale)), max(1, round(th * scale))
    resized = trimmed.resize((new_w, new_h), Image.LANCZOS)

    canvas = Image.new("RGBA", (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
    x = (CANVAS_W - new_w) // 2
    y = CANVAS_H - MARGIN_BOTTOM - new_h
    # RGBA 自带 alpha，不能再把同一 alpha 用作 paste mask，否则透明度被平方。
    canvas.alpha_composite(resized, (x, y))
    canvas.save(dst)

    return box + (new_w, new_h)


def main() -> None:
    src_dir = Path(sys.argv[1] if len(sys.argv) > 1 else "assets")
    dst_dir = Path(sys.argv[2] if len(sys.argv) > 2 else "assets/poses")
    dst_dir.mkdir(parents=True, exist_ok=True)

    sources = sorted(p for p in src_dir.glob("pose-*.png")
                     if p.is_file() and re.fullmatch(r"pose-\d{2}-[a-z]+\.png", p.name))
    if not sources:
        raise SystemExit(f"{src_dir} 下没有 pose-*.png")

    for src in sources:
        dst = dst_dir / src.name
        box = normalize(src, dst)
        print(f"{src.name}: 裁切={box[:4]} 缩放后={box[4]}x{box[5]} → {dst}")


if __name__ == "__main__":
    main()
