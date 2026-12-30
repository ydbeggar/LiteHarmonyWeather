# 轻鸿天气

面向 HarmonyOS LiteWearable 手表的轻量天气应用，包名 `com.liteharmony.weather`，vendor `liteharmony`，作者「豚鼠」，仅使用 `ohos.permission.INTERNET` 权限。**API 基线 10（`4.0.0(10)` / `40000010`）**，同时适配方形 FIT 5 Pro（408×480，`rect`）与圆形 GT（466×466，`circle`）双形态（共 10 个页面）。

- 当前版本：**v1.0.3 (1003)**（每次冷启动优先读本地文件缓存，不再每次重拉天气）
- 当前天气 + 未来 7 日预报；日详情三页：概况 4 指标 → 3 气象指标 + 日出日落 → 2×4 逐时卡片（共 8 个 3 小时间隔时点）
- 本地持久化缓存（v1.0.3 重构）：完整天气、城市摘要、城市列表通过 `@system.file` 落在应用沙箱 `internal://app/wx`，未连手机、断网时也能直接查看已缓存数据；`@system.storage` 仅保留 4 个 `<110B` 的极小键
- 严格串行文件队列 `common/fsq.js`：任意时刻最多 1 个原生 `@system.file` 调用在飞，单文件硬上限 **3600 UTF-8 字节**、单次读取固定 `length:3600`
- 15 分钟新鲜期 SWR + 60 秒自动请求节流：缓存新鲜时零联网；过期后台静默刷新，断网失败保留旧数据并显示「缓存 HH:MM」；点温度或「重新加载」强制手动刷新
- 自绘简约风格天气图标 12 枚（`common/wx_*.png`，v1.0.3 全部重新绘制弃用旧图标）
- 全部 10 页可读性重排：单字重 `SourceHanSansSC-Regular` 靠字号与白度分层，FIT 全部字号 ≥24px、GT 全部字号 ≥22px，所有按钮/胶囊文字严格居中
- 自建全国 381 城拼音数据库，按首字母（A–Z）三页 3×3 宫格筛选或从 16 个热门城市中添加，最多 8 城
- 摄氏度 / 华氏度切换、屏幕常亮开关、表冠与手势操作

## 界面截图

以下截图全部来自最终构建 HAP 在 DevEco liteWearable 无头模拟器中的真实渲染（页面 bundle 与最终 HAP 字节一致，渲染期 0 JS 异常），通过注入 mock `@system.file` / `@system.storage` / `@system.fetch` 走完整 `fsq → store/sstore → 页面` 真实缓存链路。

| 首页（离线文件缓存 0 请求） | 首页（华氏度 + 断网缓存回退） | 详情第 1 页 · 概况 | 详情第 3 页 · 逐时 |
| --- | --- | --- | --- |
| ![首页](docs/images/home.jpg) | ![华氏度与缓存回退](docs/images/home-f.jpg) | ![详情概况](docs/images/detail.jpg) | ![逐时卡片](docs/images/hourly.jpg) |

| 详情第 2 页 · 风压与日出日落 | 跨页读上海独立缓存 | 城市列表 | 删除确认 | 删除成功提示 |
| --- | --- | --- | --- | --- |
| ![风压与日出日落](docs/images/detail-more.jpg) | ![其他城缓存](docs/images/detail-other.jpg) | ![城市](docs/images/cities.jpg) | ![删除确认](docs/images/cities-delete.jpg) | ![删除成功](docs/images/cities-toast.jpg) |

| 添加城市 | 首字母筛选 | 设置 | 无缓存失败重试 |
| --- | --- | --- | --- |
| ![添加](docs/images/add.jpg) | ![首字母](docs/images/letters.jpg) | ![设置](docs/images/settings.jpg) | ![失败](docs/images/error.jpg) |

| 圆屏首页 | 圆屏详情概况 | 圆屏风压与日出 | 圆屏逐时 |
| --- | --- | --- | --- |
| ![圆屏首页](docs/images/round-home.jpg) | ![圆屏详情](docs/images/round-detail.jpg) | ![圆屏风压日出](docs/images/round-detail-more.jpg) | ![圆屏逐时](docs/images/round-hourly.jpg) |

| 圆屏城市 | 圆屏添加 | 圆屏首字母 | 圆屏设置 |
| --- | --- | --- | --- |
| ![圆屏城市](docs/images/round-cities.jpg) | ![圆屏添加](docs/images/round-add.jpg) | ![圆屏首字母](docs/images/round-letters.jpg) | ![圆屏设置](docs/images/round-settings.jpg) |

