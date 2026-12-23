# AGENTS.md — 轻鸿天气

HarmonyOS LiteWearable 手表天气应用「轻鸿天气」v1.0.1 (1001)，包名 `com.liteharmony.weather`，vendor `liteharmony`，作者豚鼠，API 基线 12（`5.0.0(12)` / `50000012`）。同时适配 FIT 5 Pro 方屏 408×480（rect）与 GT 圆屏 466×466（circle）。

## 常用命令

- 工程目录：`C:\Users\Administrator\Documents\DevEcoStudioProjects\LiteHarmonyWeather`（不要在中文路径下构建）
- 全流程：`.\tools\build.cmd`（冒烟 → hvigor release → pack-app → verify-build）
- 只构建：`pwsh -NoProfile -File tools\build.ps1 -SkipSmoke`
- 冒烟：`node tools\smoke.js`（当前 485/485）
- Lite 兼容扫描：`node tools/check-lite-compat.js entry\src\main\js\MainAbility`
- 产物：`dist\unsigned\轻鸿天气-v1.0.1-unsigned-final.hap` / `.app`

环境：DevEco Studio 26.0.1.450，SDK 26.0.1.130，hvigor 6.26.22。`build-profile.json5` 不入库（模板见 `build-profile.example.json5`）。

## 关键约束（踩坑记录）

- Lite JS 引擎不支持：正则字面量、箭头函数、模板字符串、const/let/class、Promise/async、`<input>` 组件（输入法场景会崩溃）；全部用 ES5 `var/function`。
- 10 个页面为静态双形态目录（`index`/`index_r` 等），`config.json` 声明 `distroFilter` rect+circle、408*480+466*466。
- 每页 JS 必须 < 48KB（hvigor 才会配套生成 .bc；正式包随后移除 .bc，改为 BIN-only）。
- `<text>` 右对齐/裁剪：值文本可能被父容器右边界裁切（`text-align:right` 的渲染盒宽度比预期多约 16px）。FIT 详情 `.metric-row` 宽 360（右缘 388）才可完整显示 `5 km/h`、`1026 hPa`、`2.2 低`；不要改回 340/352。
- 详情页 `swiper` 覆盖 `nav`：导航必须写在 `<swiper>` 之后（`detail.hml` 与 `detail_r.hml` 相同）。
- 详情页逐时行 FIT：`hTop = 132`、`hStep = 34`、`.hour-head top:104`（避开导航圆钮）；圆屏 `hTop = 150`、`hStep = 30`。
- 圆屏首页：`.day-list` 高 158 + 底部 `shader`（top 390）形成第三行渐隐；状态文案只显示「更新失败」。
- 页面 JS 中所有从 HML 列表回调访问的对象需判空；`onShow` 里通过 `ready` 门控后在 Layout 回调渲染，避免首帧用错形态几何。
- **多页运行时内存不共享**：LiteWearable 每个页面独立打包运行，`globalThis.__wxState` 不能跨页传递状态，`router` 也没有参数。城市页所需温度/图标经 `@system.storage` 摘要键 `wx_wsum_v1` 交接（首页/详情/城市页写入）；详情目标经 `wx_detail_v1` 交接（`index.onDayTap` 先写再跳转，200ms 超时兜底）；详情页若无内存天气会自行用 `Weather.buildUrl` 拉取；城市页缺摘要或摘要超过 15 分钟时串行调用 `Weather.buildCurrentUrl`（仅 current）补全。改跨页逻辑后 smoke 必须用 `Session._reset()` 模拟新页面运行时回归。
- 模拟器无外网且 `@system.storage.get` 不回调（`Store.get` 有 600ms 超时回退），抓帧需注入状态（`%TEMP%\wx-run.ps1`、`wx-state-*.js`、`wx-patch-page.py`，临时工具，不进仓）。无头模拟器个别页面在 WebSocket 断开后偶发 `ReferenceError` / `Class constructor`，只出现在末帧之后且图像正常。

## 模块与数据

- `common/weather.js`：WMO→中文（≤4 字）与图标、`parse`（current/hourly/daily、hourly.wind_speed_10m→每日 `windAvg`）、`fmtTemp`（→`-2°`/`32°F`）、`metricRows` 7 项、逐时每 3 小时 8 行。
- `common/cities.js`：381 城紧凑 RAW 单串按需解析，导出 `all/hot/byLetter/find/HOT`；HOT 16 城。
- `common/store.js`：键 `wx_cities_v1`、`wx_active_v1`、`wx_unit_v1`、`wx_keep_on_v1`、`wx_wsum_v1`（天气摘要 `name|temp|iconPath|updatedAt|ts;...`，最多 12 条）、`wx_detail_v1`（详情交接 `city|day`）；默认 北京/上海/广州；`MAX_CITIES = 8`。
- `common/session.js`：内存天气 LRU 4 城（保留 active）；`addCity` 返回 `added|exists|full|invalid`；至少保留 1 城；`openDetail` 同时写 `wx_detail_v1`，`setDetail` 供详情页采用交接值。
- 数据源：Open-Meteo `api.open-meteo.com/v1/forecast?current&hourly&daily&timezone=Asia%2FShanghai&forecast_days=7`，无 Key。`tools/fixtures/_open_meteo_beijing.json` 为北京样例。
- 首页自动刷新 15 分钟（`REFRESH_MS = 900000`），点击温度/状态手动刷新；详情分页为纵向 `swiper`，首页横滑切换城市。

## 文档与交付

- 工程文档：`README.md`、`使用说明.txt`、`docs/design-spec.md`、`docs/v1.0.0.md`、`docs/v1.0.1.md`、`docs/images/`。
- 交付目录：`C:\Users\Administrator\Documents\轻鸿蒙开发\交付-轻鸿天气-v1.0.1\`；桌面放 `.app/.hap` 与 `轻鸿天气-应用图标.png`。
- 本阶段未创建 Git 仓库/未推送远端。