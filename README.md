# 轻鸿天气

面向 HarmonyOS LiteWearable 手表的轻量多日天气应用，包名 `com.liteharmony.weather`，API 基线 12（`5.0.0(12)` / `50000012`）。界面遵循 `apple-watchos-litewearable-design` 设计规范，同时适配方形（FIT 5 Pro，408×480）与圆形（GT，466×466）屏幕。

- 当前天气 + 未来 7 日预报
- 日详情两页：完整天气指标 / 每 3 小时逐时预报与日出日落
- 自绘 12 枚天气图标（`common/wx_*.png`）
- 自建全国 381 城拼音数据库，按首字母（A–Z）筛选或从 16 个热门城市中添加，最多 8 城
- 摄氏度 / 华氏度切换、屏幕常亮开关、15 分钟自动刷新与失败缓存回退
- 跨页状态持久化：天气摘要与详情交接写入 `@system.storage`，多页独立运行时城市列表仍显示温度、详情页仍可打开（v1.0.1）

## 界面截图

| 首页（FIT） | 首页（华氏度） | 日详情 · 指标 | 日详情 · 逐时 |
| --- | --- | --- | --- |
| ![首页](docs/images/home.jpg) | ![华氏度](docs/images/home-f.jpg) | ![详情](docs/images/detail.jpg) | ![逐时](docs/images/hourly.jpg) |

| 城市 | 删除确认 | 仅剩一城提示 | 添加城市 | 首字母筛选 | 设置 |
| --- | --- | --- | --- | --- | --- |
| ![城市](docs/images/cities.jpg) | ![删除](docs/images/cities-delete.jpg) | ![提示](docs/images/cities-toast.jpg) | ![添加](docs/images/add.jpg) | ![首字母](docs/images/letters.jpg) | ![设置](docs/images/settings.jpg) |

| 加载失败 | 圆屏首页 | 圆屏详情 | 圆屏逐时 |
| --- | --- | --- | --- |
| ![失败](docs/images/error.jpg) | ![圆屏首页](docs/images/round-home.jpg) | ![圆屏详情](docs/images/round-detail.jpg) | ![圆屏逐时](docs/images/round-hourly.jpg) |

| 圆屏城市 | 圆屏添加 | 圆屏首字母 | 圆屏设置 |
| --- | --- | --- | --- |
| ![圆屏城市](docs/images/round-cities.jpg) | ![圆屏添加](docs/images/round-add.jpg) | ![圆屏首字母](docs/images/round-letters.jpg) | ![圆屏设置](docs/images/round-settings.jpg) |

天气图标总览见 [`frames/weather-icons-preview.png`](frames/weather-icons-preview.png)。

## 数据来源

- 预报：Open-Meteo Forecast API（`https://api.open-meteo.com/v1/forecast`，无需 Key）
  - `current`：温度、体感温度、湿度、降水、天气代码、气压、风速、风向、昼夜
  - `hourly`：逐时温度、降水概率、天气代码、风速
  - `daily`：最高/最低温度、体感极值、日出日落、紫外线、降水量、最大风速、风向等
  - 固定 `timezone=Asia/Shanghai&forecast_days=7`
- 城市：381 个国内城市（含直辖市、地级市、自治州、盟等），首字母按拼音并人工修正多音字（重庆 chongqing、六安 luan、厦门 xiamen、蚌埠 bengbu、亳州 bozhou、东莞 dongguan、乐山 leshan、吐鲁番 tulufan、拉萨 lasa、阿勒泰 aletai、齐齐哈尔 qiqihaer、巴彦淖尔 bayannaoer、衢州 quzhou、丽水 lishui、台州 taizhou 等）。
- 声明：天气数据来自 Open-Meteo；数据可能有延迟，仅供参考；不构成出行或安全建议。

## 工程结构

```
AppScope/                         应用级配置与图标
entry/src/main/
  config.json                     包名、API 12、10 页路由、distroFilter（rect+circle / 408×480+466×466）
  resources/                      字符串、颜色、92×92 应用图标
  js/MainAbility/
    app.js
    common/                       公共模块（ES5，Lite 兼容）
      cities.js                   381 城紧凑数据库（RAW 串按需解析）
      weather.js                  WMO 码映射、Open-Meteo 解析、温度/文本格式化
      net.js                      网络请求（@system.fetch，超时与错误分类）
      store.js / session.js       持久化（wx_*_v1，含跨页摘要 wx_wsum_v1 / 详情交接 wx_detail_v1）与多城状态、8 城上限、天气 LRU 缓存
      layout.js                   形态识别（rect/circle）与就绪回调
      nav.js / gesture.js / crown.js / screen.js  页面跳转、手势、表冠焦点、常亮
      wx_*.png (12) / ic_*.png (6) / shader.png
    pages/
      index, index_r              首页（当前天气 + 7 日预报）
      detail, detail_r            详情（第 1 页指标，第 2 页逐时与日出日落）
      cities, cities_r            城市列表 / 删除确认 / 提示
      add, add_r                  添加城市（热门 16 城 + 首字母三页覆盖层）
      settings, settings_r        设置（°C/°F、屏幕常亮、版本、作者、声明）
tools/                            构建、打包、校验与冒烟测试
docs/                             设计规格、版本记录与 README 图片
```

10 个页面均带 `ready` 门控与 `if` 渲染，不使用 `<input>` 组件；页面脚本为 ES5 写法，不含正则字面量与 ES6 语法。

## 构建与验证

环境：DevEco Studio 26.0.1.450、SDK 26.0.1.130、hvigor 6.26.22；构建目标 `5.0.0(12)`。PowerShell 策略受限时使用 `tools/build.cmd`。

```powershell
Set-Location C:\Users\Administrator\Documents\DevEcoStudioProjects\LiteHarmonyWeather
.\tools\build.cmd                 # 冒烟 + release 构建 + 正式包打包 + 静态校验
node tools/smoke.js               # 485 项冒烟断言
node tools/check-lite-compat.js entry\src\main\js\MainAbility
```

构建产物位于 `dist/unsigned/`：

- `轻鸿天气-v1.0.1-unsigned-final.hap`
- `轻鸿天气-v1.0.1-unsigned-final.app`

正式包为 BIN-only：10 个页面 JS 均小于 48KB，图片转换为 `.png.bin`，移除 `.bc` 与原始 `.png`。详见 [docs/v1.0.1.md](docs/v1.0.1.md)（历史版本见 [docs/v1.0.0.md](docs/v1.0.0.md)）。

## 文档

- [使用说明](使用说明.txt)
- [设计规格](docs/design-spec.md)
- [v1.0.1 修复记录](docs/v1.0.1.md)
- [v1.0.0 开发记录](docs/v1.0.0.md)

作者：豚鼠。本项目非商用，仅供学习与个人使用。