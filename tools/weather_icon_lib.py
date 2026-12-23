# -*- coding: utf-8 -*-
"""
轻鸿天气 · 自绘 UI 图标库（weather icon library）

全部图形由本脚本用几何原语（圆、圆角矩形、多边形、圆头线段）从零绘制，
不引用任何第三方图标素材。4x 超采样后 LANCZOS 缩放输出透明底 PNG。

输出：
  entry/src/main/js/MainAbility/common/wx_*.png   12 个天气图标（128×128）
  entry/src/main/js/MainAbility/common/ic_*.png    UI 线性图标（80×80，白色）
  AppScope/res/media/app_icon.png 等               92×92 圆形应用图标
  应用图标.png（工程根）                           1024×1024 发布用图标
  frames/weather-icons-preview.png                 图标总览预览
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMMON = os.path.join(ROOT, "entry", "src", "main", "js", "MainAbility", "common")
APPSCOPE_MEDIA = os.path.join(ROOT, "AppScope", "res", "media")
ENTRY_MEDIA = os.path.join(ROOT, "entry", "src", "main", "resources", "base", "media")
FRAMES = os.path.join(ROOT, "frames")
FONT_PATH = r"C:\Users\Administrator\Documents\轻鸿蒙开发\apple-watchos-design\assets\fonts\SourceHanSansSC\SourceHanSansSC-Regular.otf"

for d in (COMMON, APPSCOPE_MEDIA, ENTRY_MEDIA, FRAMES):
    os.makedirs(d, exist_ok=True)

# 调色（watchOS 风格）
WHITE = (255, 255, 255, 255)
SUN = (255, 214, 0, 255)
SUN_RAY = (255, 193, 7, 255)
MOON = (255, 233, 163, 255)
CLOUD_FRONT = (242, 244, 252, 255)
CLOUD_MID = (199, 208, 224, 255)
CLOUD_BACK = (155, 160, 170, 255)
CLOUD_DARK = (142, 153, 173, 255)
RAIN = (60, 211, 254, 255)
RAIN_DEEP = (0, 145, 255, 255)
SNOW = (242, 244, 252, 255)


def canvas(size, ss=4):
    return Image.new("RGBA", (size * ss, size * ss), (0, 0, 0, 0))


def finish(img, size):
    return img.resize((size, size), Image.LANCZOS)


def circle(d, cx, cy, r, color):
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)


def capsule(d, x1, y1, x2, y2, w, color):
    d.line((x1, y1, x2, y2), fill=color, width=int(w))
    r = w / 2.0
    circle(d, x1, y1, r, color)
    circle(d, x2, y2, r, color)


def star4(d, cx, cy, r, color):
    pts = []
    for i in range(8):
        ang = -math.pi / 2 + i * math.pi / 4
        rr = r if i % 2 == 0 else r * 0.28
        pts.append((cx + rr * math.cos(ang), cy + rr * math.sin(ang)))
    d.polygon(pts, fill=color)


def sun_shape(d, cx, cy, r, ray_inner=None, ray_outer=None, ray_w=None):
    ray_inner = ray_inner if ray_inner is not None else r * 1.35
    ray_outer = ray_outer if ray_outer is not None else r * 1.95
    ray_w = ray_w if ray_w is not None else max(4, r * 0.28)
    for i in range(8):
        ang = i * math.pi / 4
        capsule(d, cx + ray_inner * math.cos(ang), cy + ray_inner * math.sin(ang),
                cx + ray_outer * math.cos(ang), cy + ray_outer * math.sin(ang), ray_w, SUN_RAY)
    circle(d, cx, cy, r, SUN)


def cloud_points(cx, cy, s):
    """云朵几何（s=1 时宽约 70，高约 44；坐标基于 128 画布）。"""
    return {
        "c1": (cx - 24 * s, cy + 8 * s, 16 * s),
        "c2": (cx - 4 * s, cy - 8 * s, 22 * s),
        "c3": (cx + 20 * s, cy + 2 * s, 18 * s),
        "base": (cx - 40 * s, cy + 8 * s, cx + 40 * s, cy + 26 * s, 14 * s),
    }


def draw_cloud(d, cx, cy, s, color):
    pts = cloud_points(cx, cy, s)
    for k in ("c1", "c2", "c3"):
        x, y, r = pts[k]
        circle(d, x, y, r, color)
    x1, y1, x2, y2, rad = pts["base"]
    d.rounded_rectangle((x1, y1, x2, y2), radius=rad, fill=color)
    # 用同色矩形衔接底部与圆，去掉接缝缺口
    d.rectangle((x1 + rad, y1, x2 - rad, y2), fill=color)


def moon_shape(img, cx, cy, r, color=MOON):
    """新月：在独立图层画外圆，再用透明圆“挖”出月牙，最后贴回画布。"""
    w, h = img.size
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    circle(ld, cx, cy, r, color)
    # 挖出右上方圆形 → 月牙
    mask = Image.new("L", (w, h), 255)
    md = ImageDraw.Draw(mask)
    md.ellipse((cx + r * 0.28 - r * 0.86, cy - r * 1.02, cx + r * 0.28 + r * 0.86, cy - r * 1.02 + r * 1.72), fill=0)
    layer.putalpha(Image.composite(layer.getchannel("A"), Image.new("L", (w, h), 0), mask))
    img.alpha_composite(layer)


def snowflake(d, cx, cy, r, w, color):
    for i in range(3):
        ang = i * math.pi / 3
        dx, dy = r * math.cos(ang), r * math.sin(ang)
        capsule(d, cx - dx, cy - dy, cx + dx, cy + dy, w, color)
    # 中心加一个小圆让形状更饱满
    circle(d, cx, cy, w * 0.55, color)


def make_weather_icons():
    ss = 4
    S = 128
    R = lambda v: v * ss
    icons = {}

    def new():
        return canvas(S, ss)

    # 1. 晴（日）
    im = new(); d = ImageDraw.Draw(im)
    sun_shape(d, R(64), R(64), R(21), R(30), R(46), R(7.5))
    icons["sun"] = im

    # 2. 晴（夜）
    im = new(); d = ImageDraw.Draw(im)
    moon_shape(im, R(60), R(62), R(34))
    d = ImageDraw.Draw(im)
    star4(d, R(28), R(34), R(9), WHITE)
    circle(d, R(100), R(92), R(3.5), WHITE)
    circle(d, R(96), R(24), R(2.5), (255, 255, 255, 170))
    icons["moon"] = im

    # 3. 晴间多云（日）
    im = new(); d = ImageDraw.Draw(im)
    sun_shape(d, R(45), R(42), R(16), R(23), R(35), R(6))
    draw_cloud(d, R(82), R(82), 0.78 * ss, CLOUD_BACK)
    draw_cloud(d, R(76), R(76), 0.78 * ss, CLOUD_FRONT)
    icons["partly"] = im

    # 4. 晴间多云（夜）
    im = new(); d = ImageDraw.Draw(im)
    moon_shape(im, R(44), R(40), R(26))
    d = ImageDraw.Draw(im)
    star4(d, R(22), R(76), R(5), WHITE)
    draw_cloud(d, R(84), R(84), 0.78 * ss, CLOUD_BACK)
    draw_cloud(d, R(78), R(78), 0.78 * ss, CLOUD_FRONT)
    icons["partly_night"] = im

    # 5. 阴
    im = new(); d = ImageDraw.Draw(im)
    draw_cloud(d, R(72), R(48), 0.68 * ss, CLOUD_BACK)
    draw_cloud(d, R(58), R(74), 0.86 * ss, CLOUD_MID)
    draw_cloud(d, R(64), R(68), 0.70 * ss, CLOUD_FRONT)
    icons["cloudy"] = im

    # 6. 雾
    im = new(); d = ImageDraw.Draw(im)
    draw_cloud(d, R(64), R(50), 0.80 * ss, CLOUD_MID)
    capsule(d, R(24), R(88), R(104), R(88), R(6), CLOUD_MID)
    capsule(d, R(34), R(101), R(94), R(101), R(6), CLOUD_BACK)
    capsule(d, R(20), R(114), R(80), R(114), R(6), CLOUD_MID)
    icons["fog"] = im

    # 7. 毛毛雨
    im = new(); d = ImageDraw.Draw(im)
    draw_cloud(d, R(64), R(50), 0.80 * ss, CLOUD_MID)
    capsule(d, R(44), R(90), R(40), R(104), R(6.5), RAIN)
    capsule(d, R(64), R(92), R(60), R(106), R(6.5), RAIN)
    capsule(d, R(84), R(90), R(80), R(104), R(6.5), RAIN)
    icons["drizzle"] = im

    # 8. 雨
    im = new(); d = ImageDraw.Draw(im)
    draw_cloud(d, R(64), R(46), 0.82 * ss, CLOUD_MID)
    for x, y in ((38, 86), (58, 88), (78, 88), (98, 86)):
        capsule(d, R(x), R(y), R(x - 6), R(y + 20), R(7), RAIN)
    icons["rain"] = im

    # 9. 大雨 / 强阵雨
    im = new(); d = ImageDraw.Draw(im)
    draw_cloud(d, R(64), R(44), 0.84 * ss, CLOUD_DARK)
    for x, y in ((36, 80), (56, 82), (76, 82), (96, 80)):
        capsule(d, R(x), R(y), R(x - 8), R(y + 18), R(7), RAIN)
    for x, y in ((46, 104), (86, 104)):
        capsule(d, R(x), R(y), R(x - 7), R(y + 14), R(7), RAIN_DEEP)
    icons["heavy_rain"] = im

    # 10. 雷阵雨
    im = new(); d = ImageDraw.Draw(im)
    draw_cloud(d, R(64), R(44), 0.84 * ss, CLOUD_DARK)
    capsule(d, R(34), R(86), R(28), R(102), R(7), RAIN)
    capsule(d, R(96), R(86), R(90), R(102), R(7), RAIN)
    bolt = [(R(70), R(68)), (R(50), R(98)), (R(64), R(98)), (R(54), R(122)),
            (R(86), R(88)), (R(70), R(88)), (R(78), R(68))]
    d.polygon(bolt, fill=SUN)
    icons["thunder"] = im

    # 11. 雪
    im = new(); d = ImageDraw.Draw(im)
    draw_cloud(d, R(64), R(46), 0.80 * ss, CLOUD_MID)
    snowflake(d, R(38), R(98), R(11), R(4.2), SNOW)
    snowflake(d, R(66), R(106), R(9), R(3.8), SNOW)
    snowflake(d, R(92), R(96), R(10), R(4.0), SNOW)
    icons["snow"] = im

    # 12. 冻雨 / 雨夹雪
    im = new(); d = ImageDraw.Draw(im)
    draw_cloud(d, R(64), R(46), 0.80 * ss, CLOUD_MID)
    capsule(d, R(40), R(88), R(34), R(104), R(7), RAIN)
    snowflake(d, R(66), R(102), R(10), R(4.0), SNOW)
    capsule(d, R(92), R(88), R(86), R(104), R(7), RAIN)
    icons["sleet"] = im

    out = {}
    for name, im in icons.items():
        res = finish(im, S)
        path = os.path.join(COMMON, "wx_%s.png" % name)
        res.save(path)
        out[name] = res
    return out


def make_ui_icons():
    ss = 4
    S = 80
    R = lambda v: v * ss
    out = {}

    def new():
        return Image.new("RGBA", (S * ss, S * ss), (0, 0, 0, 0))

    # 返回
    im = new(); d = ImageDraw.Draw(im)
    capsule(d, R(48), R(20), R(28), R(40), R(8), WHITE)
    capsule(d, R(28), R(40), R(48), R(60), R(8), WHITE)
    out["ic_back"] = im

    # 加号
    im = new(); d = ImageDraw.Draw(im)
    capsule(d, R(40), R(18), R(40), R(62), R(8), WHITE)
    capsule(d, R(18), R(40), R(62), R(40), R(8), WHITE)
    out["ic_plus"] = im

    # 减号
    im = new(); d = ImageDraw.Draw(im)
    capsule(d, R(20), R(40), R(60), R(40), R(8), WHITE)
    out["ic_minus"] = im

    # 城市列表（三行圆点 + 线条）
    im = new(); d = ImageDraw.Draw(im)
    for y in (24, 40, 56):
        circle(d, R(20), R(y), R(4.5), WHITE)
        capsule(d, R(33), R(y), R(62), R(y), R(6), WHITE)
    out["ic_cities"] = im

    # 设置（齿轮）
    im = new(); d = ImageDraw.Draw(im)
    cx = cy = 40
    for i in range(8):
        ang = i * math.pi / 4
        capsule(d, R(cx + 17 * math.cos(ang)), R(cy + 17 * math.sin(ang)),
                R(cx + 25 * math.cos(ang)), R(cy + 25 * math.sin(ang)), R(8), WHITE)
    d.ellipse((R(cx - 18), R(cy - 18), R(cx + 18), R(cy + 18)), outline=WHITE, width=int(R(7.5)))
    # 中心镂空
    d.ellipse((R(cx - 6), R(cy - 6), R(cx + 6), R(cy + 6)), fill=(0, 0, 0, 0))
    out["ic_settings"] = im

    # 向下箭头（筛选胶囊右端）
    im = new(); d = ImageDraw.Draw(im)
    capsule(d, R(24), R(32), R(40), R(48), R(7), WHITE)
    capsule(d, R(40), R(48), R(56), R(32), R(7), WHITE)
    out["ic_chevron_down"] = im

    for name, im in out.items():
        finish(im, S).save(os.path.join(COMMON, "%s.png" % name))


def make_app_icon(size=1024):
    """蓝底圆形应用图标：太阳 + 云。"""
    ss = 4 if size <= 256 else 2
    S = size * ss
    k = S / 128.0
    R = lambda v: v * k
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    circle(d, S / 2, S / 2, S / 2 - 0.5, (0, 145, 255, 255))
    # 内圈高光：上方稍亮的蓝色圆
    inner = (24, 150, 255, 255)
    circle(d, S / 2, S / 2, S / 2 - S * 0.055, inner)
    circle(d, S / 2, S / 2, S / 2 - S * 0.012, (0, 145, 255, 255))
    # 太阳与云（复用 128 坐标系换算）
    sun_shape(d, R(84), R(42), R(15), R(22), R(33), R(6.5))
    draw_cloud(d, R(70), R(82), 0.88 * k, (215, 227, 245, 255))
    draw_cloud(d, R(64), R(76), 0.88 * k, WHITE)
    res = im.resize((size, size), Image.LANCZOS)
    return res


def make_preview(wx):
    names = [
        ("sun", "晴（日）"), ("moon", "晴（夜）"), ("partly", "晴间多云"), ("partly_night", "多云（夜）"),
        ("cloudy", "阴"), ("fog", "雾"), ("drizzle", "毛毛雨"), ("rain", "雨"),
        ("heavy_rain", "大雨/强阵雨"), ("thunder", "雷阵雨"), ("snow", "雪"), ("sleet", "冻雨/雨夹雪"),
    ]
    cell_w, cell_h = 190, 190
    cols, rows = 4, 3
    pad = 28
    W = cols * cell_w + pad * 2
    H = rows * cell_h + pad * 2 + 54 + 130
    sheet = Image.new("RGBA", (W, H), (0, 0, 0, 255))
    d = ImageDraw.Draw(sheet)
    try:
        f_title = ImageFont.truetype(FONT_PATH, 34)
        f_label = ImageFont.truetype(FONT_PATH, 24)
        f_small = ImageFont.truetype(FONT_PATH, 20)
    except Exception:
        f_title = f_label = f_small = ImageFont.load_default()
    d.text((pad, pad - 4), "轻鸿天气 · 自绘天气图标库", font=f_title, fill=(255, 255, 255, 255))
    y0 = pad + 56
    for i, (key, label) in enumerate(names):
        r, c = divmod(i, cols)
        cx = pad + c * cell_w + cell_w // 2
        cy = y0 + r * cell_h + 74
        im = wx[key].resize((128, 128), Image.LANCZOS)
        sheet.alpha_composite(im, (cx - 64, cy - 64))
        tw = d.textlength(label, font=f_label)
        d.text((cx - tw / 2, cy + 68), label, font=f_label, fill=(242, 244, 252, 255))
    # 底栏：UI 图标 + 应用图标
    y2 = y0 + rows * cell_h + 8
    d.line((pad, y2 - 10, W - pad, y2 - 10), fill=(40, 40, 44, 255), width=2)
    ui_names = ["ic_back", "ic_plus", "ic_minus", "ic_cities", "ic_settings", "ic_chevron_down"]
    for i, nm in enumerate(ui_names):
        p = os.path.join(COMMON, nm + ".png")
        if not os.path.exists(p):
            continue
        u = Image.open(p).convert("RGBA").resize((56, 56), Image.LANCZOS)
        x = pad + 12 + i * 92
        sheet.alpha_composite(u, (x, y2 + 30))
        d.text((x + 4, y2 + 94), nm.replace("ic_", ""), font=f_small, fill=(160, 165, 175, 255))
    app = Image.open(os.path.join(ROOT, "应用图标.png")).convert("RGBA").resize((110, 110), Image.LANCZOS)
    sheet.alpha_composite(app, (W - pad - 120, y2 + 16))
    d.text((W - pad - 176, y2 + 132), "应用图标", font=f_small, fill=(160, 165, 175, 255))
    sheet.convert("RGB").save(os.path.join(FRAMES, "weather-icons-preview.png"))


def main():
    wx = make_weather_icons()
    make_ui_icons()
    app_big = make_app_icon(1024)
    app_big.save(os.path.join(ROOT, "应用图标.png"))
    app_92 = app_big.resize((92, 92), Image.LANCZOS)
    app_92.save(os.path.join(APPSCOPE_MEDIA, "app_icon.png"))
    app_92.save(os.path.join(ENTRY_MEDIA, "icon.png"))
    app_92.save(os.path.join(ENTRY_MEDIA, "icon_small.png"))
    make_preview(wx)
    print("weather icons:", len(wx), "| common:", COMMON)


if __name__ == "__main__":
    main()