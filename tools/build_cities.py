# -*- coding: utf-8 -*-
"""
轻鸿天气 · 全国城市拼音数据库生成脚本

输入：tools/data/province_children.json（阿里云 DataV GeoAtlas 行政区划中心经纬度，
      已剔除直辖市/港澳台子项后缓存的各省下级条目）
处理：合并直辖市、港澳、台湾主要城市；去掉行政后缀；用 pypinyin 生成拼音并人工校正
      多音字；按拼音升序排序；输出紧凑单串（名称|省级|拼音|纬度|经度）到 common/cities.js。
运行：python tools/build_cities.py
"""
import json
import os
from pypinyin import lazy_pinyin

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "tools", "data", "province_children.json")
OUT = os.path.join(ROOT, "entry", "src", "main", "js", "MainAbility", "common", "cities.js")

# 直辖市 / 特别行政区：取省级中心点，作为一个城市条目（不展开区县）
MUNI = [
    ("北京", "北京", 39.90, 116.41),
    ("天津", "天津", 39.13, 117.19),
    ("上海", "上海", 31.23, 121.47),
    ("重庆", "重庆", 29.53, 106.50),
    ("香港", "香港", 22.32, 114.17),
    ("澳门", "澳门", 22.20, 113.55),
]

# 台湾省主要城市（DataV 省级 GeoJSON 未包含下级中心点，按公开坐标补充）
TAIWAN = [
    ("台北", 25.04, 121.51), ("新北", 25.01, 121.46), ("桃园", 24.99, 121.30),
    ("台中", 24.14, 120.68), ("台南", 23.00, 120.23), ("高雄", 22.62, 120.31),
    ("基隆", 25.13, 121.74), ("新竹", 24.81, 120.97), ("嘉义", 23.48, 120.45),
    ("花莲", 23.99, 121.61), ("台东", 22.76, 121.14), ("宜兰", 24.76, 121.75),
]

PROV_SHORT = {
    "北京市": "北京", "天津市": "天津", "上海市": "上海", "重庆市": "重庆",
    "河北省": "河北", "山西省": "山西", "内蒙古自治区": "内蒙古", "辽宁省": "辽宁",
    "吉林省": "吉林", "黑龙江省": "黑龙江", "江苏省": "江苏", "浙江省": "浙江",
    "安徽省": "安徽", "福建省": "福建", "江西省": "江西", "山东省": "山东",
    "河南省": "河南", "湖北省": "湖北", "湖南省": "湖南", "广东省": "广东",
    "广西壮族自治区": "广西", "海南省": "海南", "四川省": "四川", "贵州省": "贵州",
    "云南省": "云南", "西藏自治区": "西藏", "陕西省": "陕西", "甘肃省": "甘肃",
    "青海省": "青海", "宁夏回族自治区": "宁夏", "新疆维吾尔自治区": "新疆",
    "香港特别行政区": "香港", "澳门特别行政区": "澳门", "台湾省": "台湾",
}

SPECIAL_NAMES = {
    "延边朝鲜族自治州": "延边", "恩施土家族苗族自治州": "恩施", "湘西土家族苗族自治州": "湘西",
    "阿坝藏族羌族自治州": "阿坝", "甘孜藏族自治州": "甘孜", "凉山彝族自治州": "凉山",
    "黔西南布依族苗族自治州": "黔西南", "黔东南苗族侗族自治州": "黔东南", "黔南布依族苗族自治州": "黔南",
    "楚雄彝族自治州": "楚雄", "红河哈尼族彝族自治州": "红河", "文山壮族苗族自治州": "文山",
    "西双版纳傣族自治州": "西双版纳", "大理白族自治州": "大理", "德宏傣族景颇族自治州": "德宏",
    "怒江傈僳族自治州": "怒江", "迪庆藏族自治州": "迪庆", "临夏回族自治州": "临夏",
    "甘南藏族自治州": "甘南", "海北藏族自治州": "海北", "黄南藏族自治州": "黄南",
    "海南藏族自治州": "海南", "果洛藏族自治州": "果洛", "玉树藏族自治州": "玉树",
    "海西蒙古族藏族自治州": "海西", "昌吉回族自治州": "昌吉", "博尔塔拉蒙古自治州": "博尔塔拉",
    "巴音郭楞蒙古自治州": "巴音郭楞", "克孜勒苏柯尔克孜自治州": "克孜勒苏", "伊犁哈萨克自治州": "伊犁",
    "白沙黎族自治县": "白沙", "昌江黎族自治县": "昌江", "乐东黎族自治县": "乐东",
    "陵水黎族自治县": "陵水", "保亭黎族苗族自治县": "保亭", "琼中黎族苗族自治县": "琼中",
    "神农架林区": "神农架",
}

