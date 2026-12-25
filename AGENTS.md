# AGENTS.md — 轻鸿天气

HarmonyOS LiteWearable 手表天气应用「轻鸿天气」v1.0.2 (1002)，包名 `com.liteharmony.weather`，vendor `liteharmony`，作者豚鼠，**API 基线 10（`4.0.0(10)` / `40000010`）**。同时适配 FIT 5 Pro 方屏 408×480（rect）与 GT 圆屏 466×466（circle）。

## 常用命令

- 工程目录：`C:\Users\Administrator\Documents\DevEcoStudioProjects\LiteHarmonyWeather`（不要在中文路径下构建）
- 全流程：`.\tools\build.cmd`（冒烟 → hvigor release → pack-app → verify-build）
- 只构建：`pwsh -NoProfile -File tools\build.ps1 -SkipSmoke`
- 冒烟：`node tools\smoke.js`（当前 532/532）
- Lite 兼容扫描：`node tools/check-lite-compat.js entry\src\main\js\MainAbility`
- 产物：`dist\unsigned\轻鸿天气-v1.0.2-unsigned-final.hap` / `.app`（HAP 188,604 B `DE67194A…665F`；APP 172,533 B `DBC98190…48B0F2`）
- 版本历史：v1.0.0 (1000) 初始；v1.0.1 (1001) 修跨页状态（`wx_wsum_v1`/`wx_detail_v1`）；v1.0.2 (1002) API10 + 低 fetch 优化（`wx_wcache_v1`/批量 current/瘦身请求）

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
- **多页运行时内存不共享**：LiteWearable 每个页面独立打包运行，`globalThis.__wxState` 不能跨页传递状态，`router` 也没有参数。跨页数据全部经 `@system.storage`：摘要 `wx_wsum_v1`（城市页温度/图标）、详情目标 `wx_detail_v1`（`city|day`）、完整预报缓存 `wx_wcache_v1`（首页/详情秒开与 SWR）。城市页缺摘要/过期（>15 分钟）时多城合并为一次 `buildBatchCurrentUrl` 请求（1 城回退单城 URL），成功后 `Store.mergeSummaries` 一次写回；首页/详情先用 `wx_wcache_v1` 渲染再按 15 分钟新鲜度后台刷新，失败保留缓存。改跨页/缓存逻辑后 smoke 必须用 `Session._reset()` 模拟新页面运行时回归。
- **低 fetch 性能设备**：`buildUrl` 用 `temporal_resolution=hourly_3`（56 点）与 daily 聚合字段，完整响应约 4.1 KB（原 10 KB，低于单包 7 KB 限制）；`Net` 默认超时 20 秒、城市页批量 15 秒；首页/详情 `FETCH_TIMEOUT=20000`，15 分钟内不重复请求，同城在途不重发，切城取消他城请求。
- **模拟器验证注意**：`wx-run.ps1` 会全局杀 `Simulator.exe`，与其他工程/任务并行跑模拟器会互相干扰导致首帧空白或偶发 `TypeError`；并行时用隔离脚本只结束本进程并重试。模拟器无外网且 `@system.storage.get` 不回调（`Store.get` 600ms 超时回退），抓帧只注入 `globalThis.__wxState`（`%TEMP%\wx-state-*.js`、`wx-patch-page.py`，临时工具，不进仓）；`wx_wcache_v1` 缓存路径由 smoke 覆盖。

## 模块与数据

- `common/weather.js`：WMO→中文（≤4 字）与图标；`buildUrl`（`hourly_3` + daily 聚合）、`parse`、`buildCurrentUrl/parseCurrent`（单城轻量）、`buildBatchCurrentUrl/parseCurrentBatch`（多城一次 current）、`encodeCache/decodeCache`（紧凑完整预报缓存）、`fmtTemp`（→`-2°`/`32°F`）、`metricRows` 7 项、逐时每 3 小时 8 行。
- `common/cities.js`：381 城紧凑 RAW 单串按需解析，导出 `all/hot/byLetter/find/HOT`；HOT 16 城。
- `common/store.js`：键 `wx_cities_v1`、`wx_active_v1`、`wx_unit_v1`、`wx_keep_on_v1`、`wx_wsum_v1`（天气摘要 `name|temp|iconPath|updatedAt|ts;...`，最多 12 条）、`wx_detail_v1`（`city|day`）、`wx_wcache_v1`（完整预报缓存，>12000 字符不写）；`mergeSummaries` 一次读写合并多条摘要；默认 北京/上海/广州；`MAX_CITIES = 8`。
- `common/session.js`：内存天气 LRU 4 城（保留 active）；`addCity` 返回 `added|exists|full|invalid`；至少保留 1 城；`openDetail` 同时写 `wx_detail_v1`，`setDetail` 供详情页采用交接值。
- 数据源：Open-Meteo `api.open-meteo.com/v1/forecast?...&timezone=Asia%2FShanghai&forecast_days=7&temporal_resolution=hourly_3`，无 Key。fixture：`_open_meteo_beijing.json`（旧 24h 回退）、`_open_meteo_beijing_v102.json`（v1.0.2 真实 4,132 B 瘦身响应）。
- 首页自动刷新 15 分钟（`REFRESH_MS = 900000`），点击温度/状态手动刷新（强制）；缓存新鲜度 15 分钟（`fetchedAt`）；详情分页为纵向 `swiper`，首页横滑切换城市。

## 文档与交付

- 工程文档：`README.md`、`使用说明.txt`、`docs/design-spec.md`、`docs/v1.0.0.md`、`docs/v1.0.1.md`、`docs/v1.0.2.md`、`docs/images/`。
- 交付目录：`C:\Users\Administrator\Documents\轻鸿蒙开发\交付-轻鸿天气-v1.0.2\`（含 app/hap、源码 ZIP、图标、12 张抓帧、使用说明、design-spec、开发记录、校验信息）；桌面放 `.app/.hap` 与 `轻鸿天气-应用图标.png`。
- Git：本地 `main`，远端 `https://github.com/ydbeggar/LiteHarmonyWeather.git`（公开），v1.0.2 提交并打附注 tag `v1.0.2` 后推送；`build-profile.json5` 与临时模拟器脚本不进仓。