天气图标总览见 [`frames/weather-icons-preview.png`](frames/weather-icons-preview.png)。

## 本地缓存说明（v1.0.3）

LiteWearable 的 `@system.storage` 单值必须 **<128B**（总条目 ≤50），超限会**静默写失败且不报错**。v1.0.2 把约 1.4KB 的完整预报写入 `wx_wcache_v1`、城市摘要写入 `wx_wsum_v1`、4 城以上列表写入 `wx_cities_v1`，真机上全部静默丢失，导致每次打开软件都重新拉天气。

v1.0.3 改为「小配置走 storage、所有天气与列表走 `@system.file`」，所有文件读写共用 `common/fsq.js` 一条全局 FIFO 严格串行：

| 位置 | 文件 / 键 | 内容与格式 | 典型大小 / 上限 |
| --- | --- | --- | --- |
| `@system.file` | `internal://app/wx/w_<hash36>.txt` | 单城 7 日完整预报紧凑文本（当前天气 + 7 天日指标 + 每日 8 个逐时点 + 拉取时间戳） | 实际约 1.3–1.5KB；硬预算 ≤3600 UTF-8B，读 `length:3600` |
| `@system.file` | `internal://app/wx/sum.txt` | 各城摘要 `name\|temp\|iconPath\|HH:MM\|ts`（`;` 分隔，最多 12 条按时间淘汰） | 约 200–500B，城市列表离线秒开 |
| `@system.file` | `internal://app/wx/cities.txt` | 城市列表 `name\|prov\|py\|lat\|lng`（`;` 分隔，最多 8 城） | 约 200–300B |
| `@system.storage` | `wx_active_v1` / `wx_unit_v1` / `wx_keep_on_v1` / `wx_detail_v1` | 当前城市名、`c`/`f`、常亮 `1`/`0`、详情交接 `城市\|日序号` | 写前强制 `u8 ≤ 110B`，超限不调原生 `set`；`get` 600ms 超时回退 |

- 缓存文件名 `hash36` 由城市名经 `h=(h*131+charCodeAt)%2147483647` 再 `.toString(36)` 生成，381 城无冲突。
- 每次成功拉取单城天气后，`Store.saveCityWeather` 把「该城 `w_<hash>.txt` 覆盖写」与「`sum.txt` 摘要合并写」依次放进同一个 fsq FIFO，保证严格一个接一个落盘。
- 删除城市时把对应 `w_<hash>.txt` 覆盖写为空串、从 `sum.txt` 移除该城摘要，并回写 `cities.txt`（全部走 fsq 串行，不调用原生文件 delete）。
- 旧 storage 键 `wx_cities_v1` / `wx_wsum_v1` 仅作只读回退兼容（新装/升级首次无文件时兜底），不再回写；旧 `wx_wcache_v1` 不再读写。
- 仅在内存中保留、不落盘的数据：本页运行时的天气对象 LRU（最多 4 城）、网络错误状态与 `_sumMap` 内存镜像（每次冷启动从文件重读）。图标本身不下载不缓存，只存应用内置 12 枚 PNG 路径。

## 数据来源

- 预报：Open-Meteo Forecast API（`https://api.open-meteo.com/v1/forecast`，无需 Key）
  - `current`：温度、体感温度、湿度、降水、天气代码、气压、风速、风向、昼夜
  - `hourly`：逐时温度、降水概率、天气代码（`temporal_resolution=hourly_3`，7 天 56 个 3 小时点）
  - `daily`：最高/最低温度、体感极值、日出日落、紫外线、降水量、最大风速、风向及湿度范围/平均气压/平均风速/主导风向等聚合字段
  - 固定 `timezone=Asia/Shanghai&forecast_days=7`；完整响应约 4.1 KB，低于 LiteWearable fetch 单包限制
- 城市：381 个国内城市（含直辖市、地级市、自治州、盟等），首字母按拼音并人工修正多音字（重庆 chongqing、六安 luan、厦门 xiamen、蚌埠 bengbu、亳州 bozhou、东莞 dongguan、乐山 leshan、吐鲁番 tulufan、拉萨 lasa、阿勒泰 aletai、齐齐哈尔 qiqihaer、巴彦淖尔 bayannaoer、衢州 quzhou、丽水 lishui、台州 taizhou 等）。
- 声明：天气数据来自 Open-Meteo；数据可能有延迟，仅供参考；不构成出行或安全建议。

## 工程结构

