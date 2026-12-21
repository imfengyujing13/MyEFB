# P15 — 机长外站位置感知 OCC、局部 2D 航线地图详情弹窗与目的地四级多样化发牌

请先按顺序阅读 AGENT.md、docs/01_data_catalog.md、docs/02_schedule.md、docs/03_execution_log.md、docs/04_review_and_decisions.md、docs/06_ux_design_principles.md 和 docs/prompts/HANDOFF.md。

请将本指令归档为 `docs/prompts/P15_outstation_occ_route_map_and_diversity.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-012`（确立“机长实时/预计位置单源追踪 + 外站返港与第五航权排班 + 局部 2D 航线地图详情弹窗 + OCC 目的地四级分类与防重复发牌算法”），严格遵守 `docs/06_ux_design_principles.md` 全部 15 条铁律（零新增重型依赖、不改 Supabase 表结构、严格 24 小时制、零个人化硬编码、兼容旧快照无损迁移），完成以下 5 项开发任务：

### 1. 机长位置引擎 + 外站返港 / 第五航权延伸排班（`occScheduler.ts`、`OccDispatchModal.tsx`、`DispatchModal.tsx`）
- **新增单源位置推演函数 `getPilotLocationState(tasks, logs, homeBaseIcao)`**：
  - 优先级 1（活跃单程/执飞中）：若存在处于 `OUTBOUND` 或 `INBOUND` 的活跃任务（无论 `PIC` 还是 `DEADHEAD`），则机长预计到达站为当前活跃航段目的站 `activeDestIcao`（如 `CX809 VHHH→PHNL` 执飞中时，预计下一出发站为 `PHNL`，可用时刻顺延至该航段 `etaUtc` 之后）；若处于 `TURNAROUND`，当前位置为外站 `outboundDestIcao`。
  - 优先级 2（无活跃任务）：按 `ataUtc || atdUtc` 降序读取 `Logbook` 中**最近一条任意角色（包含 `DEADHEAD` 与 `PIC`）**的记录，以该条记录的到达站 `arrivalIcao` 作为机长当前实际位置（若无日志或等于基地，则位于 `homeBaseIcao`）。
- **OCC 自动外站模式（当当前/预计位置 `!== homeBaseIcao` 时默认启用）**：
  - 在 `OccDispatchModal` 顶栏清晰展示位置与状态（例如：`执飞中 · 预计 05:27Z 抵 PHNL → 预排 PHNL 下一程` 或 `当前位于外站 PHNL → 优先安排返港 / 第五航权延伸`），同时提供一个紧凑的 1 键切换开关：**`从外站 [ICAO] 出发`** / **`忽略位置 · 从基地 [HOME] 排班`**。
  - 处于外站模式时，OCC 发派逻辑如下：
    1. **方案 A 强制置顶「外站返港主线（`[OUTSTATION] → [HOME]`）」**：自动匹配航线库对应的回程航班号（如 `PHNL → VHHH` 匹配 `CX808`；若航线库无记录则由四级配号器生成合规偶数回程号），优先分配停靠在该外站的飞机（或同级适航飞机），若上程/当前程为 `DEADHEAD` 则默认分配为 `PIC` 主驾并核算出外站合理酒店休息与 `ETD`（支持单程接单）。
    2. **方案 B / C / D 提供「第五航权外站延伸线（`[OUTSTATION] → [ONWARD]`）」**：以当前外站为起点，实时从 `globalAirports.json` 按真实大圆距离计算航时，结合用户筛选的时长档位/大区/目的地级别，推荐从该外站出发的第五航权延伸单程/联程任务（如从 `PHNL` 延飞美西/加拿大/日本/澳新/大溪地等），标注 **`第五航权延伸`** 徽章并 100% 通过 `passesHardDispatchGate` 校验。
- **签派弹窗联动（`DispatchModal.tsx`）**：当机长当前处于外站（且无活跃任务）直接点击首页「立即签派新航班 / 新建签派任务」时，若未从指定航线卡片点入，默认将出发机场预填为机长当前外站（如 `PHNL`）并附一行快捷提示「一键设为返港至 VHHH」或「切回 VHHH 出发」。

### 2. 航线蓝图库交互升级（`RoutesView.tsx`）
- **去/回程航班号可点击切换方向**：
  - 在每张航线卡片上，将去程航班号（原蓝标）与回程航班号（原灰标）改造为紧凑的可点击分段胶囊。
  - 默认选中去程（显示 `VHHH → DEST`、去程航班号高亮、目的站当地 24h 时间）；点击回程号后，卡片动态切换为回程视角（显示 `DEST → VHHH`、回程航班号高亮、基地/对应目的站当地 24h 时间与预计方向标签）。
- **按钮精简合并**：
  - 将每张航线卡片底部的「签派往返任务」+「单程」两个按钮重构为 **`签派任务`**（主按钮）+ **`航线详情`**（次按钮）。
  - 点击 **`签派任务`** 打开统一 `DispatchModal`：自动带入该航线与卡片当前选中的方向（若用户将卡片切到了回程如 `CX808`，弹窗默认按该方向预填单程，同时允许在弹窗内 1 键切换「往返 / 去程单程 / 回程单程」与执飞角色）。

