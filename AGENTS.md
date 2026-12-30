# AGENTS.md — 轻鸿天气

HarmonyOS LiteWearable 手表天气应用「轻鸿天气」v1.0.3 (1003)，包名 `com.liteharmony.weather`，vendor `liteharmony`，作者「豚鼠」，权限仅 `ohos.permission.INTERNET`，**API 基线 10（`4.0.0(10)` / `40000010`，`build-profile.json5` 为 `4.0.0(10)`）**。双形态静态页面：FIT 5 Pro 方屏 408×480（rect）与 GT 圆屏 466×466（circle），共 10 页。

## 常用命令与环境

- 工程目录：`C:\Users\Administrator\Documents\DevEcoStudioProjects\LiteHarmonyWeather`（**不要在中文路径下构建**，hvigor 会报 `00306003`）。
- 全流程构建：`.\tools\build.cmd`（执行策略 Restricted 时必须用 `.cmd` 入口）= smoke → hvigor release → 48KB 与 `.bc` 预检 → `pack-app.ps1`（BIN-only）→ `verify-build.ps1`。
- 只构建跳过冒烟：`pwsh -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1 -SkipSmoke`。
- 冒烟测试：用 DevEco 自带 Node（`C:\Program Files\Huawei\DevEco Studio\tools\node\node.exe`）运行 `node tools\smoke.js`，当前基线 **735/735**。
- Lite 兼容扫描：`node tools/check-lite-compat.js entry\src\main\js\MainAbility`（smoke 与 verify-build 已内置调用）。
- 模拟器可执行文件：`C:\Program Files\Huawei\DevEco Studio\sdk\default\hms\previewer\liteWearable\bin\Simulator.exe`。**WorkingDirectory 必须设为该 `bin` 目录**，否则 `InitFontEngine` 失败导致文字完全不渲染；模拟器内存参数最高 `-hs 524288`。
- 环境：DevEco Studio 26.0.1.450 / SDK 26.0.1.130 / hvigor 6.26.22。`build-profile.json5`、`.sign/`、`dist/`、`entry/build/`、`.cache/`、`.hvigor/` 均在 `.gitignore` 中，**不要提交**。

## LiteWearable 硬约束（违反即黑屏 / 崩溃 / 安装重启）

- **纯 ES5、零正则字面量**：禁正则字面量（连注释外的 `.replace(/.../)` 都会让页面整包 `Eval JS file failed` 黑屏）、箭头函数、模板字符串、`const/let/class`、Promise/async/await、`Object.assign` 等。手写循环解析字符串与 trim。`check-lite-compat.js` 会同时扫描源码和最终 HAP 内 JS。
- `<stack>` **不支持 flex**（子元素必须绝对定位）；禁 `<input>`（真机输入法崩溃，`index.js`/`add.js` 含注释都不得出现单词 `input`）；无 `@system.prompt`（弹窗与 Toast 全部自绘 `<stack>`）；无 `font-weight`/bold（字体只有 `SourceHanSansSC-Regular` 单字重，层级靠**字号 + 白度 `#FFFFFF` / `#BFBFBF` / `#B3B3B8`**）；图片仅 PNG 无 SVG/tint/模糊，颜色尽量用 6 位实色（圆钮半透明边等少量 rgba 已在真机验证可用，新写优先实色 `#1C1C1E`/`#141416`）。
- **每页原始编译 JS < 48KB**：hvigor 超过 48KB 不给该页生成 `.bc`（验收硬标准 10/10 有 `.bc`）。正式包由 `pack-app.ps1` 移除全部 `.bc` 并转 `.png.bin` 走 BIN-only，运行时解析 `.js`；因此源码层面尽量让非天气页不 import `weather.js`（`session.js` 只 import `./sstore.js`，这就是 `sstore.js` 拆出来的原因——否则 `add` bundle 会涨到 56KB+ 失去 `.bc`）。
- **文字居中公式**：可点背景 `<stack class="...">` + 内部 `<text>`：`left:0; width=<容器宽>; height=<行高>; line-height=<行高>; top=(容器高−行高)/2; text-align:center`。smoke 对全部按钮/胶囊（含确认框 `.cancel-btn`/`.delete-btn`、重试、设置分段、首字母格）有静态断言。
- **版本号递增**：每次改内容发新包必须升 `versionCode`（当前 1003），禁止同 versionCode 覆盖不同内容包（历史教训：1200 同号覆盖导致手表安装时崩溃重启）。