```
AppScope/                         应用级配置与图标（1.0.3 / 1003）
entry/src/main/
  config.json                     包名、API 10 (40000010)、版本 1.0.3 (1003)、10 页路由、distroFilter
  resources/                      字符串、颜色、92×92 应用图标
  js/MainAbility/
    app.js
    common/                       公共模块（纯 ES5、零正则字面量）
      cities.js                   381 城紧凑数据库（RAW 串按需解析）
      weather.js                  WMO 码映射、Open-Meteo 解析、缓存编解码 encodeCache/decodeCache、格式化
      net.js                      网络请求（@system.fetch，20 秒超时、错误分类）
      fsq.js                      @system.file 全局严格串行队列（预算 3600B、读长 3600、16ms 间隔、看门狗）
      sstore.js                   轻量基础存储（4 个 ≤110B storage 小键 + cities.txt），供 session 直接引用
      store.js                    完整持久化门面（委托 sstore + sum.txt + 每城 w_<hash>.txt 完整预报）
      session.js                  多页共享会话（仅依赖 sstore，避免拖入 weather.js 撑大页面 bundle）、4 城内存 LRU
      layout.js                   形态识别（rect/circle）与 ready 门控
      nav.js / gesture.js / crown.js / screen.js  页面跳转、手势、表冠焦点、常亮
      wx_*.png (12) / ic_*.png (6) / shader.png
    pages/
      index, index_r              首页（当前天气大字直读 + 7 日预报列表）
      detail, detail_r            详情（3 分页纵向 swiper：概况 4 指标 / 3 指标+日出日落 / 2×4 逐时卡）
      cities, cities_r            城市列表 / 删除确认 / 自绘 Toast
      add, add_r                  添加城市（热门 16 城 + 首字母三页 3×3 宫格覆盖层）
      settings, settings_r        设置（°C/°F、屏幕常亮、版本 1.0.3 (1003)、作者豚鼠、三行声明）
tools/                            构建、打包、校验、冒烟测试（smoke.js）与图标生成（weather_icon_lib.py）
docs/                             设计规格、版本记录（v1.0.0～v1.0.3）与 README 图片
```

10 个页面均带 `ready` 门控与 `if` 渲染，不使用 `<input>` 组件；页面脚本为纯 ES5 写法，不含正则字面量与 ES6 语法。每页原始编译 JS 必须 <48KB（否则 hvigor 不生成 `.bc`）。

## 构建与验证

环境：DevEco Studio 26.0.1.450、SDK 26.0.1.130、hvigor 6.26.22；构建目标 `4.0.0(10)`。PowerShell 执行策略受限时使用 `tools/build.cmd`。

```powershell
Set-Location C:\Users\Administrator\Documents\DevEcoStudioProjects\LiteHarmonyWeather
.\tools\build.cmd                 # 冒烟 + release 构建 + BC/48KB 预检 + 正式包打包 + 静态校验
node tools/smoke.js               # 735 项冒烟断言
node tools/check-lite-compat.js entry\src\main\js\MainAbility
```

本版构建结果：

- 冒烟测试 **735/735 通过**，Lite 兼容检查通过
- 10/10 页原始页面 JS <48KB（最大 46,478 B），10/10 `.bc` 转换成功
- 正式包为 BIN-only：39 条目、0 原始 `.png`（21 个 `.png.bin`）、0 个 `.bc`（移除 11 个共 354,230 B），包内最大页面 JS 45.4 KB
- 产物（位于 `dist/unsigned/`）：
  - `轻鸿天气-v1.0.3-unsigned-final.hap`：195,659 B，SHA256 `20930C31B9B577FFFD032576B1AFD1FF30123A95BA848504005D3F3F04E0D3C8`
  - `轻鸿天气-v1.0.3-unsigned-final.app`：180,122 B，SHA256 `64F5F27065DE6E124759B02DB87BD82EBFB7116E66C03A16BAAFC6E4C1646870`

详见 [docs/v1.0.3.md](docs/v1.0.3.md)（历史版本见 [docs/v1.0.2.md](docs/v1.0.2.md)、[docs/v1.0.1.md](docs/v1.0.1.md)、[docs/v1.0.0.md](docs/v1.0.0.md)）。

## 文档

- [使用说明](使用说明.txt)
- [设计规格](docs/design-spec.md)
- [安装与签名说明](docs/install.md)
- [v1.0.3 开发记录：文件离线缓存、UI 可读性重排与简约图标](docs/v1.0.3.md)
- [v1.0.2 更新记录：API 10 与低 fetch 优化](docs/v1.0.2.md)
- [v1.0.1 修复记录](docs/v1.0.1.md)
- [v1.0.0 开发记录](docs/v1.0.0.md)

作者：豚鼠。本项目非商用，仅供学习与个人使用。
