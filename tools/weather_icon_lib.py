# -*- coding: utf-8 -*-
"""
轻鸿天气 · 自绘 UI 图标库（v1.0.3 全新简约天气图标）

12 枚天气状况图标全部重新设计：纯净剪影（Pure Silhouette）极简几何风格。
- 全部图形由本脚本用圆、圆角矩形、圆头胶囊、切线水滴与多边形从零绘制，不引用任何第三方图标素材；
- 统一视觉重量：128×128 设计网格，主体内容控制在 104×104 内（约 12px 安全边距）；
- 克制配色（每枚最多 2 种语义色，AMOLED 黑底高对比）：
    阳光金 #FFD60A / 月光奶油 #FFE082 / 云朵白 #F4F6FB / 云雾蓝灰 #A9B8CC / 远云灰 #8E9DB5 / 雨水青 #3CD3FE；
- 无渐变、无阴影、无细描边、无细碎装饰，保证 32–44px 列表尺寸下一眼可辨；
- 4x 超采样绘制后 LANCZOS 缩小输出透明底 PNG。

输出：
  entry/src/main/js/MainAbility/common/wx_*.png   12 个天气图标（128×128，全新简约风格）
  entry/src/main/js/MainAbility/common/ic_*.png    UI 线性图标（80×80，白色）
  AppScope/res/media/app_icon.png 等               92×92 圆形应用图标
  应用图标.png（工程根）                           1024×1024 发布用图标
  frames/weather-icons-preview.png                 图标总览预览（大图 + 44/32px 小尺寸可读性对照）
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

# 新天气图标调色（watchOS 语义色）
SUN_Y = (255, 214, 10, 255)        # #FFD60A
MOON_C = (255, 224, 130, 255)      # #FFE082
CLOUD_W = (244, 246, 251, 255)     # #F4F6FB
CLOUD_MIST = (169, 184, 204, 255)  # #A9B8CC
CLOUD_FAR = (142, 157, 181, 255)   # #8E9DB5
RAIN_B = (60, 211, 254, 255)       # #3CD3FE
WHITE = (255, 255, 255, 255)


def canvas(size, ss=4):
    return Image.new("RGBA", (size * ss, size * ss), (0, 0, 0, 0))


def finish(img, size):
    return img.resize((size, size), Image.LANCZOS)


def circle(d, cx, cy, r, color):
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)


def capsule(d, x1, y1, x2, y2, w, color):
    d.line((x1, y1, x2, y2), fill=color, width=int(round(w)))
    r = w / 2.0
    circle(d, x1, y1, r, color)
    circle(d, x2, y2, r, color)


def sun_disc(d, cx, cy, r, ray_in, ray_out, ray_w, color=SUN_Y):
    for i in range(8):
        ang = i * math.pi / 4.0
        capsule(d, cx + ray_in * math.cos(ang), cy + ray_in * math.sin(ang),
                cx + ray_out * math.cos(ang), cy + ray_out * math.sin(ang), ray_w, color)
    circle(d, cx, cy, r, color)


def crescent(img, cx, cy, r, cut_dx, cut_dy, cut_r, color=MOON_C):
    """新月：在独立图层画外圆，再用蒙版挖出右上圆弧。"""
    w, h = img.size
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    circle(ld, cx, cy, r, color)
    mask = Image.new("L", (w, h), 255)
    md = ImageDraw.Draw(mask)
    ccx, ccy = cx + cut_dx, cy + cut_dy
    md.ellipse((ccx - cut_r, ccy - cut_r, ccx + cut_r, ccy + cut_r), fill=0)
    layer.putalpha(Image.composite(layer.getchannel("A"), Image.new("L", (w, h), 0), mask))
    img.alpha_composite(layer)


def cloud(d, cx, cy, s, color=CLOUD_W):
    """
    极简云朵：左/顶/右三圆 + 底部平直矩形，底边完全平齐无接缝。
    s=1.0 时宽 79、高 53（cy-34s .. cy+19s），底部在 cy+19s。
    """
    circle(d, cx - 24 * s, cy + 3 * s, 16 * s, color)
    circle(d, cx - 2 * s, cy - 11 * s, 23 * s, color)
    circle(d, cx + 23 * s, cy + 3 * s, 16 * s, color)
    d.rectangle((cx - 24 * s, cy + 3 * s, cx + 23 * s, cy + 19 * s), fill=color)


def teardrop(d, cx, cy, r, h, slant_deg, color=RAIN_B):
    """
    光滑水滴：圆心 (cx, cy) 半径 r，尖端沿上偏 slant_deg 方向距离 h。
    计算圆的外切点构成切线三角形，与圆求并集，边缘无折角。
    """
    ang = math.radians(slant_deg)
    ux, uy = math.sin(ang), -math.cos(ang)  # 向上偏右的单位向量
    sin_a = r / h
    cos_a = math.sqrt(max(0.0, 1.0 - sin_a * sin_a))
    tx = r * cos_a
    ty = -r * sin_a
    px, py = -uy, ux  # 局部 x 轴（垂直于 u）

    def pt(lx, ly):
        return (cx + px * lx + ux * ly, cy + py * lx + uy * ly)

    d.polygon([pt(-tx, ty), pt(tx, ty), pt(0, -h)], fill=color)
    circle(d, cx, cy, r, color)


def snowflake(d, cx, cy, r, w, color=CLOUD_W):
    for i in range(3):
        ang = i * math.pi / 3.0 - math.pi / 2.0
        dx, dy = r * math.cos(ang), r * math.sin(ang)
        capsule(d, cx - dx, cy - dy, cx + dx, cy + dy, w, color)
    circle(d, cx, cy, w * 0.6, color)


def bolt(d, pts, color=SUN_Y):
    d.polygon(pts, fill=color)
    rr = 2.0 * 4
    for x, y in pts:
        circle(d, x, y, rr, color)


def make_weather_icons():
    ss = 4
    S = 128
    R = lambda v: v * ss
    icons = {}

    def new():
        return canvas(S, ss)

    # 1. 晴（日）：纯金圆盘 + 8 根等距圆头光芒
    im = new(); d = ImageDraw.Draw(im)
    sun_disc(d, R(64), R(64), R(23), R(35), R(49), R(8), SUN_Y)
    icons["sun"] = im

    # 2. 晴（夜）：纯净奶油月牙，无多余星点
    im = new()
    crescent(im, R(61), R(66), R(38), R(19), R(-15), R(34), MOON_C)
    icons["moon"] = im

    # 3. 晴间多云（昼）：左上金太阳半掩于右下白云后
    im = new(); d = ImageDraw.Draw(im)
    sun_disc(d, R(45), R(45), R(17), R(26), R(35), R(6.5), SUN_Y)
    cloud(d, R(74), R(84), 0.84 * ss, CLOUD_W)
    icons["partly"] = im

    # 4. 晴间多云（夜）：左上奶油月牙 + 右下白云
    im = new()
    crescent(im, R(44), R(45), R(25), R(12), R(-9), R(22), MOON_C)
    d = ImageDraw.Draw(im)
    cloud(d, R(74), R(84), 0.84 * ss, CLOUD_W)
    icons["partly_night"] = im

    # 5. 阴：远云蓝灰在后、主云纯白在前，两层叠压清晰
    im = new(); d = ImageDraw.Draw(im)
    cloud(d, R(77), R(49), 0.76 * ss, CLOUD_FAR)
    cloud(d, R(56), R(82), 0.90 * ss, CLOUD_W)
    icons["cloudy"] = im

    # 6. 雾：上方白云 + 下方两道等距圆角雾线
    im = new(); d = ImageDraw.Draw(im)
    cloud(d, R(64), R(45), 0.76 * ss, CLOUD_W)
    capsule(d, R(27), R(88), R(101), R(88), R(9), CLOUD_MIST)
    capsule(d, R(39), R(108), R(89), R(108), R(9), CLOUD_MIST)
    icons["fog"] = im

    # 7. 毛毛雨：白云 + 3 根短细斜雨丝（短、细、疏）
    im = new(); d = ImageDraw.Draw(im)
    cloud(d, R(64), R(48), 0.86 * ss, CLOUD_W)
    for x in (46, 66, 86):
        capsule(d, R(x), R(90), R(x - 4), R(101), R(6), RAIN_B)
    icons["drizzle"] = im

    # 8. 雨：白云 + 3 根平行圆头雨线（利落清晰，小尺寸不糊）
    im = new(); d = ImageDraw.Draw(im)
    cloud(d, R(64), R(45), 0.88 * ss, CLOUD_W)
    for x in (45, 66, 87):
        capsule(d, R(x), R(88), R(x - 7), R(110), R(8), RAIN_B)
    icons["rain"] = im

    # 9. 大雨 / 强阵雨：白云 + 4 根更长更密的平行雨线（与 3 根雨一眼区分）
    im = new(); d = ImageDraw.Draw(im)
    cloud(d, R(64), R(42), 0.92 * ss, CLOUD_W)
    for x in (36, 57, 78, 99):
        capsule(d, R(x), R(84), R(x - 8), R(111), R(8), RAIN_B)
    icons["heavy_rain"] = im

    # 10. 雷阵雨：白云 + 中央醒目金闪电
    im = new(); d = ImageDraw.Draw(im)
    cloud(d, R(64), R(45), 0.88 * ss, CLOUD_W)
    bolt(d, [(R(70), R(72)), (R(48), R(100)), (R(61), R(100)),
             (R(54), R(118)), (R(82), R(92)), (R(68), R(92)), (R(77), R(72))], SUN_Y)
    icons["thunder"] = im

    # 11. 雪：白云 + 3 枚彼此分离的白色六芒雪花（留足黑底间距）
    im = new(); d = ImageDraw.Draw(im)
    cloud(d, R(64), R(45), 0.88 * ss, CLOUD_W)
    snowflake(d, R(35), R(95), R(9.5), R(3.5), CLOUD_W)
    snowflake(d, R(64), R(108), R(9.0), R(3.4), CLOUD_W)
    snowflake(d, R(93), R(95), R(9.5), R(3.5), CLOUD_W)
    icons["snow"] = im

    # 12. 冻雨 / 雨夹雪：左右青色雨线 + 中央白色雪花
    im = new(); d = ImageDraw.Draw(im)
    cloud(d, R(64), R(45), 0.88 * ss, CLOUD_W)
    capsule(d, R(39), R(89), R(33), R(109), R(8), RAIN_B)
    snowflake(d, R(64), R(102), R(10.5), R(3.6), CLOUD_W)
    capsule(d, R(89), R(89), R(83), R(109), R(8), RAIN_B)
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
    """蓝底圆形应用图标（品牌图标同步采用新简约太阳与白云造型）。"""
    ss = 4 if size <= 256 else 2
    S = size * ss
    k = S / 128.0
    R = lambda v: v * k
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    circle(d, S / 2, S / 2, S / 2 - 0.5, (0, 145, 255, 255))
    inner = (24, 150, 255, 255)
    circle(d, S / 2, S / 2, S / 2 - S * 0.055, inner)
    circle(d, S / 2, S / 2, S / 2 - S * 0.012, (0, 145, 255, 255))
    sun_disc(d, R(84), R(42), R(14), R(21), R(31), R(5.5), SUN_Y)
    cloud(d, R(68), R(80), 0.86 * k, (210, 224, 245, 255))
    cloud(d, R(64), R(75), 0.86 * k, WHITE)
    res = im.resize((size, size), Image.LANCZOS)
    return res


def make_preview(wx):
    names = [
        ("sun", "晴（日）"), ("moon", "晴（夜）"), ("partly", "晴间多云"), ("partly_night", "多云（夜）"),
        ("cloudy", "阴"), ("fog", "雾"), ("drizzle", "毛毛雨"), ("rain", "雨"),
        ("heavy_rain", "大雨"), ("thunder", "雷阵雨"), ("snow", "雪"), ("sleet", "雨夹雪"),
    ]
    cell_w, cell_h = 210, 232
    cols, rows = 4, 3
    pad = 28
    W = cols * cell_w + pad * 2
    H = rows * cell_h + pad * 2 + 64 + 140
    sheet = Image.new("RGBA", (W, H), (0, 0, 0, 255))
    d = ImageDraw.Draw(sheet)
    try:
        f_title = ImageFont.truetype(FONT_PATH, 34)
        f_label = ImageFont.truetype(FONT_PATH, 24)
        f_small = ImageFont.truetype(FONT_PATH, 20)
        f_tag = ImageFont.truetype(FONT_PATH, 16)
    except Exception:
        f_title = f_label = f_small = f_tag = ImageFont.load_default()
    d.text((pad, pad - 4), "轻鸿天气 · v1.0.3 全新简约天气图标", font=f_title, fill=(255, 255, 255, 255))
    y0 = pad + 62
    for i, (key, label) in enumerate(names):
        r, c = divmod(i, cols)
        cx = pad + c * cell_w + cell_w // 2
        top = y0 + r * cell_h
        d.rounded_rectangle((pad + c * cell_w + 6, top + 2, pad + (c + 1) * cell_w - 6, top + cell_h - 10),
                            radius=24, fill=(20, 20, 22, 255))
        im = wx[key].resize((118, 118), Image.LANCZOS)
        sheet.alpha_composite(im, (cx - 82, top + 12))
        im44 = wx[key].resize((44, 44), Image.LANCZOS)
        im32 = wx[key].resize((32, 32), Image.LANCZOS)
        sheet.alpha_composite(im44, (cx + 48, top + 24))
        sheet.alpha_composite(im32, (cx + 54, top + 84))
        d.text((cx + 48, top + 72), "44", font=f_tag, fill=(140, 140, 148, 255))
        d.text((cx + 58, top + 118), "32", font=f_tag, fill=(140, 140, 148, 255))
        tw = d.textlength(label, font=f_label)
        d.text((cx - tw / 2, top + 144), label, font=f_label, fill=(242, 244, 252, 255))
        sub = {"sun": "#FFD60A", "moon": "#FFE082", "partly": "日·云双色", "partly_night": "夜·云双色",
               "cloudy": "双层云", "fog": "云·雾线", "drizzle": "细雨丝", "rain": "3 雨线",
               "heavy_rain": "4 雨线", "thunder": "金闪电", "snow": "白雪花", "sleet": "雨·雪"}[key]
        sw = d.textlength(sub, font=f_tag)
        d.text((cx - sw / 2, top + 180), sub, font=f_tag, fill=(155, 160, 170, 255))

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
    total = sum(os.path.getsize(os.path.join(COMMON, "wx_%s.png" % k)) for k in wx)
    print("weather icons:", len(wx), "| total bytes:", total, "| common:", COMMON)


if __name__ == "__main__":
    main()