## 安全区、布局与几何要点

- **FIT 方屏 408×480**：安全文字列 `x∈[28,380]`（宽 352），宽容器 `x∈[16,392]`（宽 376）；标题区 `y24–72`、静止内容顶 `≥120`、安全底线 `≤455`、底部渐隐带 `436–480`；四角死区圆 `r=64`（圆心 `(64,64)/(344,64)/(64,416)/(344,416)`）；角落圆盘 `70×70` 配 `84×84` 透明热区（左上 `(21,15)`、右上 `(303,15)`，圆盘偏移 `left:7 top:7`）。**FIT 所有文字 font-size ≥24px**。
- **GT 圆屏 466×466**：圆心 `(233,233)`，卡片与文字外角（`text-align:right` 需预留约 16px 渲染外扩余量）须落在 `r=222` 安全圆内；角圆盘 `58×58` 热区 `84×84`（左上热区 `(83,39)`、右上 `(299,39)`）；**GT 所有文字 font-size ≥22px**。
- `<list>` 的 `for` 必须绑定真实 data 数组名（`cities/cities_r/add/add_r` 绑 `cityRows`，首页绑 `rows`）；`for="{{(index, item) in xxx}}"` 与 `item.<prop>` 字段名均有 smoke 静态断言，改字段名必须同步改 HML。
- 空态/失败态 hero 必须加 `if="{{hasWeather}}"`（首页）或走 `d-state` 互斥分支，否则 `--°`/旧温度会与「获取天气失败」叠在一起。
- 列表底部渐隐 `shader.png` 顶部有约 12/48 高度才开始明显变黑：要让卡片底边完全落入不透明黑区（列表 bottom 延伸到 `shader.top + height` 内部），避免「鬼影透底」或文字被不透明黑底硬切（当前 FIT 首页 `.day-list` bottom 452 / `.shader` top 432 h48，FIT 添加/城市列表 bottom 480 / shader top 412 h68，GT 首页列表 bottom 430 / shader top 356 h110，GT 城市列表 bottom 454 / shader top 262 h204）。
- 详情页 `<swiper>` 与 `nav`：三页内容放在 `.detail-swiper` 内，**导航 `nav-hot` 与 3 枚页码点写在 `<swiper>` 之后**（覆盖在 swiper 上层）；`detail.js` 与 `detail_r.js` 保持内容一致（内部 `Layout.isRound()` 分支）。GT 逐时 2×4 卡行顶 `hTop=124, hStep=64`（首行顶 124 > `nav-hot` 底 123，末行底 376 离 dots 414 有间距）；FIT `hTop=120, hStep=74`。

## 本地缓存架构（v1.0.3 核心，改动前先读懂）