# 多音字 / 地名特殊读音校正（pypinyin 默认读音与地名不符的条目）
PINYIN_OVERRIDE = {
    "重庆": "chongqing", "长春": "changchun", "长沙": "changsha", "长治": "changzhi",
    "厦门": "xiamen", "六安": "luan", "蚌埠": "bengbu", "亳州": "bozhou",
    "东莞": "dongguan", "乐山": "leshan", "漯河": "luohe", "濮阳": "puyang",
    "宿州": "suzhou", "宿迁": "suqian", "吐鲁番": "tulufan", "喀什": "kashi",
    "和田": "hetian", "拉萨": "lasa", "日喀则": "rikaze", "林芝": "linzhi",
    "那曲": "naqu", "昌都": "changdu", "巴彦淖尔": "bayannaoer", "鄂尔多斯": "eerduosi",
    "呼伦贝尔": "hulunbeier", "锡林郭勒": "xilinguole", "阿拉善": "alashan",
    "齐齐哈尔": "qiqihaer", "河池": "hechi", "百色": "baise", "儋州": "danzhou",
    "琼海": "qionghai", "五指山": "wuzhishan", "衢州": "quzhou", "丽水": "lishui",
    "台州": "taizhou", "舟山": "zhoushan", "阿勒泰": "aletai", "克孜勒苏": "kezilesu",
    "无锡": "wuxi", "乌海": "wuhai", "武汉": "wuhan",
}

HOT = "北京,上海,广州,深圳,成都,杭州,重庆,武汉,西安,南京,天津,苏州,长沙,青岛,厦门,郑州"


def short_name(full):
    if full in SPECIAL_NAMES:
        return SPECIAL_NAMES[full]
    for suf in ("市", "地区", "盟", "特别行政区", "县"):
        if full.endswith(suf) and len(full) > len(suf):
            return full[:-len(suf)]
    return full


def build_items():
    children = json.load(open(DATA, encoding="utf-8"))
    items = []
    for name, prov, lat, lng in MUNI:
        items.append({"name": name, "prov": prov, "lat": lat, "lng": lng})
    for name, lat, lng in TAIWAN:
        items.append({"name": name, "prov": "台湾", "lat": lat, "lng": lng})
    for ad, v in children.items():
        if ad in ("110000", "120000", "310000", "500000", "810000", "820000"):
            continue
        prov = PROV_SHORT.get(v["province"], v["province"])
        for c in v["cities"]:
            items.append({
                "name": short_name(c["name"]),
                "prov": prov,
                "lat": float(c["center"][1]),
                "lng": float(c["center"][0]),
            })
    seen = {}
    for it in items:
        if it["name"] in seen:
            continue
        seen[it["name"]] = it
    items = list(seen.values())
    for it in items:
        py = PINYIN_OVERRIDE.get(it["name"]) or "".join(lazy_pinyin(it["name"])).lower()
        it["py"] = py
        it["initial"] = py[0].upper()
        it["lat"] = round(it["lat"], 2)
        it["lng"] = round(it["lng"], 2)
    items.sort(key=lambda x: (x["py"], x["name"]))
    return items


def main():
    items = build_items()
    raw = ";".join(
        "%s|%s|%s|%.2f|%.2f" % (x["name"], x["prov"], x["py"], x["lat"], x["lng"])
        for x in items
    )
    counts = {}
    for x in items:
        counts[x["initial"]] = counts.get(x["initial"], 0) + 1
    js = """/**
 * 轻鸿天气 · 全国城市拼音数据库（自建）
 * 共 %d 个城市，覆盖 31 个省级行政区 + 香港/澳门/台湾主要城市，以及省直辖县级市。
 * 数据来源：阿里云 DataV GeoAtlas 行政区划中心经纬度 + pypinyin 生成拼音 + 人工多音字校正。
 * 字段（按拼音升序）：名称|省级|拼音|纬度|经度；全部用字符串切割，不使用正则（Lite JS 引擎限制）。
 * 首字母 = 拼音首字符转大写；首字母 A–Z 及热门城市筛选均由本库完成。
 */
var RAW = '%s';
var HOT = '%s';
var _all = null;

function parse() {
  if (_all) {
    return _all;
  }
  var out = [];
  var parts = RAW.split(';');
  for (var i = 0; i < parts.length; i++) {
    var f = parts[i].split('|');
    if (f.length < 5) {
      continue;
    }
    var name = f[0];
    var py = f[2];
    out.push({
      name: name,
      prov: f[1],
      py: py,
      initial: py.charAt(0).toUpperCase(),
      lat: parseFloat(f[3]),
      lng: parseFloat(f[4]),
      key: name
    });
  }
  _all = out;
  return out;
}

function all() {
  return parse().slice();
}

function hot() {
  var list = parse();
  var names = HOT.split(',');
  var out = [];
  for (var i = 0; i < names.length; i++) {
    for (var j = 0; j < list.length; j++) {
      if (list[j].name === names[i]) {
        out.push(list[j]);
        break;
      }
    }
  }
  return out;
}

function byLetter(letter) {
  if (!letter) {
    return hot();
  }
  var list = parse();
  var out = [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].initial === letter) {
      out.push(list[i]);
    }
  }
  return out;
}

function find(name) {
  var list = parse();
  for (var i = 0; i < list.length; i++) {
    if (list[i].name === name) {
      return list[i];
    }
  }
  return null;
}

export default {
  all: all,
  hot: hot,
  byLetter: byLetter,
  find: find,
  HOT: HOT
};
""" % (len(items), raw, HOT)
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(js)
    meta = {
        "total": len(items),
        "by_initial": dict(sorted(counts.items())),
        "raw_chars": len(raw),
        "source": "DataV GeoAtlas + pypinyin + manual overrides",
        "hot": HOT.split(","),
    }
    with open(os.path.join(ROOT, "tools", "data", "cities_meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    print("cities:", len(items), "raw chars:", len(raw), "->", OUT)


if __name__ == "__main__":
    main()