### 3. 共用「局部 2D 航线地图详情弹窗」（`RouteDetailModal.tsx`，服务 `RoutesView` & `LogbookView`）
- **新建纯离线可复用组件 `app/src/components/RouteDetailModal.tsx`**（严禁引入新 npm 地图库，复用现有 `d3-geo`、`topojson-client`、`world-atlas`、`globalAirports.json` 与 `mapGeometry.ts`）：
  - **局部自适应 2D 地图画布**：
    - 使用球面插值中点 `d3.geoInterpolate(originCoord, destCoord)(0.5)` 动态计算中心经度并设置 `projection.rotate([-centerLon, 0])`，彻底解决跨 180° 国际日期变更线（如 `VHHH ↔ PHNL`）与跨高纬极区的地图割裂问题；
    - 使用 `projection.fitExtent` 自动将地图缩放并居中贴合起降机场与航迹包围盒（留出舒适内边距），呈现深海蓝底 + 清晰陆地轮廓 + 起降机场高亮标（ICAO + 城市名）+ 航线曲线 + 关键航点圆点（若有 `trackPoints` 则绘制真实航点轨迹并在沿线标注精简节点，无轨迹则绘制球面大圆弧线并标出距离/航向）。
  - **双模式清晰信息呈现**（减少大段散落文字，改用清爽仪表栅格）：
    1. **航线蓝图模式（从 `RoutesView` 点「航线详情」进入）**：支持弹窗内一键切换去程/回程方向，展示局部 2D 地图（若 `Logbook` 中有该航线历史真实轨迹则自动叠加提示）、大圆距离、参考空中/轮挡时间、四级航班号归属（`T1/T2/T3/T4`）、运行/宵禁限制、两地实时 Sim Clock 24h 时间、该航线历史执飞记录摘要，底部直通「签派此航线」按钮。
    2. **历史飞行日志模式（从 `LogbookView` 新增的「航线详情」按钮进入）**：展示当次执飞的局部 2D 轨迹地图、突出展示大号 24h `ATD / ATA`（UTC + LT）与飞行时长、航班号/注册号/机型/角色（PIC 或 DEADHEAD）、AIRAC、备降场 `ALTN`、航路类型标签、完整航路字符串（含一键复制按钮）与运行备注。
- 在 `LogbookView.tsx` 每条历史记录的操作栏中（`编辑` 旁）新增紧凑的 **`航线详情`** 按钮。

### 4. OCC「目的地级别」筛选 + 宝藏航点扩充 + 防重复多样化发牌算法（`occScheduler.ts`、`OccDispatchModal.tsx`）
- **新增 4 级目的地分类 `DestinationTier`**：
  - `'ALL'`（全部级别）、`'MEGA_HUB'`（国际枢纽）、`'METRO'`（一线都会）、`'REGIONAL_CITY'`（二线特色）、`'HIDDEN_GEM'`（小众宝藏）。
  - 为现有 36 组国泰内置航线及全部 A/B 类拓展池机场精准打上 `destinationTier` 标签。
- **扩充高乐趣「小众宝藏 / 风景度假」离线航点池**：
  - 核查并补齐（若 `globalAirports.json` 缺失则连同 `buildAirports.mjs` 一并补全经纬度与 IANA 时区）约 12–15 个精选 MSFS 宝藏与特色航点加入 B 类拓展池，例如：`NZQN` 皇后镇、`VRMM` 马尔代夫马累、`WADD` 巴厘岛、`ROAH` 冲绳那霸、`NTAA` 大溪地帕皮提、`FIMP` 毛里求斯、`PANC` 安克雷奇、`LPMA` 马德拉丰沙尔、`LDDU` 杜布罗夫尼克、`NZCH` 基督城、`ZPLJ` 丽江、`ZGKL` 桂林、`KSFO` 旧金山、`CYHZ` 哈利法克斯等（全部严守 P14.2 四级航班号宪章与 `passesHardDispatchGate` 零冲突校验）。
- **升级随机发牌与防重复算法**：
  - 在 `OccDispatchModal` 中维护会话级最近展示冷却集合 `recentShownIcaos`（保留最近 3 批已出现的目的站，点击「换一批 / 盲盒」时强力降权/跳过冷却期内目的站，候选池耗尽时自动重置冷却）。
  - 当 `destinationTier === 'ALL'` 且未限定单一来源时，4 张方案卡（A/B/C/D）采用**跨级别与跨大区均衡抽样**（尽量避免 4 张全是一线大枢纽，让每批同时包含枢纽/都会、二线特色与小众宝藏选项）。
  - 在 `OccDispatchModal` 筛选区新增紧凑的一行 **目的地级别胶囊条**（`全部级别 / 国际枢纽 / 一线都会 / 二线特色 / 小众宝藏`），并在方案卡标签区柔和展示对应级别标签；同步更新 AI 态势复制摘要纳入当前位置（外站状态）与目的地级别筛选。

### 5. 校验、15 条 UX 铁律自检、文档同步与 Git 推送
- 全部新增与修改文案完整同步至 `zh-CN.ts` 与 `en.ts`，全站严格 24 小时制、适配 1440px 桌面端与 390px iPhone 竖屏。
- 编写并运行自动化测试脚本 `verify_p15.mjs` 验证 6 项核心断言（执飞中位置预排、外站落地位置闭环、目的地四级筛选与防重复、四级航号零出错门禁、跨日界线/跨极局部地图投影几何、既有回归）。
- 逐条对照 `docs/06_ux_design_principles.md`（15 条铁律）执行自检并写入 `docs/03_execution_log.md`。
- 执行 `git grep --cached` 安全检查确保零敏感凭据；运行 `tsc -b && vite build` 确保零报错。
- 更新 `docs/02_schedule.md`、`docs/03_execution_log.md` 与 `docs/prompts/HANDOFF.md`，规范提交：`feat: add outstation-aware OCC dispatch, localized 2D route detail maps and destination tier diversity`，并执行 `git push` 触发 Vercel 自动更新 `my-efb.vercel.app`。