- **背景根因**：LiteWearable `@system.storage` 单值必须 **<128B**（总条目 ≤50），超限**静默写失败**。旧版 `wx_wcache_v1`（约 1.4KB 完整预报）等因此真机全丢。
- **分层原则**：`@system.storage` 只存 4 个极小键（`wx_active_v1`、`wx_unit_v1` `c`/`f`、`wx_keep_on_v1` `1`/`0`、`wx_detail_v1` `城市|日序号`），由 `sstore.js` 写入前强制 `fsq.u8(v) <= 110`（超限不调原生 `storage.set` 直接 `done(false)`），`storage.get` 带 600ms 超时回退。
- **所有 `@system.file` 读写只能经过 `common/fsq.js` 单例 FIFO**，严禁业务代码直接 `import '@system.file'` 调 `readText/writeText/mkdir`（并发文件操作有手表崩溃风险）。fsq 关键参数：`DIR='internal://app/wx'`、`BUDGET=3600`（`u8` UTF-8 字节超预算拒写）、`READ_LEN=3600`（原生 `readText` 超 4096 报 302）、`GAP_MS=16`（原生回调后隔 16ms 再派发下一项）、看门狗 读 1500ms/写 2000ms/mkdir 800ms、`MAX_QUEUE=32`、同 URI 未开始执行的写合并文本、自动 `mkdir(recursive:true)`（EEXIST fail 也继续写）、写固定 `append:false`。业务回调执行时 `busy=true` 且 `inFlight=0`，业务回调内嵌套调 `rd/wr` 只入队不重入原生层。smoke 用 `maxInFlight` 断言恒为 1。
- **文件布局**（`store.js` + `sstore.js`）：
  - `cities.txt`：`name|prov|py|lat.toFixed(2)|lng.toFixed(2)` 以 `;` 连接（≤8 城）。
  - `sum.txt`：`name|temp.toFixed(1)|iconPath|updatedAt|ts` 以 `;` 连接（≤12 条按最旧 `ts` 淘汰），带页内 `_sumMap` 镜像；城市列表离线秒开。
  - `w_<hash36>.txt`：`Store.cityFileUri(name)`，`hash36` 为 `h=(h*131+charCodeAt(i))%2147483647` 再 `.toString(36)`；内容用 `Weather.encodeCache(name, data, ts)` / `decodeCache`（头部 `1|city|ts|updatedAt|curTime|9 个当前值` 共 14 字段；后接 `;` 分隔的 ≤7 天，每天 18 个 `|` 字段、最后一字段为 `^` 连接的 8 个 `HH:MM,temp,pop,code` 逐时点）。改字段必须同步改 decode 与 smoke roundtrip 断言。
  - `loadCityWeather(name)` 必须校验 `dec.city === name` 并恢复 `data.fetchedAt = dec.ts`（防止跨城串数据）。
  - `saveCityWeather` 把城市文件写和 `mergeSummary` 依次放进同一个 fsq FIFO。
  - `removeCityData(name)` **不用原生 delete**：覆盖写空串 `''` 到该城 `w_<hash>.txt`，并从 `sum.txt` 删该城摘要；`cities.txt` 由 `session` 另行走 fsq 回写。
  - 旧 storage 键 `wx_cities_v1`/`wx_wsum_v1` 仅在对应文件为空时**只读回退一次**，永不回写；旧 `wx_wcache_v1` 已废弃不用。
- **SWR 与节流（首页 `index.js`/`index_r.js`、详情 `detail.js`）**：新鲜期 `REFRESH_MS/FRESH_MS = 900000`（15 分钟，按文件里的 `ts` 判定）。必须先完成 `_fileChecked`（读完本地文件）再决定是否自动联网，避免「有新鲜缓存仍抢先发请求」。自动拉网有按城市 `_autoTryAt` **60 秒**节流（防 `onInit`/`onShow` 双触发连发两次）；手动 `refresh(true)`/`onRefresh` 与重试按钮 `force=true` 不受节流。有缓存但拉网失败时 `statusText = '缓存 ' + updatedAt`（无错误时 `updatedAt + ' 更新'`），保留天气与 7 日列表。详情页按 `Store.loadDetail` 的 `city|day` **读取目标城市自己的文件**，不是只读当前 active 城市。

## 模块速查

- `common/weather.js`：WMO `metaOf(code,isDay)` → ≤4 字中文 + 12 个图标键（`wx_<key>.png`）；`buildUrl`（`hourly_3` 56 点 + daily 聚合，响应约 4.1KB）；`buildBatchCurrentUrl/parseCurrentBatch`（城市页多城合并一次 current）；`encodeCache/decodeCache`；`fmtTemp`（`°C`/`°F` 换算后均输出 `数字°`）。fixture 在 `tools/fixtures/`（含 `_open_meteo_beijing_v102.json`）。
- `common/cities.js`：381 城紧凑 `RAW` 单串按需解析（防 JS 堆 OOM），导出 `all/hot/byLetter/find/HOT`，`HOT` 16 城。
- `common/session.js`：页内内存天气 LRU 4 城（保留 active），`addCity` 返回 `added|exists|full|invalid`，至少保留 1 城，`openDetail` 写 `wx_detail_v1`。
- `tools/weather_icon_lib.py`：12 枚简约天气图标（128×128 RGBA，白/浅蓝灰云、金色太阳与闪电）与应用图标的唯一生成源；改图标后需重新生成并同步 `AppScope/res/media/app_icon.png`、`entry/src/main/resources/base/media/icon.png`、`icon_small.png`、根 `应用图标.png` 与 `frames/weather-icons-preview.png`。**天气图标改动必须保持 PNG 尺寸与文件名不变**（HML 按固定文件名引用）。

