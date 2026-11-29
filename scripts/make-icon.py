"""生成应用图标：Win11 圆角方块 + 渐变 + 三条竖杠（与侧边栏品牌标一致）。"""
from PIL import Image, ImageDraw, ImageFilter
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "build")
os.makedirs(OUT, exist_ok=True)

S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

# 圆角矩形遮罩
radius = int(S * 0.22)
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=255)

# 渐变背景（左下金 -> 右上青）
grad = Image.new("RGBA", (S, S))
gd = ImageDraw.Draw(grad)
c1 = (214, 176, 106)
c2 = (62, 127, 143)
for y in range(S):
    t = y / (S - 1)
    for_x_shift = int(S * 0.25 * (1 - t))
    col = (
        int(c1[0] + (c2[0] - c1[0]) * t),
        int(c1[1] + (c2[1] - c1[1]) * t),
        int(c1[2] + (c2[2] - c1[2]) * t),
        255,
    )
    gd.line([(0, y), (S, y)], fill=col)
img.paste(grad, (0, 0), mask)

# 顶部柔光
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(glow).ellipse([-S * 0.3, -S * 0.55, S * 1.1, S * 0.45], fill=(255, 255, 255, 46))
glow = glow.filter(ImageFilter.GaussianBlur(S * 0.05))
img = Image.alpha_composite(img, Image.composite(glow, Image.new("RGBA", (S, S), (0, 0, 0, 0)), mask))

# 三条竖杠
bars = [(0.345, 0.56), (0.465, 0.70), (0.585, 0.44)]
bw = int(S * 0.075)
d = ImageDraw.Draw(img)
for xr, hr in bars:
    x = int(S * xr)
    h = int(S * hr)
    top = int((S - h) / 2)
    d.rounded_rectangle([x, top, x + bw, top + h], radius=bw // 2, fill=(255, 255, 255, 235))

img.save(os.path.join(OUT, "icon.png"))
sizes = [256, 128, 64, 48, 32, 24, 16]
img.save(os.path.join(OUT, "icon.ico"), sizes=[(s, s) for s in sizes])
print("icon written", os.path.join(OUT, "icon.ico"))