## 多页运行与模拟器验收经验

- **LiteWearable 每个页面是独立 JS 运行时**：`globalThis` / `Session` 内存不跨页共享，`router` 也不能传自定义参数。跨页传「哪座城哪一天」只能走 `wx_detail_v1`（`store.saveDetail`），天气本体走 `@system.file` 分城缓存。smoke 中用 `Session._reset()` + `Store._resetForTest()` + `fsq._reset()` 模拟新页面冷启动。
- **模拟器抓帧要用原始 hvigor HAP**：`entry/build/default/outputs/default/entry-default-unsigned.hap` 含可渲染的 `.png`；发布用 BIN-only HAP 只有 `.png.bin`，直接给模拟器无法渲染图片。
- **验证真实 `@system.file` 链路的方法**：不要只往 `globalThis.__wxState` 塞内存对象。在 staging 中删除所有 `.bc`（强制加载改过的 `.js`），在 `app.js` 开头注入包装 `globalThis.requireNative` 的脚本（`'system.file'`/`'system.storage'`/`'system.fetch'` 返回同步 mock，其余委托原始 `requireNative`），预置文件文本用 PC Node 跑真实 `Weather.encodeCache` 生成。这样页面走的是完整的 `fsq → store/sstore → 页面` 代码路径，还可在 mock 里统计 `fetch` 次数（验证离线 0 fetch / 断网仅 1 次尝试）与写文件次数（验证在线落盘 2 个文件、删城串行回写）。抓帧 WS 脚本以 `--count 2` 调用跳过首帧 blank，抓完只结束自己启动的 `Simulator.exe` PID（不要全局 `taskkill` 误杀并行实例）。
- **模拟器已知非业务噪音**：① 抓帧后强杀模拟器进程常在 WS 断开之后打 `JS HEAP OOM` / `CppTimer can not deleted by other thread!`（退出拆解日志，统计错误时只统计最后一次 `Websocket client connection closed` 之前的）；② GT 添加页（含 `list.rotation` 表冠绑定）偶发在帧送出后打 `<GLOBAL> ReferenceError: t is not defined` / `TypeError: Expected a function.`：A/B 实测正常代码与禁用 rotation 副本**产出 JPG 的 SHA256 完全相同**（证明像素无影响，属模拟器原生 rotation 异步回调噪音），正式验收图只选业务渲染期 `renderErrs=0` 且 bundle 与最终 HAP 字节等价的截图。`current state(2) is invalid...` 与空 `src` 的 `Failed to parse image src` 也是模拟器常见噪音。

## Git、文档与交付惯例

- 远端：`origin = https://github.com/ydbeggar/LiteHarmonyWeather.git`（公开，GCM 存有 token）。本机直连 GitHub 偶发超时/重置，用 `git -c http.version=HTTP/1.1 push` 或多重试；若 `127.0.0.1:7897` 代理未监听不要设 `http.proxy`。惯例只推 `main` + 附注 tag `v<版本>`（不建 GitHub Release），推后用 `git ls-remote origin` 核对。
- 工程文档：`README.md`、`使用说明.txt`、`docs/design-spec.md`、`docs/v1.0.x.md` 与 `docs/images/*.jpg`（新截图直接字节复制覆盖对应同名 jpg，不要二次有损压缩）；每次升版本新建 `docs/v<版本>.md` 并同步本 `AGENTS.md` 的版本/命令基线。
- 交付目录：主工作区 `C:\Users\Administrator\Documents\轻鸿蒙开发\交付-轻鸿天气-v<版本>\`（app/hap、`git archive HEAD` 源码 ZIP、应用图标与图标总览 PNG、使用说明、design-spec、开发记录、screenshots、实测 `校验信息.txt`）；桌面放 `.app`/`.hap` 与 `轻鸿天气-应用图标.png`（保留旧版桌面文件不删）；完成后向主工作区 `AGENTS.md` 追加工作日志。
