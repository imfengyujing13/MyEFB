# 03 — 执行日志（Execution Log）

> **规则**：Antigravity 每次完成开发、调试或配置任务后，必须按时间倒序（最新的写在最上面）在此追加记录，严禁事后补写。

---

## [P20 MSFS SimConnect 轻桥接 Phase 1、OOOI/TOC/S/C/TOD 状态机与 Mac 端回放联调 (`v20.0`)] 2026-12-29 16:45 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档指令至 `docs/prompts/P20_msfs_simconnect_light_bridge_phase1.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-024`。
  2. **任务 1 — 扩展前端纯可选数据模型（`app/src/types/efb.ts`、`storageService.ts`、`airlinePresets.ts`）**：
     - 新增 `StepClimbEvent`、`FlightTelemetryEventLog`、`LiveSimTelemetrySnapshot`、`TelemetrySourceMode`、`LiveSimTelemetryPhase`、`LiveSimTelemetryWarning`。
     - 在 `DispatchTask`、`DispatchLegPlan`、`TaskLeg`、`FlightLogEntry` 新增纯可选 `oooi?: FlightTelemetryEventLog`，并在 `PilotProfile` 新增 `telemetryEnabled`（默认 `false`）、`telemetryAutoSyncSimTime`（默认 `false`）、`telemetryMode`（默认 `'OFF'`）、`telemetryLocalPort`（默认 `18765`）；旧快照与历史 `Logbook` 工时 SSOT（`durationMinutes`）100% 无损兼容。
  3. **任务 2 — 独立 Python 轻桥接包 `bridge/msfs_bridge/`（Mac 免安装可运行 + Windows 可直连）**：
     - `state_machine.py`（纯标准库）：实现 `compose_sim_utc` 跨 `00:00Z` 午夜与跨年安全进位，及防抖 `OUT / OFF / TOC / S/C（多段阶梯爬升）/ TOD（-400 ft 候选、-1,500 ft 确认）/ ON（保留首次触地 UTC 与 touchdown_fpm）/ IN` 状态机与 `BLK / FLT` 核算，自动输出 `PAUSED / CRASHED / DISCONNECTED` 告警。
     - `simconnect_adapter.py`：延迟导入 `SimConnect`（Mac 导入不崩溃、运行给友好提示），完整映射 MSFS 常用 SimVar 与断线重连。
     - `publisher.py`：`LocalJsonPublisher`（原子 JSON + 标准库 `ThreadingHTTPServer` CORS `http://127.0.0.1:18765/telemetry`）与 `SupabaseTelemetryPublisher`（仅走 `anon key` + 用户登录 JWT / RLS，巡航 45s 节流、阶段跳变与告警即时推送，严禁 `service_role`）。
     - `mock_replay.py` & `main.py`：内置确定性 `VHHH → HECA` 全航程剧本（含跑道颠簸、600 ft 巡航掉高防误报、`FL360→FL380` 阶梯爬升、10s 暂停、跨午夜进位、`-145 fpm` 接地）与 `--crash` 坠机/CTD 剧本，支持 `--speed` 与 `--export` 导出 Web UI 回放 JSON；补齐 `config.example.toml`、`requirements.txt`、`bridge/.gitignore`、`bridge/supabase_telemetry_optional.sql`（RLS `auth.uid() = user_id`）及中文 `bridge/README.md`（含宿舍 Windows 3 步运行法与 PyInstaller 命令）。
  4. **任务 3 & 4 — 前端遥测服务与全端克制集成 + `v20.0` 双语同步**：
     - 新建 `app/src/services/telemetryService.ts`：支持 `OFF / LOCAL_POLL / SUPABASE / REPLAY` 四态、`STALE_HEARTBEAT`（活跃飞行阶段 `>180s` 自动追加告警）、Supabase 缺表（404/42P01/PGRST205）静默优雅降级、`parseTelemetryReplayJson` 回放解析与 `mergeOoooIEvents` 非破坏性合并。
     - `HeaderBar.tsx`：仅在 `telemetryEnabled` 且收到新鲜帧时展示极简联机微标（绿 `MSFS` / 琥珀 `PAUSED` / 红 `CRASH` 或 `失联` / 青 `REPLAY`），点击弹出精简状态卡；`App.tsx` 支持 `telemetryAutoSyncSimTime` 自动对齐（仅偏差 `>=20s` 或暂停态变化时写入，防循环重绘）且在去程/回程/多航段落地时无损归档 `FlightLogEntry.oooi`。
     - `DispatchView.tsx`：活跃任务卡新增单行实时指标条（`FL380 · 482 kt · FOB 42.5T · BLK / FLT`）、高对比异常告警条及默认折叠的 `节点时间 (OOOI / TOC / S/C / TOD)` 抽屉（支持一键回填 `ATD / ATA` 与 24h 手动微调）。
     - `LogbookView.tsx`：仅在存在 `oooi` 数据时于展开态整洁展示 `BLK / FLT`、`OUT / OFF / ON / IN`、`TOC / S/C / TOD` 与接地率 `fpm`，不改动旧记录外观与 `durationMinutes` SSOT。
     - `AirlineHubModal.tsx`：新增默认折叠的 `MSFS 轻桥接 (可选)` 配置区（总开关、三模式切换、本地端口、自动同步 `Sim Time`、`导入模拟回放 JSON` 与 `测试连接`，零 `service_role`）；版本升级至 **`v20.0`** 并同步 `zh-CN.ts` / `en.ts`。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：遥测默认关闭零噪音；开启后仅占 1 行紧凑指标条，OOOI 抽屉与设置抽屉均默认折叠，一键回填 `ATD/ATA` 仍保留落地确认边界。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：手动 OOOI 编辑复用 `UtcDatetimePicker`（严格 24h 且防 iOS 放大），仅点「手动微调」后展开。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：`HeaderBar` 联机微标与 `DispatchView` 节点时间全部加 `whitespace-nowrap` 与 `flex-wrap`，390px 竖屏零叠字零溢出。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与零冲突航班号：`LogbookView` 历史 `durationMinutes` SSOT 与 0 `oooi` 旧记录 100% 不受影响，所有节点时间采用严格 24h `DD MMM HH:MMZ`。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`AirlineHubModal` 模式切换使用 3 枚分段按钮（零 `<select>` 压图），全仓 0 可见 `AIRAC`、0 `service_role`。
- **新增/修改文件列表**：
  - `docs/prompts/P20_msfs_simconnect_light_bridge_phase1.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `bridge/msfs_bridge/__init__.py`, `bridge/msfs_bridge/state_machine.py`, `bridge/msfs_bridge/simconnect_adapter.py`, `bridge/msfs_bridge/publisher.py`, `bridge/msfs_bridge/mock_replay.py`, `bridge/msfs_bridge/main.py`, `bridge/tests/test_state_machine.py`, `bridge/config.example.toml`, `bridge/requirements.txt`, `bridge/.gitignore`, `bridge/supabase_telemetry_optional.sql`, `bridge/README.md`
  - `app/src/services/telemetryService.ts`（新增）, `app/src/types/efb.ts`, `app/src/data/airlinePresets.ts`, `app/src/services/storageService.ts`, `app/src/utils/multiLegOps.ts`, `app/src/components/HeaderBar.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/App.tsx`, `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`, `app/vite.config.ts`
- **校验与安全检查结果**：
  - `python3 -m unittest discover -s bridge/tests -v`：4 项单测全部通过（0.001s，覆盖 `VHHH→HECA` 全节点、跑道颠簸/巡航 `<1500ft` 掉高防抖、跨午夜/跨年进位、`PAUSED/CRASHED/DISCONNECTED`）。
  - `verify_p20.mjs` 4 项硬证明全部通过（Python 回放包导出→前端解析 47 帧端到端贯通、零 `oooi` 旧快照向后兼容与 SSOT 保真、离线/缺表降级与 `>180s STALE_HEARTBEAT` 检测、OOOI 归档至 `FlightLogEntry.oooi`、零 `service_role` / 零 `AIRAC` / 零 `<select>` 压图 / `dist/sw.js` 含 `v20.0`）。
  - 全部 12 套既有回归（`verify_p19_4.mjs` 至 `verify_p16.mjs`）100% 通过（仅将 `verify_p19_2`–`verify_p19_4` 的 `dist/sw.js` 版本戳正则放宽至向前兼容 `/v(19|20)\.\d+/`）；`npm --prefix app run build` 零报错（1.40s）；`git grep --cached` 零凭据泄露，未修改 `git config`。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可在 Mac 直接导入 `mock_replay.py --export` 生成的回放 JSON 预览全套联机体验，回宿舍 Windows PC 后按 `bridge/README.md` 3 步直连 MSFS。

---

## [P19.4 FIDS 实时 Sim/LT 同步时钟、客运航线全面提频、按航程分级选机、AI 机组防分身与中文城市简称 (`v19.4`)] 2026-12-29 16:05 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P19_4_fids_clock_route_frequency_boost_and_crew_diversity.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-023`。
  2. **任务 1 — `FidsBoardModal.tsx` 顶栏实时 `Sim Time` & `LT` 同步时钟**：
     - 标题栏复用应用层 `Sim Clock`（传入 `simNowMs` 并在模态框内以 1 秒间隔实时驱动 `getActiveClockDate`）：展示 `SIM` / `REAL`（含暂停/倍速状态）微标 + 严格 24h UTC 日期时间（`DD MMM HH:MM:SSZ`）+ 当前大屏机场 `LT` 与偏移（零时区严格归一化为 `UTC+0`）；切换至外站大屏时附加紧凑基地 `VHHH LT` 对照。
     - 桌面 `1440px`（`hidden md:flex`）单行置于标题与 `×` 关闭按钮之间；iPhone `390px`（`flex md:hidden`）自动置于标题下方极简一行，使用 `tabular-nums` + `whitespace-nowrap` 确保零叠字零横向溢出。
  3. **任务 2 — 直飞客运全面提频（淘汰 2 班/周）+「短途小机 / 洲际大机」分级选机（`scheduleTimetableEngine.ts`）**：
     - 全面升级 `buildTimetableRoutePool` 频次策略（严格零改动用户个人 `routes`）：淘汰原 `personalTailCount > 45` 强制降为 `2–3` 班/周的规则，所有直飞客运模板计划周频次提升至 `5–7+` 班/周（含 `HECA` 7 班/周、`KEWR` 6 班/周、`KLGA` 6 班/周）。
     - 改造 `getTypeTiersForTemplate` 与 `pickTailForRotation` 为两级选机：短途（`≤ 4.5h`）严格先用 `A21N → B773 → A333`（仅区域池全满才允许宽体溢出）；中程（`4.5–7.5h`）选 `A333 → B773 (≤ 3,750 NM) → A359`；远程/超远程（`> 7.5h`）100% 集中 `A359 / A35K / B77W`；货运严格 `B748F / B744F`。
     - 同步优化 24 小时远程三波次均衡（含 `EGCC` 调整至午间波次）、紧凑间隙尾号打包（减少时间轴碎片）及 Stage 3A/5A 轮转分批机制；顺手修正 `airspaceCorridors.ts` 中 `isEurope` 经度下限至 `-26°` 使 `VHHH ↔ BIKF`（冰岛）纳入中亚绕飞走廊。
     - **实测频次分布**：
       - 标准公司航网（101 客运直飞航点）：实际 7 天排班 **101/101（100%）达到 5–7+ 班/周**（`7+`: 91、`6`: 6、`5`: 4、`<5`: 0）。
       - 140 条模拟个人航线 + 背景合并压力场景（193 客运直飞航点，严禁改动 `routes`）：计划周频次 `7+`: 157、`6`: 24、`5`: 12、`<5`: 0；7 天实排 `7+`: 132、`6`: 26、`5`: 14、`<5`: 21（`HECA=7x/wk`、`KEWR=6x/wk`、`KLGA=6x/wk`，全部短/中程 100% 达 5–7+ 班/周；仅 21 条低优先级远程/超远程个人或次级背景线因 80 架在役远程宽体物理排班上限落于 2–4 班/周，无任何航线饿死至 0–1 班/周）。
  4. **任务 3 — 扩充 AI 机组池（240 组/风格）+ 区间防分身校验（新建 `aiCrewRoster.ts`、`scheduleTimetableEngine.ts`、`livingFleetEngine.ts`）**：
     - 新建共享 `app/src/utils/aiCrewRoster.ts`，为 5 大航司风格（`ASIA_INTL / JAPAN / EUROPE / GULF / OCEANIA`）各生成 **240 组** 互异确定性机长+副驾组合（零个人化硬编码）；实现 `createAiCrewAllocator` 区间重叠检测（分离 `45m` 缓冲区间与严格空中区间）及 `livingFleetEngine.ts` 终态防分身兜底，24h 每 30 分钟全扫描（峰值 124 架同时在飞）实现 **0 组 AI 机组空中分身**。
  5. **任务 4 & 5 — 轻量中文城市名映射（新建 `airportCityZh.ts`）与 `v19.4` 升级**：
     - 新建 `app/src/utils/airportCityZh.ts`（`formatLocalizedAirportCity` & `getPreferredZhCity`），补齐 `PGUM`（关岛）、`RCTP`（台北）、`ZMUB`（乌兰巴托）、`HECA`（开罗）、`KEWR`（纽瓦克）、`KLGA`（纽约拉瓜迪亚）等常见全球机场中文简称，在 `FidsBoardModal`、`CompanyNetworkPanel` 与时刻表中文检索一致呈现；升级 `vite.config.ts`、`App.tsx`、`AirlineHubModal.tsx` 至 **`v19.4`** 并同步 `zh-CN.ts` / `en.ts`。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：FIDS 实时时钟直接内嵌于标题栏（不新增额外高占用面板），与主顶栏共享同一 `Sim Clock` 源。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：390px 移动端时钟采用 `11px font-mono tabular-nums` 置于标题下方极简一行，`×` 关闭钮固定右上角不拥挤。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：FIDS 时钟、2444 槽位时刻表与 240 组防分身机组严格遵循 `Sim Clock`；全部时钟胶囊与城市名均加 `whitespace-nowrap` 且严格中英分离（`zh-CN` 显示 `关岛/台北/乌兰巴托`，`en` 显示英文城名）。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：严格 24h（`DD MMM HH:MM:SSZ` + `HH:MM LT · UTC+0`）；0 改动用户 `routes`、0 写入 `Logbook`、240 组 AI 机组零个人硬编码、2444 槽位 0 黑名单冲突 / 0 同日重号 / 0 俄领空点入界。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`verify_p16_1.mjs` 复测全站 19 组件 0 `<select>` 压图、50 文件 0 旧冗余文案、`UTC+0` 严控；全仓 0 可见 `AIRAC` UI。
- **新增/修改文件列表**：
  - `docs/prompts/P19_4_fids_clock_route_frequency_boost_and_crew_diversity.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/aiCrewRoster.ts`（新增）, `app/src/utils/airportCityZh.ts`（新增）
  - `app/src/utils/scheduleTimetableEngine.ts`, `app/src/utils/livingFleetEngine.ts`, `app/src/utils/airspaceCorridors.ts`
  - `app/src/components/FidsBoardModal.tsx`, `app/src/components/CompanyNetworkPanel.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`, `app/vite.config.ts`
- **校验与安全检查结果**：
  - `verify_p19_4.mjs` 5 项硬断言全部通过：短途区域机占比标准网 `97.7%/97.4%/98.2%`（140 个人航线网 `91.7%/92.5%/93.6%`，均远超 `>= 80%`）、洲际宽体 `100%`、8 机型全活、`MAINT = 12/182 (6.6%)`；24h 扫频 0 AI 机组空中分身；140 个人航线 2444 槽位冷算 `38.33ms`（`<100ms`）、热缓存 `0.031ms`（`<1ms`）；0 同日重号 / 0 `<6h` 孪生 / 0 黑名单 / 0 俄领空点；`dist/sw.js` 含 `v19.4`。
  - 全部 11 套既有回归（`verify_p19_3_1.mjs` 至 `verify_p16.mjs`）100% 通过（透明记录 3 处旧测试适配：① `verify_p19_3_1.mjs` 与 `verify_p19_3.mjs` 的 `dist/sw.js` 版本戳断言改为向前兼容 `/v19\.\d+/`；② `verify_p16.mjs` 的 1 机全忙接管测试改为挑选在单机隔离排班下真实处于 `AI_IN_FLIGHT/AI_TURNAROUND` 的机号，因 P19.4 调整三波次后原 `aiAirborneList[0]` 在单机子集时刻恰为空闲）。
  - `npm --prefix app run build` 零报错通过（1.41s）；`git grep --cached` 零凭据泄露，未修改 `git config`。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长刷新确认 `v19.4 · <sha>` 后即可在 FIDS 大屏核验实时 Sim/LT 时钟、无分身 AI 机组、中文城市简称及高密度合理配机效果。

---

## [P19.3.1 全外站同运营日同航班号严格唯一、单一公式就地取整与自定义时刻默认折叠热修 (`v19.3.1`)] 2026-12-27 23:44 (+08:00)
- **操作者**：执行者（Antigravity）
- **根因诊断与完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P19_3_1_dedupe_return_schedule_and_single_daily_fix.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-022`。
  2. **彻底定位并根治 `HECA`（及全外站）两类重复班次根因（`scheduleTimetableEngine.ts`）**：
     - **根因 A（`26 DEC 14:30Z` 幽灵班）**：`buildAirlineTimetable` 为释放的外站尾号（如 `B-LXS`）自动生成的调机回收腿（`recoveryLegsByReg`）复用了商业航班号 `CX758` 并直接注入商业 `timetable.slots`，导致 `getUpcomingReturnFlightOptions` 将调机回收腿当作当日第二班 `CX758` 呈现。**修复**：为回收腿新增 `isRecoveryFerry: true`，仅写入 `slotsByReg` 与 `recoveryLegsByReg` 维护单机连续性（绝不瞬移），彻底隔离出商业 `timetable.slots`、`resolveOvernightReturnAlignment` 与 `getUpcomingReturnFlightOptions`。
     - **根因 B（`27 DEC 06:45Z` vs `07:00Z` 15 分钟双胞胎）**：主时刻表此前使用 `tpl.eteMinutes` + `Math.max(..., outEtaMs + 60m)` 计算回程 ETD，而 `getUpcomingReturnFlightOptions` Step 3 使用含风偏的 `estimateFlightMinutes` 推演回程 ETD，两者差 15–45 分钟跨过 30 分钟去重桶边界，致使每日 1 班航线同时输出 `live=true` 与 `live=false` 两个孪生班次。**修复**：抽离单一共享公式 `computePublishedReturnEtdMs(outEtdMs, tpl, outTurnMin)` 供 `buildAirlineTimetable` 与 `getUpcomingReturnFlightOptions` 统一调用，实现严格的**就地 15 分钟对齐**与 **100% 稳定 `slotId`**；并在主时刻表与 `getUpcomingReturnFlightOptions` 均强制执行两条硬不变量：① `(originIcao, destIcao, operatingDayKey, flightNumber)` 严格唯一（最多 1 班）；② 同一航班号两班最小间隔 `>= 6h`。
  3. **核验 `自定义时刻` 默认折叠态与升级 `v19.3.1`**：
     - 确认 `DispatchView.tsx` 中 `showCustomTurnaround` 初始为 `false`（默认收起），并补充 `task.id` 切换时自动收起；确认 `+15m / +30m` 仅就地微调当前返程任务 ETD，绝不向 7 天班期列表新增卡片。
     - `vite.config.ts`、`App.tsx` 与 `AirlineHubModal.tsx` 升级至 **`v19.3.1`**。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：`HECA` 过站卡严格呈现每日 1 班（共 8 张统一 `07:45Z` 班期卡），无重复双胞胎占位，切换锁定后 `slotId` 100% 稳定。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：`自定义时刻` 默认折叠不占 390px 视口；多班干线（`YSSY`/`EGLL`/`RJTT`/`RCTP`）保持前 4 胶囊 + 折叠展开完整 7 天。
  - ✅ #8–#16 Sim Clock 一致、无断词单语、SSOT、24h、零冲突航班号与专业微文案：2,329 个商业槽位 + 217 个外站 0 同日重号、0 `<6h` 孪生、0 改动用户 `routes`、0 可见 `AIRAC`、0 `<select>` 压图。
- **新增/修改文件列表**：
  - `docs/prompts/P19_3_1_dedupe_return_schedule_and_single_daily_fix.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/scheduleTimetableEngine.ts`, `app/src/components/DispatchView.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/App.tsx`, `app/vite.config.ts`
- **校验与安全检查结果**：
  - `verify_p19_3_1.mjs` 3 项硬断言全部通过：`HECA` 实机场景严格返回 **8 张卡（每日 1 班统一 `07:45Z`）**，0 幽灵 `14:30Z`、0 孪生、锁定后 `slotId` 100% 稳定；全量扫描 **2,329 个主时刻表商业槽位 + 217 个外站**（核心 + 客/货背景 + 140 条个人航线）实现 **0 同日重号、0 `<6h` 孪生**，且多班干线完好保留（`YSSY=22/3号`、`EGLL=29/4号`、`RJTT=29/4号`、`RCTP=36/5号`）；`showCustomTurnaround` 默认折叠且 `dist/sw.js` 含 `v19.3.1`。
  - 全部 10 套既有回归（`verify_p19_3` 至 `verify_p16`）100% 通过（`verify_p19_3` 中 `HECA` 自动收敛为 `8` 班）；`npm --prefix app run build` 零报错通过（1.36s）；`git grep --cached` 零凭据泄露，未修改 `git config`。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长刷新确认 `v19.3.1 · <sha>` 后即可在 `HECA` 过站页看到干净的每日 1 班 7 天返程班期卡。

---

## [P19.3 过站未来 7 天返程班期选择器、官方时刻取整与风偏实飞校准、个人航线全量并网 AI 托管与三项历史缺陷清零 (`v19.3`)] 2026-12-27 23:32 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P19_3_return_schedule_picker_time_rounding_and_full_route_hosting.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-021`。
  2. **过站页改版：「未来 7 天返程班期选择器 + 一键 PIC/DEADHEAD」（`scheduleTimetableEngine.ts`、`DispatchView.tsx`、`App.tsx`）**：
     - 移除 `TURNAROUND` 面板突兀的 `90m / 2.5h / 3h / 16h` 自由过站按钮与常显 `1620 min` 手填框，仅在右下角保留默认折叠的极简 `自定义时刻` 应急入口（含 `UtcDatetimePicker` 与 `+15m / +30m` 刻度微调）。
     - 新增轻量按需查询 `getUpcomingReturnFlightOptions`（7 天滚动推演，不拖慢 182 机主滚动缓存）：支持每日 1 班（如 `HECA → VHHH`）与每日多班（如 `YSSY`/`EGLL`/`RJTT`/`RCTP`），390px 手机端呈现前 4 张紧凑班期卡 + `展开完整 7 天班期` 切换；紧邻提供 `PIC 主驾` / `DEADHEAD` 一键切换，选到长途未满休早班时温和提示 `未满休 · 推荐 DH`。
     - 新增 `App.tsx` `handleSelectReturnFlight` 原子切换：释放原 `scheduledInboundSlotId` 回归 AI、锁定新选班次 `scheduledInboundSlotId`，并同步更新 `inbound.flightNo`、`inbound.aircraftReg/Type`（隔夜/跨日自动配接力新尾号，当日 `2.5–4h` 快返保留同机）、`turnaroundMinutes`、`建议登机 (ETD-45m)`、`预计返抵` 及 `SimBrief 配载` 日期时刻。
  3. **官方整数时刻取整 + 中东/北非绕飞走廊 + 东西向盛行风与去程实飞校准（`scheduleTimetableEngine.ts`、`airspaceCorridors.ts`、`occScheduler.ts`）**：
     - 新增共享 `roundUpToScheduleStep(utcMs, stepMin = 15)`，全量对齐 `scheduleTimetableEngine` 固定发车与 `resolveOvernightReturnAlignment` / 过站回退计算（实测 `02:24Z + 27h → 05:30Z`、登机 `04:45Z`，全网 0 个 `:24Z` / `:39Z` 零碎班次），并同步 `DispatchView` `TURNAROUND` 的 `ATD (UTC)` 默认值至官方 `ETD`。
     - 在 `airspaceCorridors.ts` 补齐 `SOUTH_ASIA_MENA_CORRIDOR`（`西亚南缘走廊`，`VHHH ↔ HECA` 绕飞系数 `1.078x`）；在 `scheduleTimetableEngine.ts` 新增 `computeDirectionalWindBiasMinutes` 与 `estimateFlightMinutes`（纯离线中纬度东西向盛行风修正，西行 `VHHH→HECA 670m` vs 东行 `HECA→VHHH 622m`）；接入近期实飞 `Logbook` / 去程 `flightMinutes` 校准（如 `CX757` 实飞 `11h 44m (704m)` 后，次日同向 AI 校准至 `719m` 落在 `±30m` 带内，返程同步按反向风差校正并在卡片柔和标注 `参考去程 11h 44m`）。
  4. **个人手动收录航线 + 公司航网统一 AI 全方位托管（`scheduleTimetableEngine.ts`、`CompanyNetworkPanel.tsx`、`RoutesView.tsx`）**：
     - `CAREER` 模式下合并用户 **全部 `routes`**（含 `SEED / USER / EXPLORE / OCC`、`VHHH` 出发与非基地出发航线，**严禁删除/修改/污染用户 `routes` 或云端**）与公司背景航网，按无序起降对 + 客货属性去重且 **个人航线锁定航班号优先**；建立 4 级排班优先级（Core 36 → 12 联程 → 全部个人航线 → 背景客/货高频波次），对长尾个人航线分配均衡周频次（2–4 班/周），实测 140 条个人航线 **140/140 实现 7 天 100% 确定性 AI 覆盖**、8 机型全部活跃、`MAINT = 12/182 (6.6%)`、冷算 **38.2ms**（`< 80ms`）、缓存 **0.036ms**。
     - `buildCompanyNetworkDirectory` 新增 `'PERSONAL'`（`个人收录`）来源徽标；`RoutesView` 个人航线簿卡片增加克制的 `AI 托管` 微标。
  5. **三项历史缺陷清零 & `v19.3` 双语同步**：
     - **幽灵滞留警报清零（`occScheduler.ts`）**：`livingFleetEnabled` 开启、机长位于外站、或换机后已有更新航班执飞时，彻底抑制 `B-LRC@NZAA` 等误报滞留横幅。
     - **已归档 `CX809` 续飞按钮修复（`occScheduler.ts` & `DispatchView.tsx`）**：抽离 `shouldShowScheduleReturnLeg` 严格校验 `Logbook`/活跃任务无后续同外站离港且机长 SSOT 位置仍在该外站，已返港的 `CX809` 自动隐藏按钮、独立未返港外站单程仍正常显示。
     - **全仓 `AIRAC` 清除（`occScheduler.ts` & `flightOpsUtils.ts` & `DispatchView.tsx` & `LogbookView.tsx`）**：清除 `occScheduler.ts` 备注模板与 CSV 表头残留的 `AIRAC`，新增 `sanitizeLegacyAiracText` 清洗旧快照历史备注；`vite.config.ts`、`App.tsx`、`AirlineHubModal.tsx` 升级 **`v19.3`** 并同步 `zh-CN.ts` / `en.ts`。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：过站展开首屏零滚动直达「未来 7 天返程班期 + PIC/DEADHEAD 切换」，点击班期即时同步 Hero 脉冲、地图、SimBrief 配载 URL 与 Supabase 防抖云同步。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：390px 过站区采用 2×2 紧凑班期卡（首屏 4 班 + 折叠展开完整 7 天），应急 `自定义时刻` 默认收起，零冗余手填框。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：7 天返程推演、官方 15 分钟刻度与已归档续飞按钮守卫全部读取全局 `Sim Clock`，所有日期/时刻/徽章均加 `whitespace-nowrap` 且严格中英分离。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：140 条模拟个人航线合并托管 0 修改 `routes`、0 写入 `Logbook`、0 跨站黑名单冲突、0 奇偶违例、0 俄领空点入界。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`verify_p16_1.mjs` 复测全站 19 组件 0 `<select>` 压图、48 文件 0 旧冗余文案、`UTC+0` 严控；`verify_p19_3.mjs` 全仓扫描 `app/src` 0 处可见 `AIRAC` 字符串残留。
- **新增/修改文件列表**：
  - `docs/prompts/P19_3_return_schedule_picker_time_rounding_and_full_route_hosting.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/airspaceCorridors.ts`, `app/src/utils/flightOpsUtils.ts`, `app/src/utils/scheduleTimetableEngine.ts`, `app/src/utils/occScheduler.ts`, `app/src/services/simbriefService.ts`
  - `app/src/components/DispatchView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/CompanyNetworkPanel.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`, `app/vite.config.ts`
- **校验与安全检查结果**：
  - `verify_p19_3.mjs` 6 项铁证全部通过（HECA=11 / YSSY=25 15 分钟刻度班期与原子槽位锁切换+DH；`02:24Z+27h→05:30Z` 登机 `04:45Z`、0 零碎分钟槽位、MENA 绕飞 `1.078x`、东西风偏与 `CX757` 实飞 `704m→719m` 校准；140 条个人航线 0 修改且 140/140 获 7 天 100% 覆盖、ZSPD 个人号优先去重、8 机型全活、`MAINT=12/182`、冷算 `38.2ms` / 缓存 `0.036ms`；幽灵 `B-LRC@NZAA` 滞留清零；已归档 `CX809` 续飞按钮精确守卫；全仓 0 可见 `AIRAC` + 旧备注清洗 + `dist/sw.js` `v19.3`）。
  - 全部 9 套既有回归（`verify_p19_2` 至 `verify_p16`）100% 通过（仅将 `verify_p19_2.mjs` 对 `dist/sw.js` 的硬编码 `v19.2` 断言改为向前兼容的 `/v19\.\d+/`）；`npm --prefix app run build` 零报错通过（1.48s）；`git grep --cached` 零凭据泄露，未修改 `git config`。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长刷新确认 `v19.3 · <sha>` 后即可在 `HECA` 过站卡实机验收未来 7 天返程班期选择器、官方 15 分钟刻度时刻、个人航线全量 AI 托管及无幽灵滞留/无残留 AIRAC 的清爽体验。

---

## [P19.2 只读「公司航网」目录切页、`VGHS` 坐标补齐、长途默认 22h+ 过夜休整与全网总表审计完成 (`v19.2`)] 2026-12-25 16:12 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策 + `VGHS` 坐标补齐与全量航网审计**：
     - 归档本轮任务指令至 `docs/prompts/P19_2_company_network_directory_and_audit.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-020`。
     - 审计全网 112 座唯一机场，在 `app/src/data/globalAirports.json`（总计升至 **5,204** 座商业机场）与 `app/scripts/buildAirports.mjs` 补齐缺失的达卡 `VGHS`（`DAC`，`23.8433, 90.3978`，`Asia/Dhaka`）并补全 `OTHH.country = 'Qatar'`；将 `VGHS` 纳入 `scheduleTimetableEngine.ts` 背景托管池（滚动窗口 10 个班次全量通过核验），并在 `docs/01_data_catalog.md` 输出完整《香港（VHHH）全规模背景托管航网总表》（36 组核心正班 + 12 条第五航权/经停联程 + 65 组客运背景扩展含 `VGHS` + 25 组全货机骨干网络）。
  2. **只读「公司航网」目录接口与切页（`scheduleTimetableEngine.ts` & 新建 `CompanyNetworkPanel.tsx` & `RoutesView.tsx` & `FidsBoardModal.tsx` & `App.tsx`）**：
     - 导出纯只读函数 `buildCompanyNetworkDirectory`（实时派生自 `buildTimetableRoutePool` + `MULTI_LEG_CORRIDOR_DEFS`，绝不修改用户 `routes` 或膨胀 Supabase 快照），准确汇总 **101 客运航点 · 25 货运航点 · 12 条联程 · 日均约 520 班（计划网络）**。
     - 将 `RoutesView.tsx` 顶部切换条升级为 390px 单行适配的 3 分段（`我的航线簿 | 公司航网 | 探索航网`，窄屏隐藏冗长计数括号防挤字；在 `CAREER` 或 `livingFleetEnabled` 开启时展示）；新建 `CompanyNetworkPanel.tsx` 支持 `全部/客运/货运/联程`、大区、机型（无图标压字 `<select>`）与关键词筛选 + 30 条分页，卡片呈现距离/航时/走廊微标/每日频次/主力机型/来源微标，提供 **`详情`**（复用 `RouteDetailModal` 局部 2D 地图）、**`★ 收录`**（手动收入个人航线簿并收藏）与 **`去接班`**（客/货直达预筛目的地的 24h `FidsBoardModal`，联程直达预筛该链的 `OCC 班表接班`）。
  3. **高频长途线用户默认 `>= 22h` 满休过夜 + 展开态手动可选 `>= 14h` 较早班次（`scheduleTimetableEngine.ts` & `occScheduler.ts` & `OccDispatchModal.tsx`）**：
     - 升级 `resolveOvernightReturnAlignment`：对单程 `> 6h`（`> 360m`）的用户长途往返，即使该航线每日 2–4 班（如 `EGLL`/`YSSY`/`YMML`/`KJFK`），优先默认匹配 `>= 22h`（优选 `22h–28.5h`，回退 `27h`）的充分休整固定回程班次与换机尾号，同时在 `alternativeReturns` 中返回全部 `>= 14h` 的固定班次选项；在 `OccDispatchModal.tsx` 展开态提供一键切换胶囊（标注 `较早` / `满休`），选择后完整贯通至 `buildDispatchFromOccProposal` 生成的任务，且不影响 AI 托管机队的高利用率轮转。
  4. **版本号升级与双语同步**：
     - `vite.config.ts`、`App.tsx` 与 `AirlineHubModal.tsx` 升级至 **`v19.2`**，完整同步 `zh-CN.ts` 与 `en.ts` 双语键。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：OCC 方案卡维持默认折叠紧凑形态，回程班次切换胶囊仅置于展开详情区内；`公司航网` 卡片操作直达 2D 详情、收录与 FIDS/OCC 接班。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：390px 顶部三段切页（`我的航线簿 | 公司航网 | 探索航网`）隐藏宽体计数括号，单行从容排版；30 条/批分页防长列表卡顿。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：FIDS 与 OCC 接班严格锚定全局 `Sim Clock`，所有徽章与走廊标签均加 `whitespace-nowrap` 且严格中英分离。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：138 条公司航网完全只读，0 写入用户 `routes` 与 `Logbook`；全网 2,218 班 + 3,449 条 AI 航段 0 黑名单冲突、0 同日重号、0 奇偶违例、0 点入俄。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`verify_p16_1.mjs` 复测全站 19 个组件 0 `<select>` 压图、48 个源码文件 0 旧冗余文案、`UTC+0` 严控；`verify_p18_3.mjs` 与 `verify_p19_2.mjs` 复测全站 0 处可见 `AIRAC` UI。
- **新增/修改文件列表**：
  - `docs/prompts/P19_2_company_network_directory_and_audit.md`, `docs/04_review_and_decisions.md`, `docs/01_data_catalog.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/data/globalAirports.json`, `app/scripts/buildAirports.mjs`
  - `app/src/utils/scheduleTimetableEngine.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/components/CompanyNetworkPanel.tsx`（新增）, `app/src/components/RoutesView.tsx`, `app/src/components/OccDispatchModal.tsx`, `app/src/components/FidsBoardModal.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`, `app/vite.config.ts`
- **校验与安全检查结果**：
  - `verify_p19_2.mjs` 4 项核心证明全部通过：`VGHS` 坐标/时区有效且已排入 10 个滚动班次，138 条航网机场 100% 审计通过；只读公司航网统计准确（`PAX=101, Cargo=25, MultiLeg=12, ~520 flts/day`）且 0 污染 `routes`；高频长途干线（`EGLL`/`YSSY`/`YMML`/`KJFK`）全部默认 `27.0h >= 22h` 满休过夜并暴露 `>= 14h`（如 `YSSY 17.0h`、`YMML 18.0h`）可选早班且手动切换贯通签派；390px 顶部三切页、零 AIRAC、零 `<select>` 压图与 `dist/sw.js` `v19.2` 全部通过。
  - 全部 8 套既有回归（`verify_p19_1` / `verify_p19` / `verify_p18_3` / `verify_p18_2` / `verify_p18_1` / `verify_p17` / `verify_p16_1` / `verify_p16`）100% 通过（P19.1 含 `VGHS` 后三时刻活跃率 **67.6% / 64.3% / 70.3%**，冷算 `29.81ms` / 缓存 `0.027ms`）；`npm --prefix app run build` 零报错通过；`git grep --cached` 零凭据泄露，未修改 `git config`。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长刷新确认 `v19.2 · <sha>` 后即可在界面 2「公司航网」切页总览香港全规模托管网络，并在 OCC 长途卡片展开态体验 `>= 22h` 默认满休与 `>= 14h` 可选早班切换。

---

## [P19.1 全主线高频背景托管班表、跨机型负载均衡尾号指派、单腿唯一活跃锁与机队动态状态/前序站点校验完成 (`v19.1`)] 2026-12-25 15:46 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P19_1_high_utilization_timetable_and_active_tail_fix.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-019`；核验 106/107 座新增背景机场均在 `globalAirports.json` 具备精确经纬度与 IANA 时区（跳过缺失的 `VGHS` 确保 0 缺坐标）。
  2. **全主线高频背景托管网络 + 3 级排班优先级 + 跨机型负载均衡尾号指派（`scheduleTimetableEngine.ts`）**：
     - 保留 36 组核心客运航线（原号不动）与 12 条多航段第五航权/技术经停链，在 `CAREER` 背景托管池扩编台湾/内地、日韩/东南亚、澳新/南亚/中东/非洲/欧美与全货机多波次高频航网（含 24h 香港枢纽早班与红眼返港波次；仅用于 AI 托管与 `班表接班`，绝不污染用户 `Route Book` 与云端），VHHH 24h FIDS 达到 **DEP=212 / ARR=224（436 架次/日）**，全量经 `flightNumberGuard` 分配零冲突四级号段并严格走 P19 避俄走廊，`MAINT` 保持 **12/182（6.6%）**。
     - 建立 **3 级排班优先级**（① 36 组核心线 → ② 12 条多航段链 → ③ 高频背景客/货加密波次）与 **跨机型负载均衡 + 最久空闲优先** 指派算法（按兼容机型当前派工占比最低者优先、单机累计分钟最少/最早空闲者优先），根治 `A333 (0/41)` 与 `B77W (3/36)` 趴窝问题，并增加 `ROUTE_POOL_CACHE` 将 2,206 班滚动窗口冷算控在 **29.01ms（<60ms）**、缓存命中 **0.021ms**。
  3. **单腿唯一活跃锁（`getOccupiedAircraftRegForTask`，`scheduleTimetableEngine.ts` & `livingFleetEngine.ts` & `App.tsx`）**：
     - 统一抽离 `getOccupiedAircraftRegForTask(task, simNowMs)` 供时刻表引擎、Living Fleet 与 `AircraftDetailModal` 共用：`OUTBOUND` 仅占去程注册号、`INBOUND` 仅占返程注册号、`TURNAROUND` 隔夜换机立即释放已归档去程尾号回 AI 托管池、`MULTI_LEG` 仅占当前段注册号、远期 `SCHEDULED`（`>2h`）仅锁班次不霸占机号；严格保证 1 个活跃任务最多 1 架 `USER_ACTIVE`（复现 `B-LRC` 完成 `CX185` + `B-LQA` 执飞 `INBOUND CX186` 场景：`USER_ACTIVE === 1`，`B-LRC` 自动释放回归 AI）。
  4. **机队动态「当前状态」与前序站点强校验（`FleetView.tsx` & `livingFleetEngine.ts` & `GlobalRouteMap.tsx`）**：
     - `livingFleetEngine.ts` 为 `USER_ACTIVE` 补充实时航段遥测（`activeUserIsAirborne`、`activeUserProgress`、`activeUserEtdUtc`、`activeUserEtaUtc`、`activeUserCrewRole`）并强制校验 `lastCompletedHandover.destIcao === expectedHandoverStation`，彻底根治外站幽灵前序（如 `B-LQA @ NZAA` 不再错误显示 `EFHK→VHHH`）。
     - `FleetView.tsx` 将硬编码 `当前停场` 升级为动态 **`当前状态` / `Status`**：`USER_ACTIVE` 空中执飞中显示翡翠/天青进度条 + `%` + `ETA`；地面区分 `停场于 <ICAO>` / `过站于 <ICAO>`，无匹配落地前序的外站接力机清晰标注 **`外站接力交机 · @<ICAO>`**。
     - `GlobalRouteMap.tsx` 针对 ~95–107 架高密度 AI 在飞优化未选中雷达光点缩放与透明度（`scale 0.42`、`opacity 0.48`）；确认 `FidsBoardModal.tsx` 默认窗口为 `6h`；`vite.config.ts` 升级 `__APP_VERSION__ = 'v19.1'` 并同步双语词典 `zh-CN.ts` / `en.ts`。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：机队卡中 `USER_ACTIVE` 空中态即时呈现与首页 Hero 一致的进度条和 `ETA`，不再误报停场。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：机队中心沿用 30 架分页 + 紧凑单行进度条，390px 下卡片高度匀称无折行挤压；高密度公司雷达光点收小降透明，绝不遮挡用户航线与点击热区。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：`USER_ACTIVE` 进度条、`ETA` 与 2,206 班托管时刻表严格统一读取 `Sim Clock`，所有新状态文案均 `whitespace-nowrap` 且严格双语一致。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：新增 64 座背景主干网点仅存在于内存托管池，0 写入用户 `Route Book` 与 `Logbook`；全网 2,206 班 + 3,441 条 AI 航段 0 黑名单冲突、0 同日重号、0 奇偶违例、0 `B773` 超程、100% 货机 `TIER4_CARGO`。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`verify_p16_1.mjs` 复测全站 18 个组件 0 `<select>` 叠图、47 个源码文件 0 旧冗余文案、`UTC+0` 严控；`verify_p18_3.mjs` 复测全站 0 处可见 `AIRAC` UI。
- **新增/修改文件列表**：
  - `docs/prompts/P19_1_high_utilization_timetable_and_active_tail_fix.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/scheduleTimetableEngine.ts`, `app/src/utils/livingFleetEngine.ts`
  - `app/src/components/FleetView.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`, `app/vite.config.ts`
- **校验与安全检查结果**：
  - `verify_p19_1.mjs` 4 项核心证明全部通过：`07:48Z` 活跃 **67.0%**（95 在飞 + 27 过站）、`14:00Z` 活跃 **63.2%**（103 在飞 + 12 过站）、`22:00Z` 活跃 **69.2%**（107 在飞 + 19 过站），8 大机型全部充分活跃（`A333: 18–28`, `B77W: 21–24`, `A359: 22–25`, `A35K: 13–16`, `B773: 10–11`, `A21N: 10–11`, `B748F: 9–11`, `B744F: 4–6`），`MAINT = 12/182 (6.6%)`；2,206 班 0 黑名单/重号/奇偶/入俄违例；单腿唯一活跃锁精确验证 `USER_ACTIVE === 1`（仅 `B-LQA`）且 0 幽灵前序；冷算 `29.01ms` / 缓存 `0.021ms`。
  - 全部 7 套既有回归（`verify_p19` / `verify_p18_3` / `verify_p18_2` / `verify_p18_1` / `verify_p17` / `verify_p16_1` / `verify_p16`）100% 通过（注：更新了 `verify_p18_3.mjs` 两处旧测试假设以适配 P19.1 单腿释放与多班次 14h+ 隔夜衔接）；`npm --prefix app run build` 零报错通过且 `dist/sw.js` 注入 `v19.1`；`git grep --cached` 零凭据泄露，未修改 `git config`。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长刷新确认 `v19.1 · <sha>` 后即可在机队页与公司雷达验收全机型均衡高活跃态与单腿活跃锁修复。

---

## [P19 避开俄罗斯领空真实走廊引擎、12 条多航段第五航权/技术经停任务链与 v19.0 升级完成] 2026-12-25 15:08 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P19_airspace_corridors_and_multileg_fifth_freedom.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-018`；核验全部 15 座多航段关键机场（`VHHH/NZAA/YSSY/SCEL/KLAX/KJFK/SBGR/SAEZ/LEMD/LFPG/ZBAA/ZSPD/ZYHB/MMMX/KMIA`）坐标与 IANA 时区 100% 完备。
  2. **离线真实航路走廊引擎（新建 `app/src/utils/airspaceCorridors.ts`）**：
     - 在 `PilotProfile` 新增纯可选字段 `avoidRussianAirspace?: boolean`（默认 `true`，老快照迁移自动设为 `true`），并在 `AirlineHubModal` 提供简洁开关 **`避开俄罗斯领空`** / **`Avoid Russian Airspace`**。
     - 导出带 LRU 缓存的 `buildFlightCorridorPolyline`、`buildCorridorFromCoords` 与 `samplePolylinePosition`，实现双向对称且跨 `±180°` 无割裂的两大绕飞走廊：① 东亚/东南亚 ↔ 欧洲走 **「中亚绕飞走廊」**（中国西部→中亚南缘→里海/巴库→土耳其北岸→欧洲，北欧航点经波罗的海南侧绕开加里宁格勒与白俄）；② 东亚 ↔ 北美走 **「北太平洋绕飞走廊」**（东北枢纽经朝鲜半岛南绕避开海参崴→日本以东→北太平洋/阿留申南侧→阿拉斯加/加拿大）；关闭开关时自动退回标准球面大圆。
     - **全链路统一消费**：`scheduleTimetableEngine.ts`、`livingFleetEngine.ts`、`GlobalRouteMap.tsx`（绝不篡改用户已导入的真实 SimBrief `trackPoints`）、`localMapProjection.ts`、`RouteDetailModal.tsx` 与 `AircraftDetailModal.tsx` 均已贯通走廊推进与走廊徽标展示。
  3. **多航段第五航权 / 技术经停任务链数据模型与状态机（`efb.ts` & 新建 `app/src/utils/multiLegOps.ts`）**：
     - `DispatchTask` 追加纯可选 `missionPattern?: 'ROUND_TRIP' | 'ONE_WAY' | 'MULTI_LEG'`、`legs?: TaskLeg[]`、`currentLegIndex?: number`、`chainId?: string`；`FlightLogEntry` 追加纯可选 `chainMissionId?`、`legSequenceLabel?`、`isFifthFreedom?`（**零 Supabase 表结构变动，每段落地独立归档 1 条扁平日志，SSOT 工时绝不重复计入**）。
     - `multiLegOps.ts` 封装纯函数 `departMultiLegTask`、`updateMultiLegTaskField`、`landMultiLegTask` 与 `undoMultiLegStep`，保证每段起飞/ETA微调/落地归档/自动推进经停站/回退上一步全链路一致。
  4. **12 条内置多航段走廊编入固定时刻表与全链运营日排他锁（`scheduleTimetableEngine.ts` & `occScheduler.ts`）**：
     - 完整覆盖 4 大类共 12 条联程：① 大洋洲↔南美（`NZAA/YSSY → SCEL`）；② 北美↔南美（`KLAX → SBGR`、`KJFK → SAEZ`）；③ 欧洲中亚绕飞↔南美（`LEMD → SBGR`、`LFPG → SAEZ`）；④ 内地经停↔墨西哥城/迈阿密（`ZBAA/ZSPD/ZYHB × MMMX/KMIA` 客货兼顾，`B748F` 与远程宽体严格过最大航程校验与四级号段零冲突）。
     - 按周频次 2–3 班纳入固定波次与 AI 托管；中间站默认 `150–180m` 同机快停，远端终点默认对齐次日班期隔夜休整并自动推荐兼容新尾号；认领后全链所有航段航班号按各自运营日加入全局排他锁，取消预约原子释放全部 `scheduledSlotId`；未飞联程绝不塞入用户个人 `Route Book`。
  5. **多航段全端 UI 贯通 & `v19.0` 升级**：
     - `OccDispatchModal.tsx`：`班表接班` 新增 **`联程 / 第五航权`** 筛选胶囊，折叠态呈现单链摘要 + 走廊微标，展开态支持选 `全程 4 段` / `去程 2 段`、逐段时刻/快停与换机标注、逐段 `PIC/DH` 切换及首段 `SimBrief 配载`。
     - `DispatchView.tsx` & `App.tsx`：顶部新增横向可滑 **航段步进条**（`#1 VHHH→LEMD ✓` · `#2 LEMD→SBGR 执飞`…），每段独立支持 `SimBrief 配载`（精确该段日期+载荷+子/父 Airframe）、OFP 拉取、`.fpl/.pln` 导入、实时 ETA/ATD 调整、落地自动推进与回退。
     - `GlobalRouteMap.tsx`（多航段已飞实线/当前分段/待飞虚线均走真实走廊）、`FidsBoardModal.tsx`（`经 LEMD`/`经 ZYHB` 与 `联程` 微标）、`LogbookView.tsx`（`联程 X/Y` 与 `第五航权` 徽章）；`vite.config.ts` 升级 `__APP_VERSION__ = 'v19.0'`，同步双语词典 `zh-CN.ts` / `en.ts`。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：多航段任务通过镜像当前活跃航段复用既有 Hero 与双区块面板，步进条紧凑置顶且每段参数实时同步地图与云端。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：OCC 联程卡默认折叠、展开后以点击胶囊切换 `PIC/DH`（零 `<select>` 压图），多航段步进条横向流畅滑动不折行撑屏。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：全部走廊/多航段时刻均基于全局 `Sim Clock`，所有新徽章与步进胶囊均加 `whitespace-nowrap` 且严格中英分离。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：4 段全程落地归档恰好 4 条扁平日志且 SSOT 工时精准无重复；228 条联程时刻表航段 100% 奇偶/货机/航程合规、0 黑名单冲突。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`verify_p16_1.mjs` 复测全站 18 个组件 0 `<select>` 叠图、47 个源码文件 0 旧冗余文案、`UTC+0` 严控；`verify_p18_3.mjs` 复测全站 0 处可见 `AIRAC` UI。
- **新增/修改文件列表**：
  - `docs/prompts/P19_airspace_corridors_and_multileg_fifth_freedom.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/airspaceCorridors.ts`, `app/src/utils/multiLegOps.ts`
  - `app/src/types/efb.ts`, `app/src/data/airlinePresets.ts`, `app/src/services/storageService.ts`, `app/src/utils/localMapProjection.ts`, `app/src/utils/scheduleTimetableEngine.ts`, `app/src/utils/livingFleetEngine.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/components/AirlineHubModal.tsx`, `app/src/components/OccDispatchModal.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/components/RouteDetailModal.tsx`, `app/src/components/AircraftDetailModal.tsx`, `app/src/components/FidsBoardModal.tsx`, `app/src/components/LogbookView.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`, `app/vite.config.ts`
- **校验与安全检查结果**：
  - `verify_p19.mjs` 全部核心证明通过（11 条欧线 + 8 条美线双向 + 6 条内地-美洲线 + 130 个 AI 实时在飞采样点 0 点入俄；12/12 联程 228 班 0 黑名单冲突 100% 合规；`VHHH→LEMD→SBGR→LEMD→VHHH` 4 段全生命周期快停 165m + 终点换机 `B-LQC→B-LQD` + 4 个 SimBrief 日期 URL + 0 AI 撞号 + 4 条扁平日志精确 SSOT 2840m；并发预约与取消原子释放锁；9 条跨日界线/高纬走廊与 2D 投影 0 `NaN`）。
  - 全部 6 套既有回归（`verify_p18_3` / `verify_p18_2` / `verify_p18_1` / `verify_p17` / `verify_p16_1` / `verify_p16`）100% 通过；`npm --prefix app run build`（`tsc -b && vite build`）零报错通过；`git grep --cached` 确认零凭据泄露，且未触碰本仓库 `git config` 署名与根目录未跟踪文件。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长刷新后确认版本角标为 `v19.0 · <sha>`，可直接实机验收避俄走廊航迹与 OCC `联程 / 第五航权` 4 段任务链。

---

## [P18.3 部署缓存根治、可见 AIRAC UI 移除、全局运营日排他锁、固定时刻表、隔夜换机与子层 Airframe / SimBrief 日期 / Sim Time 回调保护完成] 2026-12-25 14:12 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **任务 0 — 线上版本停滞 81 机根因排查、SW 自动热激活、`B-LQG` 补录与构建版本角标**：
     - **真实核查结果**：`git log` 与 `git branch -vv` 确认 `HEAD` 与 `origin/main` 已包含 `b4ac9f6`（P18.1）与 `2c47e5f`（P18.2）；线上浏览器滞留 81 机 / P17 的真实根因在于旧版 `app/public/sw.js` 未在 `install` 阶段调用 `self.skipWaiting()` 且未对 `navigate` 绕过 HTTP 缓存（`cache: 'no-cache'`），同时 `main.tsx` 注册 SW 时未设置 `updateViaCache: 'none'`，导致浏览器/PWA 被锁在旧 SW 缓存壳中。
     - **修复与增强**：升级 `app/public/sw.js`（`install` 立即 `self.skipWaiting()`、`activate` 立即 `self.clients.claim()` 并清理旧缓存、`/sw.js` 永不缓存、`navigate` 强制 `cache: 'no-cache'`）与 `app/src/main.tsx`（`updateViaCache: 'none'` + 启动即触发 `registration.update()`）；在 `app/vite.config.ts` 通过 `define` 注入构建版本与短 SHA（`__APP_VERSION__ = 'v18.3'`、`__GIT_SHA__`）并自动写入 `dist/sw.js` 版本戳；在 `AirlineHubModal` 底部及桌面/移动端不碍眼角标展示 `MyEFB v18.3 · <sha>`。
     - **补录 `B-LQG`**：核验 `B-LQG` 为国泰真实在役 A350-941（280 座），纳入 `app/src/data/seedData.ts`（国泰总计 **182 架**：162 客 + 20 货，`A359` 共 31 架），升级 `SEED_CATALOG_VERSION = 7`，确认 `v5/v6 → v7` 幂等无损迁移并在拉取旧云端快照时自动回写 Supabase；同步更新 `docs/01_data_catalog.md`、`AGENT.md` 与 `docs/04_review_and_decisions.md`（追加 `DEC-017`）。
  2. **任务 1 — 全面移除可见 `AIRAC` UI 与文案**：
     - 清理 `DispatchView`、`LogbookView`、`RouteDetailModal`、`FlightPlanDropzone`、`DispatchModal`、`OccDispatchModal`、`App.tsx` 及 `zh-CN.ts` / `en.ts` 中的全部可见 `AIRAC` 徽章、输入框、列、过滤项与提示语；`efb.ts` 保留可选遗留字段 `airacCycle?: string` 以静默向下兼容旧快照与解析器，全组件扫描 0 处可见 `AIRAC` 残留。
  3. **任务 2 — 按「运营日」建立全局航班号排他锁（根治人机撞号）**：
     - 在 `scheduleTimetableEngine.ts` 新增 `getOperatingDayKey(utcMs, hubOffsetMs)` 与三层排他集合（`userLockedFlightDays` + `userLoggedFlightDays` + `aiOccupiedFlightDays`），并导出 `occupiedFlightDayKeys` 贯通至 `livingFleetEngine.ts` 备用/回退排班：用户在 `OUTBOUND` 或 `TURNAROUND` 执飞/等待 `CX185`/`CX186` 时，同运营日内 182 架 AI 绝不重复执行该航班号，且同运营日两架 AI 飞机绝不重飞同号。
  4. **任务 3 — 严格固定发车时刻表 + T-45m 截止交 AI + 动态定制独立加班号**：
     - `generateTimetableBiddingMissions` 强制采用 `earliestWindowMs = simNowMs + 45m`（窗口至 `+36h`），所有班表 ETD 严格锚定固定时刻表绝不随 `simNow + 2h` 漂移；一过 `ETD - 45m` 自动移交 AI 并从 OCC 可选单隐藏。
     - `generateOccMissions`（动态定制）在 `Living Fleet` 开启且命中既有主干目的地时，强制通过 `suggestSafeFlightPair(..., { tier: 'TIER2_EXTRA' })` 分配干净 `CX2xxx` 临时加班号，不再劫持正班号。
  5. **任务 4 & 5 — 结构化配载持久化、长途隔夜自动换机（~27h 次日班期）与回程 `SimBrief 配载` 按钮**：
     - 在 `DispatchTask` 新增纯可选 `outboundLoadsheet?: StoredLoadsheet` 与 `inboundLoadsheet?: StoredLoadsheet`（不改 Supabase 表结构）。
     - 在 `scheduleTimetableEngine.ts` 新增 `resolveOvernightReturnAlignment`，长途（`> 4.5h`）往返自动对齐次日固定回程班次（`~26.5–28h`，回退 `27h = 1620m`）并自动切换 `inbound.aircraftReg` 为另一架兼容新尾号（`buildDispatchFromScheduledSlot`、`buildDispatchFromOccProposal` 与 `App.tsx` `handleLandOutbound` 全链路覆盖）；短途（`<= 4.5h`）维持 `90–120m` 同机快返；过站快捷按钮升级为 `90m / 2.5h / 3h / 16h / 次日班期`。
     - 在 `DispatchView.tsx` 的 `TURNAROUND` / `SCHEDULED` 航前区新增紧凑 **`SimBrief 配载`** 按钮，直传回程航班号、起降场、所选新注册号与对应子/父层 Airframe ID、固定 `ETD` UTC 日期+时刻及结构化载荷。
  6. **任务 6 & 7 — 子层注册号 Airframe 直绑 + 批量粘贴导入 + 官方 SimBrief `date=DDMMMYY` URL**：
     - 重构 `AirlineHubModal.tsx` Airframe 抽屉为 **「1. 子层注册号直绑（含单条增删 + 折叠式批量粘贴导入 `parseBulkAirframeBindings`）」** + **「2. 父层机型默认（Fallback）」**；`App.tsx` 的 `onLearnedAirframe` 优先写入匹配注册号的子层 `aircraft.simbriefAirframeId`；`DispatchView` / `OccDispatchModal` 清晰提示命中层级（`子机模 <REG>` / `机型 <TYPE>` / `通用`）。
     - 核验 Navigraph/SimBrief 官方参数规范，在 `simbriefService.ts` 新增 `formatSimbriefUtcDate`（`DDMMMYY` 大写 UTC，如 `2026-12-22T22:30Z` → `date=22DEC26&deph=22&depm=30`）。
  7. **任务 8 — `Sim Time` 往回拨保护（防负值与时间穿越错乱）**：
     - `computeFtlSummary` 过滤 `ataMs <= nowMs`，当 `simNowMs` 早于最新 PIC 日志时置 `clockBeforeLatestLog: true`、`restMinutes: null`（绝不出现负小时），并在 `OccDispatchModal` 顶部柔和展示 `时钟早于最新日志`。
     - `getPilotLocationState` 接入可选 `simNowMs` 忽略未来日志；`DispatchView.tsx` 在 `atdMs > activeClockMs` 时锁 `0% · 待起飞`；`scheduleTimetableEngine.ts` 与 `livingFleetEngine.ts` 仅纳入 `<= simNowMs` 的历史日志且缓存键严格锚定当前模拟分钟，确保回调后 182 机全量零 `NaN`。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：回程 `SimBrief 配载` 直接放在 `TURNAROUND`/`SCHEDULED` 操作栏首位，批量 Airframe 导入默认折叠按需展开；换机与 `v7` 迁移均自动同步 Hero、地图与 Supabase。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：可见 `AIRAC` 徽章与输入框全面清零进一步降低卡片视觉噪音；底部版本角标采用柔和低对比 `10px` 等宽字，绝不干扰点击区。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：`Sim Time` 往回拨保护覆盖 FTL、机长位置、执飞进度、地图与 182 机时刻表全链路；所有新徽章均 `whitespace-nowrap` 且严格双语一致。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：全球运营日排他锁杜绝 `CX185`/`CX186` 人机撞号与 AI 同日撞号，动态定制对主干航点自动分配 `TIER2_EXTRA CX2xxx`，`B-LQG` 等 182 架零个人硬编码。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`verify_p16_1.mjs` 复测全站 18 个组件 0 `<select>` 叠图、45 个源码文件 0 旧冗余文案、`UTC+0` 严控。
- **新增/修改文件列表**：
  - `docs/prompts/P18_3_deploy_audit_fixed_timetable_and_simbrief_fixes.md`, `docs/04_review_and_decisions.md`, `docs/01_data_catalog.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`, `AGENT.md`
  - `app/vite.config.ts`, `app/src/vite-env.d.ts`, `app/public/sw.js`, `app/src/main.tsx`
  - `app/src/types/efb.ts`, `app/src/data/seedData.ts`, `app/src/data/airlinePresets.ts`
  - `app/src/services/simbriefService.ts`, `app/src/utils/scheduleTimetableEngine.ts`, `app/src/utils/livingFleetEngine.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/components/DispatchView.tsx`, `app/src/components/DispatchModal.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/RouteDetailModal.tsx`, `app/src/components/FlightPlanDropzone.tsx`, `app/src/components/OccDispatchModal.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `verify_p18_3.mjs` 7 项核心证明全部通过（部署与 182 机含 `B-LQG` + `v5→v7` 迁移 + SW 自动热激活、全站 0 处可见 `AIRAC` 扫描、运营日 `CX185/186` 排他锁与 0 AI 撞号、固定 ETD + `T-45m` 截止 + 动态 `TIER2_EXTRA`、长途隔夜换机 `~1620m` + 回程 SimBrief 配载 URL + 短途快返、双层 Airframe 解析 + 批量粘贴 + `date=22DEC26&deph=22&depm=30`、`24 DEC → 23 DEC` Sim Time 回调零负值零 `NaN` 进度归 `0%`）。
  - 全量回归测试 `verify_p18_2.mjs`、`verify_p18_1.mjs`、`verify_p17.mjs`、`verify_p16_1.mjs`、`verify_p16.mjs` 全部 100% 通过；`npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.35s）；`git grep --cached` 确认零凭据泄露。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可直接从底部角标确认 `v18.3 · <sha>` 生效并验证 182 架机队（含 `B-LQG`）、回程 `SimBrief 配载`、子层注册号 Airframe 批量导入与固定时刻表体验。

---

## [P18.2 时刻表驱动 AI 机队托管、FIDS 离到港大屏、未来班次预约接班与机身续飞联动完成] 2026-12-24 11:28 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P18_2_ai_timetable_hosting_and_crew_bidding.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-016`。
     - 在 `DispatchTask`（`app/src/types/efb.ts`）新增纯可选字段 `scheduledSlotId?: string`、`scheduledInboundSlotId?: string`、`plannedHandoverNote?: string`（**零 Supabase 表结构变动、向后无损兼容、绝不向 `Logbook` 写入 AI 假记录**）。
  2. **时刻表优先的确定性 AI 托管引擎（新建 `app/src/utils/scheduleTimetableEngine.ts` 并合流至 `livingFleetEngine.ts`）**：
     - 滚动计算窗口 `[simNowMs - 48h, simNowMs + 72h]`，配备分钟级 LRU 键控缓存（181 机冷算仅 **2.97ms**、缓存命中 **0.01ms**）。
     - **100% 内置航线覆盖零污染**：优先纳入用户 `routes`；`CAREER` 模式下自动补齐航司内置核心航线（即便用户清空 `routes = []` 仍达 **36/36 = 100%** 7 天覆盖，且绝不写入用户 `routes` 或云端），并为全货机补充 14 座全球工业/货运枢纽 `TIER4_CARGO`（`CX0xx`）干线池；`FREELANCE` 围绕用户当前枢纽优雅降级。
     - **基地波次、定检备机与用户权威**：按基地当地时间生成短途早午晚、中程日/夜、远程深夜主波+日间波与货机独立波次；每周确定性轮换预留 **6.6%（12/181）** 周期定检备机（`readyReason: 'MAINT'`，保留 4 态互斥总数 === `181` 且允许机长手动接管）；严格遵守单机零重叠、客货隔离、`B773` 区域包线（`<= 450m`）与落地 `2.5h` 冷却防瞬移；为每架飞机追加 `upcomingFlights`（未来 24–48h 的 2–4 段含前序交接摘要）。
     - **预约接班锁双向闭环**：未归档任务引用 `scheduledSlotId` 时，时刻表与 FIDS 强制标为 `USER_CLAIMED / USER_OPERATING`，AI 自动让位；取消预约后无缝释放回 AI 托管。
  3. **OCC 双模式「班表接班 | 动态定制」与并发任务安全队列（`occScheduler.ts` & `OccDispatchModal.tsx` & `DispatchView.tsx` & `App.tsx`）**：
     - `OccDispatchModal` 顶栏新增 **`班表接班`** | **`动态定制`** 切换（`livingFleetEnabled` 开启时默认 `班表接班`，关闭时自动回退 `动态定制`）。
     - `generateTimetableBiddingMissions` 抽取未来 `0–48h` 未认领班次，结合机长位置（含外站模式）、资质分部（`PAX/CARGO/ALL` + `typeRatings`）、6 档时长、区域与客/货筛选，按 **`即时可飞`** / **`AI 抵港接班`** / **`Xh 后起飞`** 均衡推荐 4–6 班，延续原则 16 紧凑折叠卡布局；点击 **`接班签派`** 自动锁单。
     - 核验并升级并发任务展示：执飞 `OUTBOUND / INBOUND / TURNAROUND` 时预约未来班次绝不覆盖活跃主卡，在 `DispatchView` 看板下方清晰独立展示 **`待执行预约队列`**（含 `预约锁` 徽标、交接摘要与 1 键 **`取消预约`** 释放锁）。
  4. **新建基地「离到港大屏 / FIDS」（新建 `app/src/components/FidsBoardModal.tsx`）**：
     - 在 `DispatchView` 顶栏 `OCC 排班` 旁新增紧凑 **`离到港` / `FIDS`** 按钮（关闭 `航司生态` 时自动隐藏，保持底部严格 4 Tab）。
     - 支持基地/当前外站/任意 4 字码 ICAO 切换、**`离港 DEP` | `到港 ARR`**、`6h / 24h`、`全部 / 客机 / 货机` 与实时搜索；桌面 `1440px` 为等宽航空表格，iPhone `390px` 为双行零重叠航显卡片；支持点击离港 **`接班`**、到港 **`约下程`** 及点击注册号直达 `AircraftDetailModal`。
  5. **「机身档案」后续班表直约（`AircraftDetailModal.tsx`）与 `FleetView.tsx` 维护微标**：
     - `AircraftDetailModal` 在 2D 实时态势地图与历史时间轴间新增 **`后续班表（未来 24–48h）`**，支持直接点击 **`接班`** 预约该机未来航班。
     - `FleetView` 在 `IDLE_READY` 中柔和展示 **`维护`（`MAINT`）** 子标与 `含维护 12` 摘要，保持 4 态互斥总和严格等于 `181`。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：活跃执飞主卡始终锁定首屏顶部，预约队列分离在下方；预约锁/释放锁实时联动时刻表、FIDS、机身档案与云端同步。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：FIDS 在 390px 自动切换双行紧凑卡片、零横向溢出；OCC 班表接班卡默认折叠，完整时刻与配机详情按需展开；`取消预约` 与活跃飞行互不干扰。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：FIDS 与 OCC 班表全量基于全局 `Sim Clock`，所有徽章与时间带 `whitespace-nowrap`，严格双语无混拼。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：AI 班次绝不入 `Logbook`，全时刻表 640 班与 3,864 条 AI 航段 0 黑名单冲突、100% 奇偶及货机 `CX0xx` 合规。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`verify_p16_1.mjs` 核验全站 18 个组件 0 `<select>` 压图标、45 个源码文件 0 旧冗余文案、`UTC+0` 严控。
- **新增/修改文件列表**：
  - `docs/prompts/P18_2_ai_timetable_hosting_and_crew_bidding.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/scheduleTimetableEngine.ts`, `app/src/components/FidsBoardModal.tsx`
  - `app/src/types/efb.ts`, `app/src/utils/livingFleetEngine.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/components/OccDispatchModal.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/AircraftDetailModal.tsx`, `app/src/components/FleetView.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `verify_p18_2.mjs` 全部核心证明通过（36/36=100% 内置航线周覆盖含空 `routes=[]`、181 机零重叠与 12/181=6.6% `MAINT`、640 班 `B773` 区域/`CX0xx` 货运零冲突、活跃 `OUTBOUND` + `+14h` 预约锁双向闭环、OCC 三类就绪度/货机/机型签注/外站 `RJAA` 接班、FIDS `VHHH` 24h DEP=68/ARR=67 严序且冷算 2.97ms / 缓存 0.01ms）。
  - 全量回归测试 `verify_p18_1.mjs`、`verify_p17.mjs`、`verify_p16_1.mjs`、`verify_p16.mjs` 100% 通过；`npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.30s）；`git grep --cached` 确认零凭据泄露。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可直接验收 OCC `班表接班`、首页 `离到港 FIDS` 大屏、机身档案 `后续班表` 直约以及执飞中并发预约未来航班体验。

---

## [P18.1 国泰主线 181 架完整机队、B773/B744F 统一货机引擎与大机队 UI 性能分级完成] 2026-12-24 11:05 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P18_1_full_cpa_mainline_fleet.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-015`。
     - 同步更新 `docs/01_data_catalog.md` 与 `AGENT.md` 中的国泰主线 181 架（8 机型）基线文档。
  2. **共享机型能力定义与统一货机判定（`app/src/utils/aircraftSpecs.ts`）**：
     - 抽离 `isCargoAircraftType(type)`、`getAircraftMaxEteMinutes(type)`、`getAircraftCapacitySpec(type)` 与 `getAircraftLivingOpsProfile(type)`，消除全站对 `=== 'B748F'` 的硬编码，统一识别 `B748F`、`B744F`、`B77F`、`A332F`、`MD11F` 及 `F/SF/BCF/ERF/P2F/BDSF` 等货机后缀且绝不误伤客机（`B773`/`F100`/`F70`）。
     - 补齐 **`B773`**（Boeing 777-300 区域高密度 438 座、最大航时 `<= 450m` / `~3,650 NM` 严禁派发超长途跨极线、Living Fleet 过站 1.5–2h、参考机龄 18–26 年）与 **`B744F`**（Boeing 747-400ERF 0 座、最大货载 `110T` 按航程动态减载、`CARGO` 分部 + `TIER4_CARGO CX0xx`、参考机龄 16–20 年）档案，并已贯通 `flightNumberGuard.ts`、`livingFleetEngine.ts`、`occScheduler.ts`、`FleetView.tsx` 与 `GlobalRouteMap.tsx`。
     - 确认 `AirlineHubModal` 动态列出所有机队机型，自动包含 `B773` 与 `B744F` 的机型签注多选与 `SimBrief Saved Airframe` 绑定。
  3. **国泰主线机队扩编至 181 架与幂等 `v5 → v6` 无损迁移（`seedData.ts` & `airlinePresets.ts` & `storageService.ts`）**：
     - 100% 保留原有 81 架注册号不动，增量扩充 100 架至 **181 架**（161 客 + 20 货：`A35K` 19、`A359` 30、`B77W` 36、`B773` 17、`A333` 41、`A21N` 18、`B748F` 14、`B744F` 6），全部默认停场 `VHHH`、零重复、零个人化硬编码。
     - `SEED_CATALOG_VERSION` 升级至 `6`，`validateAndHydrateSnapshot` 对已加载 CPA 的存量快照按 `registration` 去重无损增量补齐 100 架，完整保留旧工时、`simbriefAirframeId`、停场位置、活跃任务与日志，且在 v6 手动删除单机后刷新绝不复活。
  4. **大机队界面性能与多维去噪（`FleetView.tsx` & `GlobalRouteMap.tsx` & `OccDispatchModal.tsx`）**：
     - **机队中心（`FleetView`）**：顶部新增紧凑 **`全部 (181) / 客机 (161) / 货机 (20)`** 分类筛选胶囊并与航司/机型/四态/搜索联动；列表采用 **30 架/批**渐进分页 + 底部 `加载更多`（`已显示 X / Y 架`），切换筛选自动复位至 30；顶部机长工时统计与机型分布保持 100% 纯 `PIC` SSOT（有工时时仅展示工时 > 0 的机型，避免 0h 空白条撑高页面）；新增飞机弹窗预设补齐 `B773` 与 `B744F`。
     - **首页公司实时雷达（`GlobalRouteMap`）**：开启公司雷达且存在在飞 AI 飞机时，在画布顶栏下方展示可横向滑动的紧凑筛选条（`全部 / 客机 / 货机` + 当前在飞各机型及架次），同时微调未选中 AI 飞机图标尺寸（`0.48x`）与透明度（`0.52`），确保 ~80+ 架在飞时不遮挡用户主航线。
     - **OCC 智能配机与下拉精简（`occScheduler.ts` & `OccDispatchModal.tsx`）**：`PAX` 分部严格排除 `B748F`/`B744F`、`CARGO` 分部覆盖 `B744F` 与 `B748F` 且强制 `TIER4_CARGO`、`B773` 仅在中短程区域线（`<= 450m`）自动参与派单；方案展开区的配机 `<select>` 按航程兼容与客/货匹配过滤，并通过 `<optgroup>` 分为「待命可派（最多 20 架）」与「AI 执飞/过站（可接管，最多 10 架）」，彻底杜绝移动端在 181 个选项中长滚。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：OCC 下拉精简至 <=30 个兼容候选机号、首页地图新增雷达筛选条独立于画布不遮挡弹窗、`v5→v6` 迁移自动写回云端。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：机队中心 30 架分页显著降低 390px 移动端首屏 DOM 与滑动负担，所有 `<select>` 保持零覆盖图标。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：新增全部客货/机型/加载更多胶囊均加 `whitespace-nowrap`，雷达筛选条支持横向流畅滑动不换行撑高。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：4,344 条 181 机 Living Fleet 航段与 OCC 全分部矩阵零黑名单冲突、100% 奇偶及货机 `0xx` 合规，零个人硬编码。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：`verify_p16_1.mjs` 扫描全站 17 个组件 0 `<select>` 叠图、43 个源码文件 0 旧冗余文案、`UTC+0` 严格合规。
- **新增/修改文件列表**：
  - `docs/prompts/P18_1_full_cpa_mainline_fleet.md`, `docs/04_review_and_decisions.md`, `docs/01_data_catalog.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`, `AGENT.md`
  - `app/src/utils/aircraftSpecs.ts`, `app/src/utils/flightNumberGuard.ts`, `app/src/utils/livingFleetEngine.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/data/seedData.ts`, `app/src/data/airlinePresets.ts`
  - `app/src/components/FleetView.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/components/OccDispatchModal.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `verify_p18_1.mjs` 5 项核心证明全部通过（181 机 161 客 + 20 货精确 8 机型数量与 81 旧机零丢失、`v5→v6` 无损迁移与手动删除不复活、`isCargoAircraftType` + `B773`/`B744F` 参数约束、181 机 3 时刻四态互斥与 408 条 `B773` 区域 / 480 条 `B744F`+`B748F` 货运零冲突、OCC `PAX`/`CARGO` 资质矩阵）。
  - 全量回归测试 `verify_p17.mjs`、`verify_p16_1.mjs`、`verify_p16.mjs` 全部通过；`npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.36s）；`git grep --cached` 确认零凭据泄露。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可在桌面端与 iPhone 390px 体验 181 架完整国泰机队、客/货筛选与 30 架分页、公司雷达多机型筛选及 OCC 精简分组配机下拉。

---

## [P17 新用户 10 秒开局向导、航线簿三态分层与 5,203 机场动态航网探索器完成] 2026-12-22 22:02 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P17_onboarding_routebook_and_network_explorer.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-014`。
     - 扩展 `PilotProfile`（`pilotMode?: 'CAREER' | 'FREELANCE'`、`onboardingCompleted?: boolean`）、`RoutePair`（`source?: 'SEED' | 'USER' | 'OCC' | 'EXPLORE'`、`isFavorite?: boolean`）与 `EfbSnapshot`（`purgedSeedRoutes?: boolean`）；**不改 Supabase 表结构，旧快照迁移自动标记 `onboardingCompleted: true` 零打扰老用户**。
  2. **新用户 10 秒开局向导（`OnboardingModal.tsx` & `AirlineHubModal.tsx`）**：
     - 全新空环境首次打开自动弹出 3 步精简向导（支持右上角跳过）：① 执飞模式（`航司职业` 选 14 家航司+分部+机型签注 vs `自由机长` 任意起点+机型）；② 初始航线簿（`空白起步` / `精选起步包` 8–10 条短中长途代表线 / `完整航司预设`）；③ 运行偏好（`KG/LB` + 可选 `SimBrief Pilot ID` + `航司生态` 开关）。
     - 在 `AirlineHubModal` 顶栏新增 **`运行模式 / 开局向导`** 快捷入口，随时切换或重开且保留既有飞行日志与收藏航线。
  3. **界面 2 重塑为「航线簿 / Route Book」（`RoutesView.tsx` & `routeBookUtils.ts` & `App.tsx`）**：
     - 保持移动端底部 4 Tab 极简结构，界面 2 顶部内置 **`我的航线簿`** | **`探索航网 (5,203)`** 双切页。
     - `我的航线簿` 采用三态分层胶囊（`已飞 / 收藏`、`未飞预设`、`全部`），每张卡右上角新增 **`★`** 收藏按钮与 SSOT 执飞计数微标；空态提供 **`前往探索航网`** 主按钮；`未飞预设` 提供带二次确认的安全 **`清理未飞预设`**（仅移除未飞未收藏无活跃任务的 `SEED` 并置 `purgedSeedRoutes: true` 防止刷新复活）。
     - **落地自动解锁入簿**：在 `App.tsx` 的 `handleLandOutbound` 与 `handleLandInbound` 接入 `ensureRouteUnlockedOnLanding`，任意未收录的 OCC/探索/手动航线落地归档时自动补录进航线簿（`source: 'OCC'`），不覆盖已有记录。
  4. **零云端膨胀的 5,203 机场动态航网探索器（`NetworkExplorerPanel.tsx` & `airportDb.ts` & `routeBookUtils.ts`）**：
     - 在 `airportDb.ts` 新增缓存导出 `getAllGlobalAirportsList()`，纯前端 5ms 级动态筛选 5,203 座机场，支持起点选择器（`当前位置` / `随机枢纽` / 搜索 5,203 机场）、6 档时长（`Flight / Block`）、大区、目的地级别、`仅看未收录` 与排序，24 条/批流畅加载。
     - 动态经 `flightNumberGuard.ts` 四级配号器分配 0 黑名单冲突、严格奇偶合规双向航班号（已收录直接复用锁定号并标 `已收录`）；每卡支持 **`★ 收录`**、**`详情`**（直开 `RouteDetailModal` 局部 2D 地图）、**`签派`**（直达 `DispatchModal`，同步修复 `DispatchModal` 对未收录探索航线与空白航线簿的完整兼容）。
  5. **空航线簿 & 自由机长模式全链路兼容（`occScheduler.ts` & `livingFleetEngine.ts`）**：
     - 在 `occScheduler.ts` 补充 5,203 全球机场动态后备池：即便 `routes = []` 或自由机长从 `KJFK` / `EDDF` 等任意枢纽出发，OCC 仍可在全部 6 档时长下稳定产出 100% 通过硬门禁的合规方案；Living Fleet 在 `routes = []` 下正常回退合规机场池推演 81 架四态轮转。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：新用户 3 步 10 秒进入驾驶舱，老用户 0 打扰；收藏、清理与落地解锁均即时触发本地与 Supabase 防抖云同步。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：`OnboardingModal` 与 `NetworkExplorerPanel` 均采用 `max-h-[92dvh]` 响应式布局与紧凑控件；「清理未飞预设」仅在 `未飞预设` 切页可见并配明确二次确认。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：探索航网 5,203 机场当地 24h 时间统一读取全局 `Sim Clock`，偏移统一含 `UTC+0`，全部胶囊与按钮加 `whitespace-nowrap`。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：航线执飞计数严格源自 `Logbook` SSOT，探索器新分配航班号 0 黑名单冲突、100% 奇偶合规。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：探索卡采用双行弹性防叠字标题、24 条/批渐进加载、零 `<select>` 图标压字、中英双语简洁航空微文案。
- **新增/修改文件列表**：
  - `docs/prompts/P17_onboarding_routebook_and_network_explorer.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/routeBookUtils.ts`, `app/src/components/OnboardingModal.tsx`, `app/src/components/NetworkExplorerPanel.tsx`
  - `app/src/types/efb.ts`, `app/src/data/airportDb.ts`, `app/src/data/airlinePresets.ts`, `app/src/services/storageService.ts`
  - `app/src/components/RoutesView.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/components/DispatchModal.tsx`, `app/src/utils/occScheduler.ts`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `verify_p17.mjs` 6 项核心证明全部通过（新/老用户向导分流与 10 条精选包、航线簿三态与防复活安全清理、空航线簿 `VHHH`/`KJFK` 6 档 OCC + 81 机 Living Fleet、5,203 机场 5ms 探索零黑名单冲突、落地自动解锁入簿、36 组航线/`.fpl`/`.pln`/P15 回归）。
  - 复测 `verify_p16_1.mjs` 与 `verify_p16.mjs` 全部通过；`npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.17s）；`git grep --cached` 零凭据泄露。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可直接体验「航司设置 → 运行模式 / 开局向导」、「航线簿」三态分层与清理未飞预设，以及「探索航网 (5,203)」动态选线与 2D 地图预览。

---

## [P16.1 全端去噪、iPhone 390px 叠字/压字修复、OCC 紧凑折叠卡与专业航空微文案完成] 2026-12-22 21:45 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与永久 UX 原则扩充**：
     - 归档本轮任务指令至 `docs/prompts/P16_1_ui_declutter_overlap_fix_and_pro_copy.md`。
     - 在 `docs/06_ux_design_principles.md` 新增 **原则 16 — 零重叠、渐进折叠与专业航空微文案**。
  2. **根治 iPhone 390px 叠字、`<select>` 压字与零时区显示瑕疵（`OccDispatchModal.tsx` & `timeUtils.ts`）**：
     - **航线标题行叠字修复**：将 OCC 卡片标题改为双行弹性布局——第 1 行 `[A]` + `VHHH ↔ EGLL` 与右侧 `shrink-0` 等宽航班号（如 `CX2297/98`），第 2 行 `flex-wrap` 排列城市名 + 距离/航时 + 单枚精炼 Tier/来源徽章，彻底消除 390px 下城市名与 `T2 加班`/`T3 支线` 叠字。
     - **全站 `<select>` 图标压字清零**：排查全部 15 个组件文件，移除 `OccDispatchModal.tsx` 中覆盖在机号 `<select>` 左侧的绝对定位飞机图标，改为外置标签，杜绝 iOS Safari 下压住 `B-LXA`/`B-HPA` 的问题。
     - **零时区统一 `UTC+0` 与载荷不截断**：修复 `timeUtils.ts` `getAirportLocalParts` 对冬令时 `Europe/London`（`EGLL`）、`BIKF`、`LPPT` 等零偏移时区输出 `UTC` 的问题，统一规范为 `UTC+0`；载荷条由 `truncate` 改为 `flex-wrap` 柔和换行不截断。
  3. **OCC 方案卡「默认紧凑 + 按需展开详情」重构（`OccDispatchModal.tsx`）**：
     - 默认折叠态仅保留航线/航班号/城市/距离航时/精炼徽章、单行 `机型 · 注册号 + ETD`、柔和换行载荷条及底部紧凑操作行（`接单签派` + `SimBrief` + `▾ 详情`），在 390px iPhone 竖屏上约可同屏扫视 2 张卡。
     - 完整 24h 时刻表（报到/去程/过站/回程/FDP）、执勤模式与机号选择（含实时交接状态）、走廊建议、宵禁/运行限制、`存入航线簿` / `带入历史航路` 复选框均收于默认折叠的 `▾ 详情` 区。
     - 移除每卡重复的 FTL 休息长句蓝框（改为精简 `推荐 DH→PIC` 徽章）与卡底 2 行未绑定 Airframe 说明书提示（移至展开区单行静默提示）。
  4. **全站清理开发期说明书废话并升级简洁专业航空微文案（`zh-CN.ts`、`en.ts` 及多视图组件）**：
     - 清理顶栏与各页/弹窗长副标题，中英双语同步精炼：`运行看板 / Ops Board`、`OCC 排班 / OCC Roster`、`航线簿 / Routes`、`机队 / Fleet`、`日志 / Logbook`、`接单签派 / Accept`、`SimBrief`、`存入航线簿 / Save Route`、`展开 / Expand`、`收起 / Collapse`、`确认落地 / Confirm Landing`、`拉取 OFP / Fetch OFP`、`航司生态 / Living Fleet`、`公司雷达 / Fleet Radar`、`复制态势 / Copy Context`、`导入派单 / Import JSON`。
- **16 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：OCC 方案卡去除重复 FTL 蓝框与冗余 4 枚徽章，高频操作一键可达。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：390px 下卡片高度瘦身约一半，无 `<select>` 图标压字，危险确认保留简明干脆文案。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：所有时间跟随全局 Sim Clock，城市/时区/按钮均加 `whitespace-nowrap`。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h、通用化与四级零冲突航班号：零逻辑变更，`verify_p16.mjs` 6 项核心证明全绿。
  - ✅ #16 零重叠、渐进折叠与专业航空微文案：自动化扫描 15 个组件零 `<select>` 图标覆盖、39 个源码文件零旧说明书残留、`EGLL/BIKF/LPPT` 零时区 100% 输出 `UTC+0`、OCC 方案卡默认折叠可按需展开。
- **新增/修改文件列表**：
  - `docs/prompts/P16_1_ui_declutter_overlap_fix_and_pro_copy.md`, `docs/06_ux_design_principles.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/timeUtils.ts`, `app/src/components/OccDispatchModal.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/FlightPlanDropzone.tsx`, `app/src/components/HeaderBar.tsx`, `app/src/components/FleetView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/AirlineHubModal.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `verify_p16_1.mjs` 4 项审计（`UTC+0` 零时区、15 组件零 `<select>` 叠图、39 源码文件零旧废话、OCC 折叠与不截断载荷）全部通过。
  - 复测 `verify_p16.mjs` 全部 6 项核心证明（确定性、81 机四态互斥、PHNL 冷却与返港零重叠、1,944 条 AI 航段零冲突、雷达与 ±180° 投影、OCC/P15/`.fpl`/`.pln` 回归）全部通过。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.14s）；`git grep --cached` 确认零凭据泄露。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可在 iPhone 390px 与桌面端直接复核 OCC 紧凑折叠卡片与全站清爽航空文案。

---

## [P16 确定性 Living Fleet 虚拟航司生态、机身双轨历程档案、公司实时雷达与 OCC 交接调度完成] 2026-12-22 21:25 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P16_living_fleet_virtual_airline_ecosystem.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-013`。
     - 仅在 `PilotProfile` 新增轻量可选字段 `livingFleetEnabled?: boolean`（默认 `true`，`storageService.ts` 自动无损补齐旧快照），**零 Supabase 表结构改动、绝不向 `Logbook` 或云端写入任何 AI 航班**。
  2. **确定性 Living Fleet 虚拟航司轮转引擎（`app/src/utils/livingFleetEngine.ts`）**：
     - 采用 `FNV-1a + Mulberry32` 确定性伪随机，以 `registration + cycleIndex` 为种子按 `SimNow` 推演全机队四态互斥运行（`USER_ACTIVE` / `AI_IN_FLIGHT` / `AI_TURNAROUND` / `IDLE_READY`），跨设备 100% 一致。
     - **用户最高权威与时间线防穿帮连续性**：用户活跃任务强制锁为 `USER_ACTIVE`；以该机 `Logbook` 最近一条 `ataUtc <= simNowMs` 记录为锚点，落地后 2.5 小时整备冷却期保持 `IDLE_READY` 于用户落地机场；外站停靠超冷却期时，AI 首腿强制由该外站执飞返港（绝不瞬移），且全部历史 AI 航段与用户 `Logbook` 起降区间零重叠。
     - **按机型分化的运行节拍与合规配号**：区分 `A21N`（短途快返）、`A333`（中短途）、`A359/A35K/B77W`（中远程/洲际）与 `B748F`（全货机干线，严格使用 `TIER4_CARGO` `CX0xx` 号段）；AI 航班号全部经 `flightNumberGuard` 核验，确保 0 黑名单跨站冲突与严格奇偶方向合规；内置多航司通用国际化 AI 机组池（零个人化硬编码）。
  3. **机队中心双轨升级（`FleetView.tsx`）与「机身双轨历程档案」弹窗（`AircraftDetailModal.tsx`）**：
     - 机队中心顶部增加 **`虚拟航司生态（AI 轮转）`** 开关并同步云端；顶部机长累计工时与机型分布严格维持 100% 用户纯血 `PIC` SSOT 并标注「仅计入本人主驾（PIC）工时」。
     - 开启时展示四态互斥可点击统计条（`我的活跃 / AI 执飞中 / AI 过站中 / 待命可派`），新增「最近交接（最新优先）」与「机身总龄（高到低）」排序；卡片采用双轨微指标（`我的` vs `机身总龄`），AI 执飞中显示进度条与 24h `ETA`，支持一键「接管执飞」（带轻量确认弹窗，绝不阻塞用户）。
     - 新建 `AircraftDetailModal.tsx`（并扩展 `localMapProjection.ts` 支持单机场局部地图 `buildLocalizedAirportMapGeometry`，零新增 npm 依赖）：包含铭牌与左右双轨统计卡 + 行内编辑 SimBrief Saved Airframe ID、局部 2D 实时航迹/停场态势地图（含 Sim Clock 24h 当地时间与下程 AI 预告）、6–8 腿人机混合交接时间线（`⭐ 我执飞 PIC/DH` vs `🤖 AI 机组`）及「查看我的该机日志 / 立即指派或接管」入口。
  4. **首页全球地图新增可选低噪点「公司实时雷达」图层（`GlobalRouteMap.tsx`、`DispatchView.tsx`、`App.tsx`）**：
     - 工具栏新增 **`公司实时雷达 / Company Radar`** 开关（默认关闭，`localStorage` 持久化，`livingFleetEnabled` 关闭时自动隐藏）。
     - 仅渲染同航司 `AI_IN_FLIGHT` 飞机为 62% 不透明度方向小机头，不铺满屏连线；悬停/点击单架飞机仅高亮该机单条柔和虚线航迹，弹出精简雷达标牌并可一键直通 `AircraftDetailModal`。
  5. **OCC 交接调度联动（`occScheduler.ts`、`OccDispatchModal.tsx`）**：
     - 开启 Living Fleet 时，OCC 选机优先分配同机型 **`IDLE_READY`** 待命机（优先停靠出发机场及刚完成 AI 交机者）；若该机型全数在飞，则选取最快抵港/过站的一架并标注「接单即自动接管」，永不死锁。
     - 方案卡选机下拉附带实时状态标签（`待命 / AI 执飞中 / AI 过站 / 我的活跃`）并在下方展示 1 行动态交机摘要；AI 态势复制文本补充 1 行 `Company Fleet Live Readiness` 概览。
- **15 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：`FleetView` 保持我的活跃任务置顶、四态统计条可一键筛选；`GlobalRouteMap` 公司雷达默认关闭且不铺全屏杂乱连线；切换 `livingFleetEnabled` 与单机 Airframe ID 即时同步本地与云端。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：390px 下 `FleetView` 卡片三按钮紧凑单行、`AircraftDetailModal` 自适应 `max-h-[92vh]` 滚动抽屉；接管 AI 执飞/过站飞机设有轻量二次确认防止误触。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：AI 轮转进度、雷达机位、停场当地 24h 时间与 OCC 交接均严格以 `Sim Clock` 为唯一时钟源；状态徽章与按钮均加 `whitespace-nowrap`，完整双语词典（`zh-CN.ts` / `en.ts`）。
  - ✅ #11–#14 SSOT 单源真相、可逆预设、严格 24h 航空制、通用化与信息密度分级：顶部机长总工时、机型分布与单机「我的纯血执飞」100% 源自 `Logbook` PIC SSOT，绝不被 AI 数据污染；全站严格 24h（`HH:MMZ` / `HH:MM LT`），AI 机组池完全通用无个人硬编码，历史 6–8 腿交接时间线收纳在 `AircraftDetailModal` 按需查看。
  - ✅ #15 航班号现实零冲突与四级分级原则：81 架机队 1,944 条 AI 航段（含 96 条 `B748F` 货运 `CX0xx` 航段）自动化审计 0 黑名单跨站冲突、100% 奇偶合规。
- **新增/修改文件列表**：
  - `docs/prompts/P16_living_fleet_virtual_airline_ecosystem.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/livingFleetEngine.ts`, `app/src/components/AircraftDetailModal.tsx`
  - `app/src/utils/localMapProjection.ts`, `app/src/types/efb.ts`, `app/src/data/airlinePresets.ts`, `app/src/services/storageService.ts`
  - `app/src/components/FleetView.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/components/DispatchView.tsx`, `app/src/utils/occScheduler.ts`, `app/src/components/OccDispatchModal.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `verify_p16.mjs` 6 项核心断言全部通过：
    1. 同时间戳多次调用 100% 确定性一致，`Logbook` 与机队 SSOT 零污染；
    2. 81 架机队跨 4 个时间戳四态计数之和严格等于 `81`；
    3. `B-LXS` 落地 `PHNL` 后 +1h 保持 `IDLE_READY @ PHNL`（前序为我执飞 `CX809`），+18h 首条 AI 航段从 `PHNL` 飞返 `VHHH`（`CX808`）且与 `Logbook` 零重叠；
    4. 81 架全机队 × 3 时间戳共 1,944 条 AI 航段（含 96 条 `B748F` 货运 `CX0xx`）0 黑名单冲突、100% 奇偶与货机号段合规；
    5. 35 架在飞 AI 雷达标牌坐标/进度/航向全部有限无 `NaN`，跨 ±180°（`VHHH→PHNL`）与单机场局部投影均正常渲染；
    6. OCC 开启 Living Fleet 后优先选派 `IDLE_READY` 待命机并附交机摘要、全忙机队自动接管不死锁，且 36 组航线、P15 外站引擎及 `.fpl`/`.pln` 解析零回退。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.22s）。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可直接体验机队中心 Living Fleet 开关、机身双轨历程档案（含局部 2D 态势图与 6–8 腿混合交接时间线）、首页「公司实时雷达」及 OCC 交接选机。

---

## [P15 机长外站位置感知 OCC、局部 2D 航线地图详情弹窗与目的地四级多样化发牌完成] 2026-12-21 23:55 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P15_outstation_occ_route_map_and_diversity.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-012`。
  2. **机长单源位置引擎 + 外站返港 / 第五航权延伸 OCC 排班（`occScheduler.ts`、`OccDispatchModal.tsx`、`DispatchModal.tsx`、`App.tsx`）**：
     - 新增 `getPilotLocationState(tasks, logs, homeBaseIcao)`：优先追踪活跃 `OUTBOUND`/`INBOUND`（无论 `PIC` 或 `DEADHEAD`，预计到达站为下一出发站且可用时刻顺延至 `etaUtc` 之后）与 `TURNAROUND` 外站停靠；无活跃任务时按 `ataUtc || atdUtc` 降序读取 `Logbook` 最近一条**任意角色（含 `DEADHEAD` 与 `PIC`）**记录的到达站作为机长当前位置。
     - 当机长位于或预计抵达外站时，OCC 自动进入外站模式：顶栏高亮位置态势并提供 1 键切换 **`从外站 [ICAO] 出发`** / **`忽略位置 · 基地 [HOME]`**；方案 A 强制置顶外站返港主线（如 `PHNL → VHHH` 自动匹配 `CX808`、去程 `DEADHEAD` 自动推荐外站满休后 `PIC` 返港）；方案 B/C/D 实时按大圆距离生成外站出发的第五航权延伸航段（标 `第五航权延伸` 徽章并 100% 通过 `passesHardDispatchGate` 校验）。
     - 首页点击「新建签派」且机长闲置于外站时，`DispatchModal` 自动预填外站出发并提供快捷按钮「一键设为返港至 VHHH」与「切回 VHHH 出发」。
  3. **航线蓝图库双向切换与按钮合并（`RoutesView.tsx`）**：
     - 航线卡片上的去程/回程航班号升级为可点击方向切换胶囊（默认去程 `VHHH → DEST`，点击回程号即切换 `DEST → VHHH` 与对应到达站 24h 当地时间）。
     - 底部重构为 **`签派任务`**（自动继承卡片当前选中方向）+ **`航线详情`**（打开局部 2D 地图详情弹窗）。
  4. **纯离线「局部 2D 航线地图详情弹窗」（`localMapProjection.ts` & `RouteDetailModal.tsx`，零新增依赖）**：
     - 复用既有 `d3-geo` + `topojson-client` + `world-atlas` 实现球面中点动态经度居中（`projection.rotate([-centerLon, 0])`）+ `fitExtent` 自适应局部 2D 地图（跨 180° 国际日期变更线与高纬极区零割裂），绘制陆地轮廓、起降机场标、真实轨迹或大圆曲线及关键航点圆点，标出距离与初始真航向。
     - 双模式复用：从 `RoutesView` 进入支持去/回程切换、历史轨迹叠加、大圆/航时/四级号段/目的地级别/宵禁/两地 Sim Clock 24h 时间与直通「签派此航线」；从 `LogbookView` 新增的「航线详情」按钮进入，以仪表栅格展示局部 2D 轨迹、大号 24h `ATD/ATA`（UTC+LT）、时长、角色、AIRAC/ALTN/标签与一键复制航路。
  5. **目的地四级分类 + 14 个宝藏航点 + 防重复均衡发牌（`occScheduler.ts`、`OccDispatchModal.tsx`）**：
     - 新增 `DestinationTier`（`MEGA_HUB` / `METRO` / `REGIONAL_CITY` / `HIDDEN_GEM`），核验 `globalAirports.json` 100% 收录全部 14 个精选宝藏与特色航点（`NZQN`、`NZCH`、`NTAA`、`VRMM`、`WADD`、`ROAH`、`FIMP`、`PANC`、`LPMA`、`LDDU`、`ZPLJ`、`ZGKL`、`KSFO`、`CYHZ`）并纳入 B/A 类拓展池。
     - `OccDispatchModal` 维护最近 3 批展示冷却池 `recentBatches` 并在「换一批」时跳过冷却期目的站；当 `destinationTier === 'ALL'` 时实行跨级别/跨大区均衡抽样，避免同质化枢纽扎堆；同步更新 AI 态势复制摘要纳入当前位置与目的地级别筛选。
- **15 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端即时同步与 ETA/ATA 边界：外站模式把机长最需要的「外站返港主线」置顶方案 A，航线详情收于按需弹窗不挤占列表首屏。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：`RouteDetailModal` 采用 `max-h-[92dvh]` 移动端底部圆角抽屉、2 列/4 列自适应栅格与清晰 `RouteTokenDisplay` 只读航路块；卡片按钮合并精简，无高危误触。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：`RouteDetailModal` 两地实时时钟与 OCC 外站可用时间均统一读取全局 `Sim Clock`；城市、时区、方向胶囊与级别标签均加 `whitespace-nowrap`，完整双语词典（`zh-CN.ts` / `en.ts`）。
  - ✅ #11–#14 SSOT 单源真相、可逆预设、严格 24h 航空制、通用化与信息密度分级：全站严格 24h，无个人化硬编码，`Logbook` 的 `DEADHEAD` 记录准确参与机长位置推演同时仍严格不计入机队工时。
  - ✅ #15 航班号现实零冲突与四级分级原则：外站返港（偶数回程主线）、第五航权延伸与 14 个新增宝藏航点全部 100% 通过 `passesHardDispatchGate` 校验。
- **新增/修改文件列表**：
  - `docs/prompts/P15_outstation_occ_route_map_and_diversity.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/localMapProjection.ts`, `app/src/components/RouteDetailModal.tsx`
  - `app/src/types/efb.ts`, `app/src/utils/flightNumberGuard.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/components/OccDispatchModal.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/DispatchModal.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `verify_p15.mjs` 6 项核心断言全部通过：
    1. 执飞中 `CX809 (DEADHEAD) VHHH→PHNL` 准确预排 `PHNL`（`availableAfterUtc = 05:27Z`），方案 A 置顶 `CX808 PHNL→VHHH (PIC)`，方案 B/C/D 均为 `PHNL` 出发第五航权延伸；
    2. `DEADHEAD` 日志落地 `PHNL` 后准确触发外站模式，切换「强制基地 VHHH」恢复 `VHHH` 发派，AI 态势摘要同步含 `Pilot Location: PHNL` 与 `DestTier`；
    3. 4 档目的地级别筛选均稳定出单，3 批连续刷新实现跨级别均衡且零连续重复；
    4. 120 份多场景方案（基地/PHNL 外站/宝藏/货运）0 黑名单跨站冲突、0 同批重号、0 奇偶违例；
    5. 局部 2D 投影验证 `VHHH→PHNL`（跨 180°，`midLon=158.2°`）与 `CYUL→VHHH`（跨北极，`midLon=136.0°`）均产出有效有限坐标且零 `NaN`；
    6. 3 份真实 `.fpl`/`.pln` 样本、36 组国泰内置航线与快照无损水合零回退。
  - `git grep --cached` 安全检查确认零真实 Supabase URL/Key 或个人 SimBrief 凭据。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.11s）。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可直接实机验收外站 `PHNL` 自动返港/第五航权 OCC、航线卡片去/回程切换、局部 2D 航线详情弹窗以及 14 个宝藏航点 + 四级多样性发牌。

---

## [P14.2 国泰运控「四级航班号编制宪章」、3 位数余量台账与 OCC 零出错监理门禁完成] 2026-12-20 20:18 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档、架构决策与 UX 原则升级**：
     - 归档本轮任务指令至 `docs/prompts/P14_2_four_tier_flight_numbering_and_occ_audit.md`。
     - 在 `docs/04_review_and_decisions.md` 追加 `DEC-011`（确立四级航班号编制宪章、3 位数余量台账与 OCC 发派硬门禁）。
     - 升级 `docs/06_ux_design_principles.md` 原则 15 补充四级分级与 OCC 强制硬门禁规范。
  2. **升级 `flightNumberGuard.ts` 为「四级动态发号器 + 客/货双黑名单 + 3 位数余量台账」**：
     - 补全现实国泰全货机主干黑名单（`CX002/004/006/007/011/017/025/037/038/043–046/067/068/080/081/084–086/088/096/098`）及客运补漏号（`237–239`/`412`/`415`/`423`/`424`/`449`/`509`/`601`–`792`/`820`–`899`/`966`–`998`），并将 `001–099` 统一规范为 3 位补零格式（如 `CX015/CX016`）。
     - 定义 `FlightNumberTier`（`TIER1_FLAGSHIP` / `TIER2_EXTRA` / `TIER3_REGIONAL` / `TIER4_CARGO`）与确定性评级引擎 `classifyFlightNumberTier`，升级 `suggestSafeFlightPair` 严格按四级号段与奇偶规律发号（Tier 1 优先干净 3 位数，仅用满后安全溢出 `2xxx`；Tier 4 优先 `001–098` 补零，溢出 `2001–2098`/`3001–3298`）。
     - 新增可审计余量台账函数 `getThreeDigitSlotLedger(routes)`，精确统计 7 大地理号段（北美/欧洲/大洋洲/日本/台韩/东南亚中东非/菲律宾）扣除黑名单后的已用组数、剩余组数与总容量。
  3. **36 组国泰内置航线四级重构与 `SEED_CATALOG_VERSION = 5` 平滑迁移**：
     - 同步更新 `app/src/data/seedData.ts`、`app/src/types/efb.ts`（`RoutePair.flightTier`）与 `docs/01_data_catalog.md`：27 组 Tier 1 旗舰正班回归各大区干净 3 位数（北美 7 组 `8xx`、欧洲 9 组 `2xx`、非洲 1 组 `7xx`、大洋洲 2 组 `1xx`、东亚/东南亚一级枢纽 8 组 `4xx/5xx/6xx/9xx`），9 组次级旅游/海岛支线归入 Tier 3 `1xxx`（`15xx/16xx/19xx`）。
     - `app/src/services/storageService.ts` 升级至 `SEED_CATALOG_VERSION = 5`，仅平滑升级未自定义的 v1–v4 默认 CPA 航线并附带 `flightTier`，100% 保护 `PHNL CX809/808`、`YBCS CX147/146`、自定义航线、所有活跃任务与全部 `Logbook`/机队工时；云端拉取 v4 旧快照后自动触发回写。
  4. **严谨加固 OCC 智能发派引擎（`occScheduler.ts` 零出错硬门禁）**：
     - 实现一城一号落库锁死、动态拓线精准四级定级与发派前强制硬门禁（`passesHardDispatchGate`）：自动锁定当前活跃任务的航班号并维护批次级 `batchUsedFlightNos`，逐卡二次校验零黑名单跨站冲突 + 零活跃任务冲突 + 零同批重号 + 严格奇偶 + 区域号段匹配，不合规自动重抽（若锁定的航线库正班正处于执飞中，自动切换为 Tier 2 加班号）。
     - 为每张 `OccMissionProposal` 附加 `flightTier` 与简洁经济效益标签（如 `Tier 1 旗舰正班 · 高收益`），并在接单新建航线时自动持久化 `flightTier`。
  5. **克制前端可视化（`OccDispatchModal.tsx` & `RoutesView.tsx`）**：
     - OCC 方案卡航班号旁新增柔和紧凑 Tier 徽章（`T1 正班` / `T2 加班` / `T3 支线` / `T4 货机`，悬浮显示完整经济效益评级），零增加卡片高度。
     - `RoutesView.tsx` 筛选栏下方新增默认折叠的单行「3 位数正班号段台账（已分配 27 / 159 组）」，点击展开以 7 大区紧凑仪表卡片展示已用与余量，中英双语全覆盖。
- **15 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端即时同步与 ETA/ATA 边界：主页与 OCC 弹窗层级保持极简，v5 迁移完成后同步写入本地并自动回写云端。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：OCC Tier 徽章为 `10px` 紧凑胶囊与航班号同行；3 位数台账在 `RoutesView` 默认折叠为单行，展开采用 `grid-cols-2 sm:grid-cols-4 lg:grid-cols-7` 完美适配 390px 与 1440px。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：Tier 徽章、航班号与号段区间均带 `whitespace-nowrap`，完整接入 `zh-CN.ts` 与 `en.ts` 单语词典。
  - ✅ #11–#14 SSOT 单源真相、可逆预设、严格 24h 航空制、通用化与信息密度分级：v4→v5 零触碰 `Logbook` 与机队统计，无任何个人化硬编码。
  - ✅ #15 航班号现实零冲突与四级分级原则：经 990 份全矩阵高压测试，0 跨站冲突、0 同批重号、0 奇偶违例、100% 四级号段合规。
- **新增/修改文件列表**：
  - `docs/prompts/P14_2_four_tier_flight_numbering_and_occ_audit.md`, `docs/04_review_and_decisions.md`, `docs/06_ux_design_principles.md`, `docs/01_data_catalog.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/types/efb.ts`, `app/src/utils/flightNumberGuard.ts`, `app/src/data/seedData.ts`, `app/src/services/storageService.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/components/OccDispatchModal.tsx`, `app/src/components/RoutesView.tsx`, `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `verify_p14_2.mjs` 6 项全矩阵铁证全部通过：
    1. 36 组国泰内置航线（72 航段：27 组 Tier 1 3 位数 + 9 组 Tier 3 `1xxx`）：0 重号、0 跨站黑名单冲突、100% 奇偶与号段合规；
    2. v4→v5 迁移准确升级未自定义默认号，完好保护 `PHNL CX809/808`、`YBCS CX147/146`、自定义航线 `CX9991/9992`、活跃任务与全部 4 条 `Logbook`/机队工时；
    3. OCC 全矩阵高压压测（6 档时长 × 2 口径 × 8 大区 × 3 来源 × 3 分部 × 3 种子 = **990 份生成方案**，含 `T1=362 / T2=142 / T3=132 / T4=354`）：0 黑名单冲突、0 同批重号、0 奇偶违例、100% 四级号段归属准确，且活跃任务 `CX809/808` 硬门禁防撞通过；
    4. 3 位数号段耗尽溢出测试安全无缝溢出至 `CX2285/CX2286`；
    5. 3 位数正班台账数学准确（27 已用 / 159 净容量 / 132 余量，覆盖 7 大区）；
    6. 3 份真实 `.fpl`/`.pln` 样本与 SimBrief URL 拼装零回退。
  - `git grep --cached` 安全检查确认零真实 Supabase URL/Key 或个人 SimBrief 凭据。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.15s）。
- **遗留问题与后续计划**：
  - 推送 GitHub 触发 Vercel 更新 `my-efb.vercel.app`，机长可直接刷新查看航线库 27 组 3 位数正班 + 9 组 `1xxx` 支线、默认折叠的 3 位数正班台账与 OCC 卡片上的 `T1/T2/T3/T4` 徽章。

---

## [P14.1 真实国泰航班号全量冲突审计、2100–2999 官方加班号段、PHNL CX807 热修与 OCC 修复完成] 2026-12-20 19:35 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P14_1_flightno_audit_and_hotfix.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-010`（记录基于真实国泰 2025–2026 时刻表的全量冲突审计、确立 `2100–2999` 区域加班号段规则与 v4 幂等热修方案）。
  2. **修复 AI 态势文本 `Duration=ALLh` 瑕疵**：
     - 在 `app/src/utils/occScheduler.ts` 的 `buildOccContextForAi` 中修正为当 `durationBucket === 'ALL'` 时输出 `Duration=ALL`，仅在具体时长区间（如 `10-12`）时附加 `h` 后缀（`Duration=10-12h`）。
  3. **全面升级 `flightNumberGuard.ts`（真实目的地感知 + 2100–2999 官方加班配号器）**：
     - 扩充 2025–2026 国泰航空现实已占用正班及已知加班号清单（覆盖澳新 `100–199`、欧洲 `200–321/382–383`、中国大陆 `300–399/847/894/950–999`、台韩 `400–499`、日本 `500–599/2517`、东南亚/南亚/中东/南非 `600–799/2617`、北美 `800–899`、菲律宾 `900–999`），并为每条规则绑定精确 `destIcaos`。
     - `checkFlightNumberConflicts` 新增 `destIcao` 参数与 `severity: 'conflict' | 'same_route_info'`：跨目的地撞号触发琥珀色冲突警告并推荐 `2100–2999` 非冲突备选号；同目的地原号（如 `YBCS CX147/146`）仅展示柔和浅蓝信息提示「与现实该航线原号一致」。
     - 升级 `suggestSafeFlightPair` 全面启用国泰官方 `2100–2999` 区域客运加班号段（`21xx` 澳新、`22xx/23xx` 欧洲、`24xx` 台韩、`25xx` 日本、`26xx` 东南亚、`27xx` 中东非洲、`28xx` 北美拉美、`29xx` 菲律宾/内地；`20xx/00xx` 货运），自动跳过 `CX2617`/`CX2517` 等现实黑名单与本地重号。
  4. **全量清零 36 组国泰内置航线跨站冲突**：
     - 同步更新 `app/src/data/seedData.ts`（`SEED_CATALOG_VERSION = 4`）、`app/src/data/airlinePresets.ts`（直接复用 `SEED_ROUTES`）与 `docs/01_data_catalog.md`：除 `PHNL (CX809/CX808)` 与保留同站季节性原号的 `YBCS (CX147/CX146)` 外，其余 34 组国泰内置航线全面迁移至官方 `2100–2999` 零冲突区域号段。
  5. **v4 幂等热修存量 `PHNL CX807` + 云端自动回写 + 活跃航段航班号编辑**：
     - `app/src/services/storageService.ts` 升级至 `SEED_CATALOG_VERSION = 4`：加载本地/云端快照时自动将活跃/待飞（`status !== 'COMPLETED'`）的 `PHNL CX807/CPA807` 修正为 `CX809`（回程空值或 `CX807` 修正为 `CX808`），同步修正 `PHNL` 航线及未手动改过的旧版默认 CPA 种子航线；**用户自定义航线与全部 `Logbook` 历史归档记录及机队工时 100% 原样保留不动**。
     - `app/src/App.tsx` 在 `pullCloudToLocal`、`checkCloudUpdates` 与 `handleSignedIn` 拉取旧版本云快照并完成 v4 热修后，自动执行一次 `pushCurrentLocalToCloud` 回写 Supabase。
     - `app/src/components/DispatchView.tsx` 活跃航段展开区新增紧凑单行「当前航段航班号」可编辑输入框（失焦/回车即时刷新 Hero 航班号并触发 ~1.2s 柔和暖红脉冲提示、实时挂载 `flightNumberGuard` 冲突/同站提示并触发防抖云同步）。
- **15 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端即时同步与 ETA/ATA 边界：活跃航段航班号编辑位于 Block 1 顶部三列紧凑控制栏，修改即刻同步 Hero 缩略卡（伴随柔和脉冲）、任务状态与 Supabase 云端。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：航班号输入框采用 `h-9 text-[14px] sm:text-xs font-mono`，与注册号/执飞角色等高对齐，零误触破坏操作。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：中英双语词典（`zh-CN.ts` / `en.ts`）完整同步，Hero 航班号胶囊带 `whitespace-nowrap`。
  - ✅ #11–#14 SSOT 单源真相、可逆预设、严格 24h 航空制、通用化与信息密度分级：v4 迁移严格零修改 `Logbook`，机队工时 SSOT 完好无损。
  - ✅ #15 航班号现实零冲突原则：国泰 36 组（72 航段）内置航线与 OCC 6 档时长全量方案经脚本验证零跨站现实冲突、零内部重号。
- **新增/修改文件列表**：
  - `docs/prompts/P14_1_flightno_audit_and_hotfix.md`, `docs/04_review_and_decisions.md`, `docs/01_data_catalog.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/flightNumberGuard.ts`, `app/src/data/seedData.ts`, `app/src/services/storageService.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/components/DispatchView.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/OccDispatchModal.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 自动化校验脚本 5/5 项全部通过：36 组国泰航线（72 个单程航班号）0 内部重号、0 跨目的地现实冲突、仅 `YBCS CX147/146` 返回 `same_route_info`；v3→v4 迁移准确热修活跃 `PHNL CPA807`→`CX809/CX808` 及旧版默认种子航线，同时完好保留自定义航线 `CX9991/9992`、已完成任务与全部 4 条 `Logbook`/机队工时；`buildOccContextForAi` 准确输出 `Duration=ALL`（无 `ALLh`）；OCC 6 档时长 × 空中/轮挡 × ALL/TYPE_A/TYPE_B 共 101 条生成方案 0 命中现实黑名单；3 份 `.fpl`/`.pln` 真实样本零回退。
  - `git grep` 安全检查确认零真实 Supabase URL/Key 或个人 SimBrief 凭据进入跟踪文件。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.23s）。
- **遗留问题与后续计划**：
  - 推送 GitHub 后 Vercel 自动更新，机长打开线上的 `my-efb.vercel.app` 即可自动完成 v4 静默热修（界面 1 当前 `PHNL` 任务自动变为 `CX809/CX808` 并回写云端），并在航线库与活跃详情面板中体验全新零冲突号段与实时修正航班号能力。

---

## [P14 机长资质分部、SimBrief 深度联动、航路三轨协同与地图/OCC 实测 Bug 修复完成] 2026-12-20 18:10 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P14_pilot_qualification_simbrief_deep_sync_and_bugs.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-009`。
  2. **修复 2 处实测 Bug + 提权 AI 协同按钮**：
     - **Bug 1（首页地图活跃航迹丢失）**：定位到根本原因为自定义/OCC 新增机场保存至 `customAirports` 时未附带经纬度导致 `lookupGlobalAirport` 提前返回丢失 `lat`/`lon`。已彻底修复 `app/src/data/airportDb.ts` 坐标兜底合并、`RoutesView.tsx` 与 `occScheduler.ts` 经纬度保留，并抽离纯几何模块 `app/src/utils/mapGeometry.ts`；`GlobalRouteMap.tsx` 统一渲染全部 `OUTBOUND` / `INBOUND` 任务（含跨 180° 国际日期变更线 `VHHH → PHNL`、无 `trackPoints` 及 `DEADHEAD`），为 `DEADHEAD` 航段增加柔和青紫分段（`#A78BFA`）与飞机图标 `DH` 标识。
     - **Bug 2（执飞中 OCC 误显已休息）**：`occScheduler.ts` 新增 `activeDuty` 执勤态检测，存在 `OUTBOUND` / `INBOUND` / `TURNAROUND` 任务时 OCC 顶栏高亮显示「当前执勤中：航班号 · 进度% · 预计落地」或「外站过站停靠中」（不再误显“已休息”），并将预排新任务的 ETD 自动顺延至当前任务最终 `ETA` 之后（去程 `DEADHEAD` 同步给出衔接提示）。
     - **提权 AI 协同按钮**：将「复制态势给 AI」与「粘贴 AI 派单」移至 `OccDispatchModal.tsx` 顶部显眼工具栏（与「盲盒抽签 / 换一批」并排），点击「粘贴 AI 派单」原地展开精简导入面板，无需下滑到底部。
  3. **新增「机长资质与执飞分部（Pilot Qualification）」**：
     - `PilotProfile` 新增可选 `pilotDivision?: 'PAX' | 'CARGO' | 'ALL'` 与 `typeRatings?: string[]`（向下兼容老快照迁移）。
     - 在 `AirlineHubModal.tsx` 新增「机长资质档案」配置区（客/货/双资质切换 + 动态机队机型签注多选胶囊 + `全选/不限`）。
     - `occScheduler.ts` 与 `OccDispatchModal.tsx` 默认严格遵守资质与机型航程（`PAX` 排除货机与货运任务、`CARGO` 聚焦货机、窄体机不派发超远程洲际线），并在 OCC 顶部提供一键 **`按机长资质 / 临时全机型放开`** 切换。
  4. **SimBrief 深度联动（Saved Airframe + KG/LB 单位 + 商业载荷与燃油政策）**：
     - `PilotProfile` 新增 `simbriefUnits?: 'KGS' | 'LBS'` 与 `simbriefAirframesByType`；`Aircraft` 新增单机覆盖 `simbriefAirframeId`。
     - `simbriefService.ts` 与 `FlightPlanDropzone.tsx` + `App.tsx` 支持拉取 OFP JSON 时自动识别学习自定义 `aircraft.internal_id` 并轻提示；`AirlineHubModal` 提供折叠式按机型绑定区及 `KG / LB` 切换，`FleetView` 支持单机级 Airframe ID 选填与编辑。
     - `occScheduler.ts` 按真实机型布局与商业需求生成确定性载荷与燃油政策（`paxCount`、`cargoKg`、`costIndex`、`extraFuelMin` / `extraFuelReason`，支持短途 `TANKERING` 与货机按航程动态配载防超 MTOW），在 OCC 卡片以单行仪表条展示并在接单时自动写入备注。
     - 经核验 SimBrief 公开 URL 规范，精准实现 `buildSimbriefDispatchUrl`（`cargo` 按吨/千磅精确换算避免 1000 倍错误、`cruise=CI&civalue=...`、`addedfuel_units=min`、`deph`/`depm`、`units=KGS|LBS`，Airframe 三级降级优先级并在回退通用机型时柔和提示）。
  5. **航路「三轨协同」策略落地**：
     - 跳转 SimBrief 默认不传 `route=`，交由 SimBrief 按实时 AIRAC 与高空风自动算路。
     - 为每张 OCC 方案卡生成 1 行实用「航路走廊建议」（含极区 `NORTH REF`、跨太平洋 NOPAC、欧亚偏南走廊、热带对流绕飞等）并在接单时附入备注。
     - 仅当 `Logbook` 存在同起降历史记录时，在 OCC 卡片提供默认不勾选的 **`带入上次已飞航路`** 复选框，勾选后才拼入 `route=` 参数。
- **15 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端即时同步与 ETA/ATA 边界：首页地图立刻同步显示跨日界线与 `DEADHEAD` 活跃航迹；AI 按钮提权至 OCC 顶栏零滚动触达，粘贴面板按需展开。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：Airframe 机型绑定区在 `AirlineHubModal` 默认折叠，OCC 载荷条与走廊提示紧凑单行，不撑爆 390px 视口。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：OCC 执勤进度、预计落地与顺延窗口严格跟随全局 Sim Clock；`whitespace-nowrap` 防城市与时区断词，标题严格单语。
  - ✅ #11–#15 SSOT 单源真相、可逆预设、严格 24h 航空制、通用化与零冲突航班号：`DEADHEAD` 仍不计工时，全站严格 24h（`deph`/`depm` 同步 24h UTC），无个人化硬编码，所有新建与 AI 导入航线均经 `flightNumberGuard` 校验。
- **新增/修改文件列表**：
  - `docs/prompts/P14_pilot_qualification_simbrief_deep_sync_and_bugs.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/mapGeometry.ts`
  - `app/src/types/efb.ts`, `app/src/data/airportDb.ts`, `app/src/data/airlinePresets.ts`, `app/src/services/storageService.ts`, `app/src/utils/flightPlanParser.ts`, `app/src/services/simbriefService.ts`, `app/src/utils/occScheduler.ts`
  - `app/src/components/GlobalRouteMap.tsx`, `app/src/components/OccDispatchModal.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/components/FleetView.tsx`, `app/src/components/FlightPlanDropzone.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/DispatchView.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 自动化校验脚本全部通过：缺失经纬度 `customAirports` 仍精准还原 `PHNL` 坐标（`-157.922, 21.3187`）并稳定生成跨 180° 航迹与无 `NaN` 飞机图标；执勤态 `OUTBOUND`/`TURNAROUND` 识别与顺延窗口准确；`PAX`/`CARGO`/`A35K`/`A21N` 资质过滤与临时放开断言全过；`cargo` 按 `KGS`（`12.4` 吨）与 `LBS`（`27.3` 千磅）精确换算、Airframe 三级优先级、默认省略 `route=` 及 OFP JSON 自动学习 `internal_id` 全部通过；3 份 `.fpl`/`.pln` 样本解析零回退。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据被跟踪。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.23s）。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 更新，机长可在 `my-efb.vercel.app` 实机验收 `VHHH → PHNL` 活跃航迹与 `DH` 飞机图标、执勤中 OCC 态势条、顶部 AI 工具栏、机长资质档案与 SimBrief Saved Airframe/载荷直传。

---

## [P13B OCC 智能排班引擎、独立去/回程 Deadhead 执勤、零付费 AI 桥接与国泰 81 架全主力机库完成] 2026-12-20 16:28 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **归档与架构决策**：
     - 归档本轮任务指令至 `docs/prompts/P13B_occ_mission_dispatcher_and_full_cpa_fleet.md`。
     - 在 `docs/04_review_and_decisions.md` 追加 `DEC-008`（确立“三层混合 OCC 排班引擎 + 6 档时长筛选 + 去/回程独立 Deadhead 执勤 + 国泰全主力机库按需配机”架构）。
  2. **补齐新建机场与扩编国泰 81 架全主力机库（`SEED_CATALOG_VERSION = 3` 幂等迁移）**：
     - 补齐 `app/src/data/globalAirports.json`（总计 5,203 机场）与 `app/scripts/buildAirports.mjs` 中缺失的成都天府 `ZUTF`（`30.3125, 104.4414`, `Asia/Shanghai`），并校准北京大兴 `ZBAD` 与青岛胶东 `ZSQD`（`36.3661, 120.0978`）；全量核验 34 个拓展枢纽机场 100% 覆盖。
     - 更新 `docs/01_data_catalog.md`、`AGENT.md`、`seedData.ts` 与 `airlinePresets.ts`：完整保留 49 架 A350，增量增补 32 架国泰主力注册号（`A21N` 8 架、`A333` 10 架、`B77W` 10 架、`B748F` 4 架，合计 81 架，默认停场 `VHHH`、零个人化硬编码备注）。
     - 在 `storageService.ts` 升级 `SEED_CATALOG_VERSION = 3`：对已加载 CPA 的存量用户按 `registration` 去重增量追加新机型，绝不破坏既有工时、停场位置、活跃任务与历史日志，并在加载后继续运行 `reconcileFleetFromLogs`。
  3. **独立去/回程 `crewRole` 与现实航班号护栏升级**：
     - 在 `efb.ts`、`DispatchModal.tsx`、`DispatchView.tsx` 与 `App.tsx` 中支持 `outboundCrewRole` / `inboundCrewRole` 独立配置（向下兼容既有 `crewRole`），无缝支持 `DH → PIC` 与 `PIC → DH` 往返流转且严格仅 `PIC` 航段计入机长与单机工时。
     - 升级 `flightNumberGuard.ts`：扩充国泰现实主干正班黑名单至 98 个（覆盖中国大陆京沪/干线、港台日韩与欧美澳新，并清晰标注雅典 `CX367/368` 等既定映射），新增 `suggestSafeFlightPair(airlinePrefix, region, existingRoutes)` 按区域号段自动分配严格奇数出港/偶数回港、零黑名单冲突且零本地重号的航班号对。
  4. **核心纯前端「OCC 智能排班引擎」（`app/src/utils/occScheduler.ts`，100% 免费离线）**：
     - 实现 FTL 疲劳合规核算（`严格 CAD 371 · 36h` vs `模拟灵活 · 24h/12h`）、近 7/28 天滚动 PIC 工时占 100h 上限统计，以及外站滞留飞机自动检测与优先接机建议单。
     - 提供 6 档精确时长（`1–6h`、`6–8h`、`8–10h`、`10–12h`、`12–14h`、`14–16h` 及 `全部`）+ 空中/轮挡口径切换 + 8 大区域多选 + 航线来源（航线库 / A类加密 / B类开拓与第五航权）+ 执勤模式筛选 + 盲盒换一批。
     - 内置动态 A/B 类拓线池、商业需求标签、优先启封 `00h00m`/最久未飞飞机的智能配机逻辑、24 小时制完整时刻表（报到 / 去程 / 外站停靠 / 回程 / FDP / 夜间宵禁自动避让）以及免费公开 SimBrief 预填 URL 构造器。
  5. **界面 1 集成「查看 / 接取任务」与零付费 AI 桥接（`OccDispatchModal.tsx` & `DispatchView.tsx`）**：
     - 界面 1 标题升级为「运行与签派看板 / Operations & Dispatch」，顶部新增「查看 / 接取任务 / OCC Missions」主按钮，空态卡片新增当前休息时长、28 天工时进度条与「向 OCC 申请下一班任务」引导按钮。
     - 新建 `OccDispatchModal.tsx`（桌面居中模态 / 手机 92dvh 抽屉），支持单卡切换执勤模式与机号、勾选同步收入航线库、一键接单签派、新窗口跳转免费 SimBrief 配载，并在底部默认折叠提供「复制 OCC 态势给 AI」与「粘贴 AI 派单 JSON 导入（自动过 `flightNumberGuard` 校验）」。
- **15 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端即时同步与 ETA/ATA 边界：主界面继续保持 4 Tab 与 Hero 极简聚焦，OCC 排班收于独立模态抽屉；一键接单后立即写入任务/航线库并触发云同步。
  - ✅ #5–#7 手机字号克制、只读按需编辑、防误触隔离：`OccDispatchModal` 采用紧凑比例字体与 `h-8` 下拉框，底部 AI 桥接区默认折叠，零高危操作混放。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：FTL 休息时长、28 天滚动工时与时刻表全部读取 `Sim Clock`；城市名与 `(UTC±X)` 均加 `whitespace-nowrap`；标题遵循单语洁癖（中文纯中文、英文纯英文）。
  - ✅ #11–#14 SSOT 单源真相、可逆预设、严格 24h 航空制、通用化与信息密度分级：全站严格 24 小时制（无 AM/PM），`DEADHEAD` 严禁计入工时，81 架国泰全机库零个人化硬编码备注。
  - ✅ #15 航班号现实零冲突原则：6 档时长（Flight/Block）全部生成方案经脚本断言 0 命中 98 条现实黑名单、严格奇数出港/偶数回港；AI JSON 导入自动过 `flightNumberGuard` 冲突告警。
- **新增/修改文件列表**：
  - `docs/prompts/P13B_occ_mission_dispatcher_and_full_cpa_fleet.md`, `docs/01_data_catalog.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/04_review_and_decisions.md`, `docs/prompts/HANDOFF.md`, `AGENT.md`
  - `app/src/utils/occScheduler.ts`, `app/src/components/OccDispatchModal.tsx`
  - `app/src/types/efb.ts`, `app/src/data/seedData.ts`, `app/src/data/airlinePresets.ts`, `app/src/data/globalAirports.json`, `app/scripts/buildAirports.mjs`, `app/src/services/storageService.ts`, `app/src/utils/flightNumberGuard.ts`
  - `app/src/components/DispatchModal.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/RoutesView.tsx`, `app/src/App.tsx`, `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 自动化校验脚本全部通过：81 架国泰机队 0 重号与 v3 幂等增量迁移无损（保留已有工时与停场、删后不复活）；37 个核心/拓展机场 100% 覆盖；12 组时长×口径（6 档 × Flight/Block）全部稳定产出 3–4 条零冲突方案；FTL 不足 36h 自动推荐 `DH→PIC`、外站滞留接机置顶、AI JSON 导入触发 `CX807` 冲突警告；`DH→PIC` / `PIC→DH` 仅 `PIC` 计入工时；3 份 `.fpl`/`.pln` 样本解析零回退。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据被跟踪。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（1.09s）。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 自动更新，机长可在 `my-efb.vercel.app` 实机验收「查看 / 接取任务」OCC 排班抽屉、6 档时长筛选、独立去/回程 Deadhead 执勤、81 架全主力机库配机与零付费 AI 协同桥接。

---

## [P13A 航线库扩充至 36 组、航班号现实零冲突第一原则与防呆护栏完成] 2026-12-20 16:05 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **确立「航班号现实零冲突」第一原则**：
     - 归档本轮任务指令至 `docs/prompts/P13A_route_catalog_and_flightno_guard.md`。
     - 在 `docs/04_review_and_decisions.md` 追加 `DEC-007`（确立航班号编制第一原则，记录 `VHHH ↔ PHNL` 避开现实香港–芝加哥 `CX806/807` 定案为 `CX809/808` 及新增 3 组长途航线）。
     - 在 `docs/06_ux_design_principles.md` 追加 **原则 15 — 航班号现实零冲突原则**，并同步更新 `AGENT.md` 初始数据基线描述（36 组往返 = 72 单程航班）。
  2. **扩充并核对国泰航空内置航线库（共 36 组往返 = 72 航班）**：
     - 同步更新 `docs/01_data_catalog.md`、`app/src/data/seedData.ts` 与 `app/src/data/airlinePresets.ts`：
       - 核验并校准既有 5 组长途航线参考数据：`LOWW`（`CX317/318`, `~4700 NM`, `12h15–13h00`）、`ESSA`（`CX387/388`, `~4850 NM`, `12h30–13h20`）、`CYVR`（`CX847/848`, `~5550 NM`, `12h30–14h00`）、`KSEA`（`CX857/858`, `~5700 NM`, `13h10–14h10`）、`LGAV`（`CX367/368`, `~4592 NM`, `10h40–11h45`）。
       - 新增 3 组长途往返航线：`NZAA`（奥克兰 `CX195/CX196`, `~4951 NM`, `10h50–11h20`, 大洋洲）、`LTFM`（伊斯坦布尔 `CX357/CX358`, `~4323 NM`, `10h15–11h10`, 欧洲）、`PHNL`（檀香山 `CX809/CX808`, `~4831 NM`, `10h15–11h40`, 北美, `opsRestriction`: `08R离场向南避让市区噪音消减`）。
     - 同步补齐 `app/src/data/globalAirports.json`（5,202 个机场）与 `app/scripts/buildAirports.mjs` 中缺失的新伊斯坦布尔机场 `LTFM`（`41.2753, 28.7519`, `Europe/Istanbul`）及 `PHNL` 必选条目，确保首页地图与大圆距离计算（`4323 / 4951 / 4831 NM`）完全准确。
  3. **存量用户数据幂等增量同步**：
     - 在 `EfbSnapshot` 新增可选 `syncedSeedCatalogVersion` 并在 `storageService.ts` 实现幂等增量合并（`SEED_CATALOG_VERSION = 2`）：仅对已加载 CPA 的旧版快照按 `originIcao->destIcao` 去重追加缺失新航线，绝不覆盖用户已编辑航线或清空任务/机队/日志；版本号落盘后，用户若后续主动删除某条新航线也不会强行复活；非 CPA 用户不受影响。
  4. **新增轻量级「现实正班航班号冲突提示」防呆护栏**：
     - 新建 `app/src/utils/flightNumberGuard.ts`（内置 64 个国泰现实主干正班黑名单，兼容 `CPAxxx` 自动规范为 `CXxxx`，支持检测本地重号并推荐同奇偶/同号段无冲突替补号）。
     - 在 `RoutesView.tsx` 新增航线表单中实时检测去程/回程航班号，命中现实冲突或本地重号时在输入框下方展示琥珀色非阻断警告，同时接入 `zh-CN.ts` 与 `en.ts` 双语词典并将默认示例占位符调整为非冲突号段 `CX347/CX348`。
- **15 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：本轮未引入多余主屏元素，核心签派与三端同步链路保持原样无回退。
  - ✅ #5–#7 手机字号克制、航路按需编辑、防误触隔离：`RoutesView` 表单冲突提示采用紧凑 `11px` 琥珀色非阻断提示卡，不挤占窄屏视口且不阻断保存。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：`RoutesView` 新增表单标签与冲突文案严格区分中/英单语并随 `originIcao` 动态展示。
  - ✅ #11–#14 SSOT 单源真相、可逆预设、严格 24h 航空制、通用化与信息密度分级：增量同步后自动走 `reconcileFleetFromLogs`，历史工时毫发无损，无个人化硬编码。
  - ✅ #15 航班号现实零冲突原则：36 组内置国泰航线（72 个单程航班号）经自动化脚本核验 0 内部重号、0 现实主干冲突；`RoutesView` 实时防呆警告工作正常。
- **新增/修改文件列表**：
  - `docs/prompts/P13A_route_catalog_and_flightno_guard.md`, `docs/01_data_catalog.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/04_review_and_decisions.md`, `docs/06_ux_design_principles.md`, `docs/prompts/HANDOFF.md`, `AGENT.md`
  - `app/src/utils/flightNumberGuard.ts`
  - `app/src/types/efb.ts`, `app/src/data/seedData.ts`, `app/src/data/airlinePresets.ts`, `app/src/data/globalAirports.json`, `app/scripts/buildAirports.mjs`, `app/src/services/storageService.ts`
  - `app/src/components/RoutesView.tsx`, `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 自动化校验脚本全部通过：国泰 36 组航线 / 72 航班号 0 重号、0 命中 64 条现实冲突黑名单；`LTFM/NZAA/PHNL` 大圆距离精准匹配（`4323 / 4951 / 4831 NM`）；旧版 33 航线快照无损增补 3 条新航线且不覆盖用户改写、删后不复活、非 CPA 不受影响；`VHHHYBCS01.fpl`、`VHHHYBCS_M24_16Dec26.pln`、`VHHHCYUL_M24_17Dec26.pln` 解析零回退。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据被跟踪。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 更新，机长可在 `my-efb.vercel.app` 验收线上账号自动增补的 `NZAA` / `LTFM` / `PHNL`（`CX809/808`）航线及新增航线表单的现实航班号冲突提示。

---

## [P12 折叠式 SimBrief 放行简报、PWA 无感热更新、机长生涯概览/CSV 导出与宵禁标签完成] 2026-12-19 20:50 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 归档本轮任务指令至 `docs/prompts/P12_ofp_briefing_pwa_update_and_career_csv.md`。
  2. **折叠式「SimBrief 放行简报（OFP Briefing）」与两条轻量智能执飞提示**：
     - 在 `efb.ts`、`flightPlanParser.ts` 与 `simbriefService.ts` 中新增可选 `ofpBriefing?: OfpBriefing`，零额外请求从既有 `xml.fetcher.php?json=1` 一次性提取跑道、高度层、梯级爬升、成本指数、平均风分量、空中距离、Block Fuel / ZFW / TOW 与起降/备降场原始 METAR，并在 `DispatchModal` 与 `DispatchView` 透传保存。
     - `DispatchView.tsx` 仅在存在 `ofpBriefing` 时展示默认折叠抽屉 `▸ 放行简报 · RWY ... · FL... · CI ...`，展开后以紧凑 2 列仪表卡呈现并提供 METAR 一键复制。
     - 新增 `app/src/utils/flightOpsUtils.ts`：巡航 `ETA` 区实时显示 **`预计下高参考 (T/D ≈ ETA-32m): HH:MMZ (目的站 24h LT)`**；纯球面几何检测航段最高绝对纬度 `>= 73°` 时自动显示柔和提示胶囊 **`高纬极区航路 · 巡航留意 NORTH REF (TRUE / MAG)`**。
  3. **PWA 无感版本热更新提示**：
     - 在 `app/vite.config.ts` 新增零依赖内置 Vite 插件 `injectSwBuildVersionPlugin`，构建 `dist/sw.js` 时自动将 `__BUILD_VERSION__` 替换为实际构建时间戳 `vYYYYMMDDHHmmss`。
     - 优化 `app/public/sw.js`（导航 HTML 走 Network-First，静态资源走 Cache-First，严格跳过 `supabase.co` 与 `simbrief.com`，移除安装期强制 `skipWaiting` 改由前端 `SKIP_WAITING` 消息触发平滑更新并清理旧缓存）。
     - 在 `main.tsx` 与 `App.tsx` 监听 `registration.waiting`、`updatefound` 与切回前台 `visibilitychange` 主动 `registration.update()`，弹出不遮挡操作的可关闭胶囊提示「发现新版本 · 点击刷新应用」。
  4. **机长生涯微统计 + 一键导出 CSV 飞行日志**：
     - `LogbookView.tsx` 顶部新增默认折叠面板 **`▸ 机长生涯概览`**（纯 CSS 实现、零图表库、SSOT 仅计入 `PIC`）：包含核心纪录卡（最长单程、主驾总航段、点亮独立机场数）、最常执飞机场 Top 5 进度条、以及近期 6 个模拟起降月份工时柱状条。
     - 在 `HeaderBar.tsx`（桌面端备份下拉与移动端菜单抽屉）与 `App.tsx` 新增 **「导出飞行日志 (.csv)」** 按钮，前置 UTF-8 BOM（`\uFEFF`）并严格按 RFC 4180 转义逗号、双引号与换行，包含 17 个标准字段。
  5. **航线与机场「宵禁 / 运行限制」轻量标签**：
     - `RoutePair` 新增可选 `opsRestriction?: string`，在 `seedData.ts` 与 `storageService.ts` 中自然映射已有宵禁/噪音限制备注（`CYUL` 重型机夜间限制、`YBCS` 22:00–06:00 噪音消减，不造假数据）；`RoutesView.tsx` 新增航线表单支持可选输入，航线卡片与 `GlobalRouteMap.tsx` 机场态势卡均以紧凑柔和琥珀胶囊展示。
- **14 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端同步与 ETA/ATA 边界：`OFP Briefing` 与 `机长生涯概览` 均严格默认折叠，T/D 随 `ETA` 调整即时联动。
  - ✅ #5–#7 移动端字号克制、只读按需编辑、防误触隔离：PWA 更新横幅绝不在表单中途强制刷新且可关闭，高危操作仍隔离在底部。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：T/D 使用 `AirportLocalInline` 防 `(UTC±X)` 断行，PWA 横幅位于 `bottom-20 md:bottom-5` 避开移动端底部 Tab 栏。
  - ✅ #11–#14 SSOT 单源真相、可逆预设、严格 24h 航空制、通用化与信息密度分级：生涯统计严格排除 `DEADHEAD`，极区检测纯球面几何无硬编码机场列表，全站严格 24 小时制。
- **新增/修改文件列表**：
  - `docs/prompts/P12_ofp_briefing_pwa_update_and_career_csv.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/flightOpsUtils.ts`
  - `app/vite.config.ts`, `app/public/sw.js`, `app/src/main.tsx`
  - `app/src/types/efb.ts`, `app/src/utils/flightPlanParser.ts`, `app/src/services/simbriefService.ts`, `app/src/data/seedData.ts`, `app/src/services/storageService.ts`
  - `app/src/components/DispatchModal.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/HeaderBar.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 校验脚本全部通过：`app/dist/sw.js` 版本戳注入成功（`v20261219123934`）；SimBrief `ofpBriefing` 提取与空字段安全降级通过；极区检测 `VHHH→CYUL = true` / `VHHH→YBCS = false`、跨零点 T/D `00:15Z - 32m = 23:43Z`、CSV UTF-8 BOM 与 RFC 4180 转义、及 `.fpl`/`.pln` 解析全部断言通过。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据被跟踪。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 更新，机长可在 `my-efb.vercel.app` 验收 SimBrief 折叠放行简报、T/D 与极区提醒、PWA 热更新横幅、生涯概览/CSV 导出及宵禁运行标签。

## [P11 全站四页核心修复、SSOT 机队统计单源真相与全局 24 小时可控时间选择器完成] 2026-12-19 19:45 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **查验新增样本与升级永久 UX 记忆**：
     - 查验 `samples/` 新增录屏与截图清单：`IMG_0935.PNG`~`IMG_0940.PNG`、`ScreenRecording_12-18-2026 16-45-02_1.MP4`、`录屏2026-12-18 16.13.52.mov`、`ScreenRecording_12-19-2026 20.MP4`、`录屏2026-12-19 18.10.37.mov`。
     - 归档任务指令至 `docs/prompts/P11_four_views_ssot_and_24h_polish.md`，并在 `docs/06_ux_design_principles.md` 追加 **原则 11（SSOT 统计单源真相）、原则 12（可逆防误触预设）、原则 13（全局严格 24 小时航空制）、原则 14（通用化与信息密度分级）**。
  2. **界面 1：修复地图左右边缘拖拽 Bug + 全局严格 24 小时可控时间选择器**：
     - 修正 `GlobalRouteMap.tsx` 的 `clampTransform` 与等比例 `uniformScale` 平移/缩放计算，解决缩放后右侧亚洲/太平洋及左侧美洲边缘被错误截断无法拖入视野的问题，确保任意缩放倍数下边缘平滑可达且 `Reset` 精准复位。
     - 新增通用严格 24 小时组件 `app/src/components/UtcDatetimePicker.tsx`（日历日期胶囊 + 独立 `00–23` 时 / `00–59` 分 / 可选 `00–59` 秒步进框，支持键盘直输、`±1` 按钮单步跨日进位与 `130ms` 节流非被动滚轮防跳格且 `preventDefault()`），全面替换 `HeaderBar.tsx`（Sim Clock 校准含秒）、`DispatchView.tsx`（ETA/ATD/ATA）、`DispatchModal.tsx`（ETD）与 `LogbookView.tsx`（手动补录 ATD/ATA）中的全部原生 `datetime-local`，全站零 `AM/PM`。
  3. **界面 2：航线蓝图库「新增航线」接入 SimBrief 与本地文件解析**（`RoutesView.tsx`）：
     - 在新增航线弹窗顶部复用 `FlightPlanDropzone`，解析后自动填充起降 ICAO、自动匹配城市与所属大区、去程航班号并智能建议对称回程航班号（如 `CX147 → CX146`）、大圆距离（NM）、基于 SimBrief ETE 换算的航时区间与备注。
  4. **界面 3：SSOT 机队统计自动恢复 + 安全可逆航司预设 + 极简选机卡片**：
     - 新增 `app/src/utils/fleetReconcile.ts`，实现 `reconcileFleetFromLogs`（以 `Logbook` 中 `crewRole !== 'DEADHEAD'` 为唯一真相动态推导总工时、架次、`lastFlightNumber` 与 `lastFlownAt`，并在 `storageService.ts` 加载/导入、日志增删改及预设操作后自动同步，自动找回历史工时）与互斥 4 态分类函数 `getAircraftOperationalStatus`（严格保证 `执飞中 + 外站过站 + 计划待飞 + 驻港无计划 === 机队总数`）。
     - 彻底简化 `AirlineHubModal.tsx`：移除混淆的全局导入模式切换；上半区专注基础配置与 SimBrief ID（`保存基础配置`）；下半区按单家航司智能显示 `+ 导入此航司` 或 `已加载` + `移除此航司预设`（仅移除空闲飞机与航线，绝不删日志或清零统计）；高危重置沉底收折。
     - 重构 `FleetView.tsx`：移除硬编码 A35K/A359 双卡片及所有个人化文案（`★主力`/`机长常用`/`B-LXS` 特殊置顶），顶部新增「从飞行日志同步统计」与动态 Top 执飞机型工时分布；新增按航司筛选、动态机型筛选、4 互斥状态筛选及最近执飞最新/最早排序；卡片极简仅展示 5 项核心信息 + `查看执飞日志` / `指派执飞`。
  5. **界面 4：历史飞行日志视觉分级 + 折叠详情 + 多维筛选排序**（`LogbookView.tsx`）：
     - 重构日志卡片：顶行紧凑元数据（含航司徽章）→ 中间大号高亮 24h `ATD`/`ATA`（UTC + 当地 24h）与最醒目大号飞行时长 → 底部默认折叠「查看航路与备注」（含 `ALTN`、完整航路、复制与备注）及紧凑编辑/删除。
     - `FlightLogEntry` 新增可选 `archivedAt` 与 `airlineIcao`；筛选栏新增按航司与按起降机场筛选；排序新增模拟起降时间（最新/最早）与归档记录时间（最新/最早）；从机队跳转至单机日志时，顶部展示专属统计横幅。
- **14 条 UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 1440px & 390px 逐项核验）**：
  - ✅ #1–#4 行动优先、无重复占位、三端即时同步、ETA/ATA 物理分区清晰：均维持通过。
  - ✅ #5–#7 手机字号克制、航路只读按需编辑、防误触隔离：全面移除粗暴全局 `16px`，`UtcDatetimePicker` 兼顾移动端紧凑不放大与桌面端单步精准控制，高危重置与回退均沉底配二次确认。
  - ✅ #8–#10 Sim Clock 一致、无断词单语、安全区防遮挡：`HeaderBar`/`DispatchView`/`GlobalRouteMap`/`RoutesView`/`LogbookView` 全域一致，城市/时区 `whitespace-nowrap`。
  - ✅ #11–#14 SSOT 单源真相、可逆航司预设、严格 24h 航空制、通用化与信息密度分级：`reconcileFleetFromLogs` 自动恢复工时、单航司安全导入/移除、全站 0 个 `datetime-local` 与 0 处 AM/PM、全站 0 处个人化硬编码文案、机队与日志卡片重型文本默认折叠。
- **新增/修改文件列表**：
  - `docs/06_ux_design_principles.md`, `docs/prompts/P11_four_views_ssot_and_24h_polish.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/components/UtcDatetimePicker.tsx`, `app/src/utils/fleetReconcile.ts`
  - `app/src/types/efb.ts`, `app/src/utils/timeUtils.ts`, `app/src/data/seedData.ts`, `app/src/data/airlinePresets.ts`, `app/src/services/storageService.ts`
  - `app/src/components/GlobalRouteMap.tsx`, `app/src/components/HeaderBar.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/DispatchModal.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/components/FleetView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 单测验证 `reconcileFleetFromLogs` 成功从日志恢复缺失的 `B-LXS`/`B-LXL` 共 `2192m`（`36h 32m`）工时并正确排除 `DEADHEAD`；4 态互斥计数求和严格等于 `49`；`VHHHYBCS01.fpl` / `VHHHYBCS_M24_16Dec26.pln` / `VHHHCYUL_M24_17Dec26.pln` 解析无回退。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据被跟踪；代码检索确认零 `datetime-local` 与零个人化硬编码。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 更新，机长可在 `my-efb.vercel.app` 验收全站四页升级及自动恢复的 `B-LXS`/`B-LXL` 累计工时。

## [P10 永久 UX 记忆建立、手机展开页行动优先重构与字号排版精修完成] 2026-12-18 17:06 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. **建立永久 UX 记忆与自检门禁**：归档本轮任务至 `docs/prompts/P10_mobile_hierarchy_typography_and_ux_memory.md`，新建 `docs/06_ux_design_principles.md`（沉淀 10 条实战设计铁律），并更新 `AGENT.md` 将其纳入开工前必读顺序与提交前强制 UX 铁律自检门禁。
  2. **重构主界面展开页行动优先（Action-First）信息层级**（`DispatchView.tsx`）：
     - 严格按「第 1 块：当前活跃航段操作（实时 ETA + `-15m/-5m/+5m/+15m` / 过站时长 / 换机 / 航路 / 备注）→ 第 2 块：落地确认与归档（或推出起飞）→ 第 3 块：默认折叠的单行前序已完成航段条（如 `▸ 已完成去程：CX837 VHHH→CYUL · B-LXS · 14h 17m`）」三段排序，展开零滚动直达高频操作。
     - 彻底移除与顶部 Hero 卡重复的活跃航段概览卡，并将易误触的「回退上一步」从顶部标题栏移至操作面板底部的静默次级行（与 `AIRAC` 并排、保留二次确认）。
  3. **精细化手机端表单与字号排版**（`index.css`、`DispatchView.tsx`）：
     - 移除 `index.css` 中 `< 640px` 全局强制 `input/textarea/select` 为 `16px !important` 的粗暴规则。
     - 新增 `AviationDatetimePill` 组件：以 `h-[38px]`、`13px` 等宽胶囊展示 `18 DEC 2026 · 13:09Z` + 日历小图标，上方覆盖透明 `text-[16px]` 原生 `<input type="datetime-local">` 交互层（iOS 丝滑唤起原生滚轮且不放大页面，桌面端调用 `showPicker()` 弹出选择器）。
     - 下拉框（注册号 / 执飞角色）改为 `font-sans text-[14px] h-9 px-3`；长航路字符串升级为「`12px` 紧凑只读 token 块 + `复制`/`编辑` 按需切换 `<textarea>`」；备注改为紧凑 `font-sans rows={2} leading-snug`。
  4. **细节瑕疵与跨页一致性修补**：
     - 封装 `AirportLocalInline`，对所有城市名括注（如 `（蒙特利尔）`）与时区偏移（如 `(UTC-5)`）统一加 `whitespace-nowrap` 彻底杜绝拆行。
     - `zh-CN.ts` / `en.ts` 将首页地图标题统一为单语洁癖（中文纯中文 `全球航线统计地图`，英文纯英文 `Flight Map Overview`）。
     - 修补 `pilot_walkthrough_p09.md` 中 3 项低风险一致性 Bug：`RoutesView.tsx` 目的站当地时钟接入 `Sim Clock` 且新增自定义航线后前缀复位跟随 `profile.callsignPrefix`；`LogbookView.tsx` 手动补录默认 `ATD/ATA` 跟随 `Sim Clock` 并补齐残留硬编码中文的双语词典键。
- **UX 铁律自检结论（对照 `docs/06_ux_design_principles.md` 10 条逐项核验，1440px & 390px）**：
  - ✅ #1 行动优先 & #2 无重复占位：展开即见实时 ETA/过站操作，无重复活跃概览卡，已完成去程折叠于底部。
  - ✅ #3 三端同步 & #4 边界清晰：修改 ETA/ATD/机号/角色/航路均即时联动 Hero（1.2s 暖红脉冲）、地图进度与防抖云同步，ATA 与 ETA 物理分区清晰。
  - ✅ #5 手机端字号克制 & #6 航路只读按需编辑：已移除全局 `16px !important`，日期采用 `13px` 胶囊 + 透明 `16px` 交互层，航路默认 `12px` 只读不裁切。
  - ✅ #7 防误触隔离 & #8 Sim Clock 一致 & #9 无断词单语 & #10 安全区防遮挡：`回退上一步` 沉底静默、`RoutesView`/`LogbookView`/`HeaderBar` 全域跟随 `Sim Clock`、城市/时区 `whitespace-nowrap`、地图标题纯单语、Toast 避开底部 Tab 栏。
- **新增/修改文件列表**：
  - `docs/06_ux_design_principles.md`, `AGENT.md`, `docs/prompts/P10_mobile_hierarchy_typography_and_ux_memory.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/index.css`, `app/src/components/DispatchView.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/LogbookView.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 复测 `VHHHYBCS01.fpl`（42 点）、`VHHHYBCS_M24_16Dec26.pln`（40 航点）、`VHHHCYUL_M24_17Dec26.pln`（10 跨洋坐标点）与 Sim Clock `2x`/暂停/跨零点数学全部断言通过。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据被跟踪。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 更新，机长可在 iPhone 与电脑端实机验收手机端展开页层级、日期胶囊与按需编辑航路体验。

## [P09 巡航态实时 ETA/ATD 调整、主界面展开面板减法重构与机长代入式自查完成] 2026-12-18 16:48 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 归档本轮任务指令至 `docs/prompts/P09_inflight_eta_and_pilot_ux_audit.md`，建立“15 小时跨洋长途机长”真实操作视角，集中打磨主界面闭环，不对 `Routes` / `Fleet` / `Logbook` 做未授权大改。
  2. 补齐巡航态**实时 `ETA (UTC)` 调整**与**轻量 `ATD (UTC)` 修正**（`DispatchView.tsx`、`App.tsx`、`GlobalRouteMap.tsx`）：
     - 在 `OUTBOUND` / `INBOUND` 展开面板顶部提供 `实时预计到达 ETA (UTC)` 编辑框、目的站当地时刻实时预览与 **`-15m` / `-5m` / `+5m` / `+15m`** 4 个快捷微调按钮；同时在旁侧提供可折叠的 `修正 ATD` 入口（含 `NOW (SIM UTC)`）。
     - 全链路即时联动：修改 `ETA` / `ATD` 后立即刷新 Hero 缩略栏（并在 Hero 的 `ETA` / `ATD` 胶囊上触发约 `1.2s` 柔和暖红/玫瑰红过渡脉冲）、重算剩余时长/已飞时长/进度条 %、实时更新 `GlobalRouteMap` 已飞/待飞切分点与动态飞机位置，并触发既有 Supabase 防抖云同步。
     - 修复 `handleDepartOutbound` / `handleDepartInbound` 推出晚点时未按原计划飞行时长顺延 `etaUtc` 的断层，以及去程航段同样支持实时换机与落地按最终注册号归档。
  3. 主界面展开面板“做减法”与两区块重构（`DispatchView.tsx`、`zh-CN.ts`、`en.ts`）：
     - 明确拆分为 **区块 A（巡航中动态调整）** 与 **区块 B（落地确认与归档）**；区块 B 明确提示仅点击确认落地才写入日志与工时，修正 `ATA` 默认预填跟随最新 `ETA`（除非用户手动改过 `ATA`），并提供 `NOW (SIM UTC)` / `填入当前 ETA` / `现实 UTC` 按钮。
     - 巡航态将 SimBrief / `.fpl` / `.pln` 导入器收折为一行切换按钮（`SCHEDULED` / `TURNAROUND` 保持直接展开）；消除活跃航段 `ROUTE STRING` 重复展示两遍，航路与备注 `<textarea>` 扩容至 `rows={3}` + `leading-relaxed` 并内置「复制航路」按钮；将 `AIRAC` 降级为静默次级字段；Hero 橙色主按钮在展开态切换为 `跳至落地确认` 并平滑滚动至区块 B。
  4. 机长代入式全流程自查与轻量修补：
     - 顺手修复 `HeaderBar.tsx` 机场时钟搜索列表未读取 `Sim Clock`、以及移动端 Toast 被底部导航栏遮挡（调整为 `bottom-20 md:bottom-5`）与窄屏日期输入框宽度问题。
     - 将 `Routes` / `Fleet` / `Logbook` 走查发现的 6 条真实摩擦点精炼记录至 `docs/feedback/pilot_walkthrough_p09.md` 供后续决策。
- **新增/修改文件列表**：
  - `docs/prompts/P09_inflight_eta_and_pilot_ux_audit.md`, `docs/feedback/pilot_walkthrough_p09.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/components/DispatchView.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/components/HeaderBar.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 复测 `VHHHYBCS01.fpl`、`VHHHYBCS_M24_16Dec26.pln`、`VHHHCYUL_M24_17Dec26.pln`、SimBrief JSON 与跨零点 `ETA`/`ATD` 进度计算全部断言通过。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据被跟踪。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 更新，机长可在 `my-efb.vercel.app` 实机验收巡航实时改 `ETA`/`ATD` 与全新两区块展开面板；后续可按 `docs/feedback/pilot_walkthrough_p09.md` 决定次级页面迭代优先级。

## [P08 返程换机实时联动、精简顶栏与动态进度地图 V3 完成] 2026-12-18 15:48 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 查验 `samples/` 新增录屏 `samples/录屏2026-12-18 14.51.10.mov`，归档任务指令至 `docs/prompts/P08_active_reg_sync_and_live_map_v3.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-006`。
  2. 修复返程换机后 Hero 顶栏机号不更新 Bug 并增加平缓视觉反馈（`DispatchView.tsx`、`App.tsx`、`HeaderBar.tsx`）：
     - 新增 `handleUpdateActiveLeg` 即时持久化活跃航段修改（不触碰已归档日志与机队工时），确保 `INBOUND` / `TURNAROUND` 切换返程注册号、执飞角色或导入新飞行计划后 Hero 顶栏机号徽章与机队活跃状态即时同步。
     - 活跃航段注册号或关键参数变更时，Hero 顶栏机号徽章触发约 `1.2s` 的平缓柔和暖红/玫瑰红过渡高亮动画后再平滑恢复常态；最终落地归档 `Logbook` 与更新 `Fleet` 工时/停场位置严格以落地时刻最终生效的注册号为准。
  3. 移除顶栏全局固定的 `AIRAC 2612` 徽章（`HeaderBar.tsx`），保留单次签派与历史日志中的独立 `airacCycle` 字段。
  4. 零 AIRAC 库的真实航点轨迹提取（`efb.ts`、`flightPlanParser.ts`、`simbriefService.ts`、`DispatchModal.tsx`、`LogbookView.tsx`）：
     - 新增可选轻量字段 `trackPoints?: [number, number][]` 与通用 `decimateTrackPoints(..., 48)` 抽稀器（3 位小数压缩，单条 `< 1.5 KB`）。
     - 支持 SimBrief JSON（`origin` + `navlog.fix` + `destination`）、`.fpl` 航点坐标行、以及 `.pln` `<WorldPosition>` DMS 坐标提取；无坐标或旧版数据自动平滑回退至三维球面大圆线，部分坐标 `.pln`（如仅含跨洋经纬度点的 `VHHHCYUL_M24_17Dec26.pln`）在地图渲染时自动锚定起降机场。
  5. 首页全球地图升级 V3 三层视觉语法（`GlobalRouteMap.tsx`、`zh-CN.ts`、`en.ts`）：
     - **Layer 1（历史已飞）**：统一 `#38BDF8` 航电青蓝，按有向起降对（`A → B` vs `B → A`）施加右手法则三维球面横向微偏形成双车道（兼容跨北极与跨国际日期变更线），用 3 档线宽/透明度（1 次 / 2–4 次 / 5 次+）表达执飞频次。
     - **Layer 2（当前执飞分段）**：优先沿真实 `trackPoints`（无则走定向微偏大圆），按 `Sim Clock` 进度拆分为已飞段（翡翠绿 `#10B981` 实线）与待飞段（琥珀/浅白柔和虚线）。
     - **Layer 3（动态飞机与外站呼吸圈）**：按局部投影屏幕切线自动对齐航向（含跨地图边缘防跳变兜底）绘制带脉冲光环的飞机 SVG 图标与 `航班号 · XX%` 标签；`TURNAROUND` 停靠机场点位展示柔和琥珀色呼吸圈；同步更新中英文地图底部图例。
- **新增/修改文件列表**：
  - `docs/prompts/P08_active_reg_sync_and_live_map_v3.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/types/efb.ts`, `app/src/utils/flightPlanParser.ts`, `app/src/services/simbriefService.ts`
  - `app/src/components/HeaderBar.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/DispatchModal.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - 复测 `VHHHYBCS01.fpl`（提取 42 点 `trackPoints`，序列化仅 `691 B`）、`VHHHYBCS_M24_16Dec26.pln`（无坐标平滑回退）、`VHHHCYUL_M24_17Dec26.pln`（提取 10 个跨洋经纬度点并在地图自动锚定 `VHHH`/`CYUL`）、MSFS 2020 DMS `<WorldPosition>` 与 SimBrief 65 点 `navlog.fix`（抽稀至 48 点，仅 `633 B`）全部断言通过。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据被跟踪。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 推送至 GitHub 触发 Vercel 更新部署，供机长实机验收返程换机联动、精简顶栏与动态进度地图 V3。

## [P07 游戏内时间锚点引擎、极简首屏状态卡与 SimBrief 在线直连完成] 2026-12-18 14:25 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 查验 `samples/` 新增文件（`IMG_0928~0931.PNG`、`Pasted Graphic.png`、`ScreenRecording_12-18-2026 12-41-31_1.MP4`、`录屏2026-12-18 13.18.02.mov`、`VHHHCYUL_M24_17Dec26.pln`），归档任务指令至 `docs/prompts/P07_sim_clock_minimal_home_and_simbrief_live.md`，追加 `DEC-005` 至 `docs/04_review_and_decisions.md`，并沉淀联机版可选方案备忘 `docs/05_future_simconnect_bridge.md`。
  2. 实现**游戏内时间锚点引擎（Sim Clock Engine）**：在 `PilotProfile`、`timeUtils.ts` 与 `storageService.ts` 中新增 `clockMode`（`SIM` / `REAL`）、`simAnchorUtc`、`realAnchorMs`、`simRate`（`0.5x/1x/2x/4x`）、`simPaused`，顶栏 `HeaderBar.tsx` 清晰标注 `SIM` / `REAL` 并提供点击校准/暂停/恢复/倍速控制面板，所有 `NOW` 快捷按钮默认填入推算的 `SimNow UTC`（同时兼容旧版 `myefb_v2_state` 无损迁移，不改动 Supabase 表结构）。
  3. 重构首页**一屏极简 Hero 状态卡**（`DispatchView.tsx`）：顶部 4 KPI 压缩为一行极简摘要条；Hero 卡片采用渐进式披露，执飞中直观展示基于 Sim Clock 的可视化航程进度条（`ATD → ETA`、已飞/剩余时长）与主操作按钮，将完整航路、备注与撤销按钮折叠至二级展开区。
  4. 修复返程自定义缺陷与支持 `crewRole`：在 `TURNAROUND` / `INBOUND` 面板补齐 `FlightPlanDropzone` 与**单独更换返程执飞注册号**；新增 `crewRole`（`PIC` 主驾计入工时 / `DEADHEAD` 乘机备用仅归档不虚增工时）；`DispatchModal.tsx` 增加长途推荐单程提示，并在已落地单程任务提供「安排次日续飞返程」一键按钮。
  5. 免费接入 SimBrief 在线 OFP 拉取（`app/src/services/simbriefService.ts`）：调用无 API Key 公开接口 `xml.fetcher.php`，在新建签派、返程准备、日志补录中支持输入 Pilot ID/用户名一键拉取最新计划并保存 `simbriefUsername`，保留 `.fpl`/`.pln` 拖拽兜底。
- **新增/修改文件列表**：
  - `docs/prompts/P07_sim_clock_minimal_home_and_simbrief_live.md`, `docs/04_review_and_decisions.md`, `docs/05_future_simconnect_bridge.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/services/simbriefService.ts`, `app/src/types/efb.ts`, `app/src/data/airlinePresets.ts`, `app/src/utils/timeUtils.ts`, `app/src/utils/flightPlanParser.ts`, `app/src/services/storageService.ts`
  - `app/src/components/HeaderBar.tsx`, `app/src/components/AirlineHubModal.tsx`, `app/src/components/FlightPlanDropzone.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/DispatchModal.tsx`, `app/src/components/LogbookView.tsx`, `app/src/App.tsx`
- **校验与安全检查结果**：
  - 复测 `VHHHYBCS01.fpl`、`VHHHYBCS_M24_16Dec26.pln` 与 `VHHHCYUL_M24_17Dec26.pln`（54 个航路点）解析器断言全部通过。
  - SimBrief 公开 API 实测返回 `HTTP/2 200` 与 `access-control-allow-origin: *` 跨域支持。
  - `git grep` 安全检索确认零真实 Supabase URL/Key 或个人 SimBrief 凭据进入源码。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 更新部署，机长可在手机与电脑端验收 Sim Clock、极简首屏状态卡、返程换机与 SimBrief 在线拉取。

## [P06 移动端顶栏修复与高 ROI 飞友体验优化完成] 2026-12-17 22:45 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 归档任务指令至 `docs/prompts/P06_mobile_header_and_high_roi_ux.md`。
  2. 修复 iPhone 窄屏顶栏层叠截断（`HeaderBar.tsx`）：`< 768px` 升级为两行布局（第 1 行精简图标 + `MyEFB` + `shrink-0` 完整基地航司徽章 + 同步圆点 + 菜单按钮；第 2 行全宽 `tabular-nums` 双时钟条），桌面端保持单行不变。
  3. 移动端首屏精简与语言统一：底部 Tab 栏严格按当前 i18n 显示（`签派 / 航线 / 机队 / 日志` vs `Dispatch / Routes / Fleet / Logbook`），主标题瘦身防折行；`GlobalRouteMap.tsx` 在 `< 640px` 将图例移至画布下方防拥挤，并用 `localStorage` 记忆折叠状态（未设置时 `< 768px` 默认折叠）。
  4. 落地 `ux_audit_v2.md` 高 ROI 项：
     - **机队跳转日志（ROI #1）**：`FleetView` 每架飞机卡片新增「查看执飞日志」按钮，直达 `LogbookView` 并按 `aircraftReg` 过滤展示可一键清除的 `机号: B-LXS` 标签。
     - **历史日志编辑（ROI #2）**：`LogbookView` 每条日志新增「编辑」按钮与编辑弹窗，支持修改 `Route String`、`RouteTag`、`ALTN`、`AIRAC` 与备注（锁定起降时间与工时防止累计误差），保存后自动触发防抖云同步。
     - **签派快速复用（ROI #5）**：`DispatchModal` 新增「复用上次同航线航路」按钮与单程模式「交换去/回程」按钮。
     - **Vite 构建分包（ROI #7）**：`app/vite.config.ts` 配置 `manualChunks`，拆分 `airports-db`、`map-vendor` 与 `supabase-vendor`，主包降至 399.46 KB（gzip 109.72 KB）。
- **新增/修改文件列表**：
  - `docs/prompts/P06_mobile_header_and_high_roi_ux.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/vite.config.ts`, `app/src/types/efb.ts`, `app/src/App.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
  - `app/src/components/HeaderBar.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/components/FleetView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/DispatchModal.tsx`
- **校验与安全检查结果**：
  - `git grep` 安全检索确认零真实密钥或项目 URL 被跟踪。
  - 复测 `VHHHYBCS01.fpl` 与 `VHHHYBCS_M24_16Dec26.pln` 解析器断言全部通过。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过，chunk 拆分生效。
- **遗留问题与后续计划**：
  - 已推送至 GitHub 触发 Vercel 自动部署，iPhone PWA 实机即可验收两行顶栏、地图默认折叠与各项高 ROI 功能。

## [Phase 2 UX 打磨与移动端适配完成] 2026-12-17 19:26 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 归档任务指令至 `docs/prompts/P05_ux_polish_and_mobile.md`，并在 `docs/supabase_schema.sql` 末尾补齐 `authenticated` 角色最小权限授权语句（`grant usage on schema public` 与 `grant select, insert, update, delete on table public.efb_snapshots`）。
  2. 修复 `GlobalRouteMap.tsx` 滚轮/触摸与页面滚动冲突：改用原生 `{ passive: false }` `wheel` 监听器，默认「网页滚动优先 / Ctrl+⌘ 缩放」，新增显眼的「解锁/锁定地图缩放」开关，解锁后拦截滚轮并设置 `touch-action: none`。
  3. 打磨 `DispatchView.tsx` 与 `LogbookView.tsx`：新增 `RouteTokenDisplay.tsx` 按 token `inline-block whitespace-nowrap` 排版防止 `Y577` 等航路号断行；执飞卡片底部航路与备注升级为 2 行 `<textarea>`；增加「复制航班号」与「复制航路」按钮；在 `TURNAROUND` / `OUTBOUND` / `INBOUND` 卡片新增实时倒计时（含“已超期 Xh Xm”柔和提示）与安全「回退上一步」撤销功能（`handleRevertStep` 同步撤销工时与日志）。
  4. iPhone / iPad 窄屏专项优化：`HeaderBar.tsx` 在 `< 768px` 切换为精简顶栏（含顶部 `env(safe-area-inset-top)`）+ 固定底部 Tab 导航栏（含 `env(safe-area-inset-bottom)`）+「菜单」侧边抽屉；在 `index.css` 中强制 `< 640px` 视口下所有 `input`/`textarea`/`select` 字号 `>= 16px` 防止 iOS Safari 自动放大。
  5. 以业余长途飞友视角完成全流程 UX 自查并沉淀报告至 `docs/feedback/ux_audit_v2.md`（含体验亮点、摩擦点及按 ROI 排序的 8 条优化建议）。
- **新增/修改文件列表**：
  - `docs/prompts/P05_ux_polish_and_mobile.md`, `docs/feedback/ux_audit_v2.md`, `docs/supabase_schema.sql`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/components/RouteTokenDisplay.tsx`, `app/src/components/GlobalRouteMap.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/HeaderBar.tsx`
  - `app/src/App.tsx`, `app/src/index.css`, `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `git grep` 安全检索确认零真实密钥或项目 URL 被跟踪。
  - 复测 `VHHHYBCS01.fpl` 与 `VHHHYBCS_M24_16Dec26.pln` 解析器断言全部通过。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 可按 `docs/feedback/ux_audit_v2.md` 中的高 ROI 建议（单机跳转日志、日志行内编辑、SimBrief Pilot ID 直连）规划下一阶段迭代，或直接推送 Vercel 上线实测。

## [Phase 2 完成 — Supabase 双模云端同步与 iOS PWA 封装] 2026-12-17 16:33 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 归档脱敏版任务指令至 `docs/prompts/P04_supabase_sync_and_pwa.md`（真实 URL 与密钥仅写入被 `.gitignore` 忽略的 `app/.env.local`），同步更新 `app/.env.example`（兼容读取 `VITE_SUPABASE_ANON_KEY` 或 `VITE_SUPABASE_PUBLISHABLE_KEY`），并沉淀 `docs/supabase_schema.sql`（含 `public.efb_snapshots` 建表、`updated_at` 触发器及 4 条 RLS 策略）。
  2. 安装 `@supabase/supabase-js`，实现 `app/src/services/supabaseClient.ts`、`cloudSyncService.ts` 与 `SyncModal.tsx`：
     - 支持**纯本地游客模式**（无环境变量时自动降级，零报错不白屏）与**云端账号模式**（邮箱+密码注册/登录/退出）。
     - 顶栏增加「云端同步」入口与实时状态指示点（本地离线 / 同步中 / 已同步 / 同步异常）。
     - 实现首次登录防丢冲突检测弹窗（云端覆盖本地 / 本地覆盖云端 / 先导出 JSON 备份）、1.8s 防抖自动推送、切回标签页/恢复联网自动检查拉取，以及中英双语可读错误提示。
  3. 生成真实 PNG PWA 图标集（`apple-touch-icon.png` 180x180、`icon-192.png` 192x192、`icon-512.png` 512x512），完善 `app/index.html` iOS Safari `black-translucent` 与刘海屏安全区配置、`app/public/manifest.json`、纯静态外壳缓存 Service Worker `app/public/sw.js`（严格跳过 Supabase 动态请求）及 `app/vercel.json` SPA 路由配置。
- **新增/修改文件列表**：
  - `docs/prompts/P04_supabase_sync_and_pwa.md`, `docs/supabase_schema.sql`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/.env.example`, `app/vercel.json`, `app/index.html`, `app/package.json`, `app/package-lock.json`
  - `app/public/apple-touch-icon.png`, `app/public/icon-192.png`, `app/public/icon-512.png`, `app/public/manifest.json`, `app/public/sw.js`
  - `app/src/services/supabaseClient.ts`, `app/src/services/cloudSyncService.ts`, `app/src/services/storageService.ts`
  - `app/src/components/SyncModal.tsx`, `app/src/components/HeaderBar.tsx`, `app/src/App.tsx`, `app/src/main.tsx`
  - `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与安全检查结果**：
  - `git grep` 安全检索确认零真实密钥或项目 URL 进入被 Git 跟踪的文件。
  - 复测 `VHHHYBCS01.fpl` 与 `VHHHYBCS_M24_16Dec26.pln` 解析器断言全部通过。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - 待机长在本地 `http://localhost:5173/` 完成注册/登录/跨窗口同步实测后，即可推送 GitHub 并通过 Vercel（Root Directory 设为 `app`）部署上线及在 iOS Safari 添加到主屏幕。

## [Phase 1.5 补充完成 — 首页全球航线统计地图（Flight Map Overview）] 2026-12-17 15:44 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 归档任务指令至 `docs/prompts/P03_home_route_map.md`，并在 `docs/04_review_and_decisions.md` 记录 `DEC-004`（确立“全栈 100% 永久免费、零付费 API”铁律）。
  2. 在 `app/` 安装纯前端开源矢量地图依赖 `d3-geo` + `topojson-client` + `world-atlas`（零 API Key、100% 离线可用），实现 `app/src/components/GlobalRouteMap.tsx`：深海蓝海洋（`#0C2340`）+ 清晰绿色陆地（`#1E5631` / `#348251` 海岸线），支持鼠标滚轮缩放、拖拽/触摸平移及 `+` / `-` / `Reset 全球视角` 快捷控制。
  3. 集成至 `DispatchView` 顶部可折叠主视觉区，附带精简统计条（已点亮机场数、已飞航线数、累计里程 NM、总飞行时长），支持「历史已飞航线（粗细随次数动态增强）」、「执飞/过站中虚线高亮」及「叠加未飞航线库蓝图」图层切换，基于 `d3-geo` 球面大圆插值天然正确切分跨国际日期变更线太平洋航线。
  4. 实现三大跨视图点击联动：点击已飞航线直达 `Logbook` 按起降机场对过滤；点击未飞蓝图直达 `Routes` 定位；点击任意机场圆点弹出「机场态势卡」（当地实时时间 + 起飞/降落次数统计 + 3 个一键跳转按钮），并在 `LogbookView` 与 `RoutesView` 顶部展示可一键清除的筛选标签。
  5. 全量接入 `zh-CN.ts` 与 `en.ts` 双语词典。
- **新增/修改文件列表**：
  - `docs/prompts/P03_home_route_map.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/package.json`, `app/package-lock.json`
  - `app/src/components/GlobalRouteMap.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/LogbookView.tsx`, `app/src/components/RoutesView.tsx`, `app/src/App.tsx`
  - `app/src/types/efb.ts`, `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`
- **校验与构建结果**：
  - 复测 `VHHHYBCS01.fpl` 与 `VHHHYBCS_M24_16Dec26.pln` 解析器断言全部通过。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（gzip 后总包 346.57 KB）。
- **遗留问题与后续计划**：
  - Phase 1.5 全部目标已闭环，下一步进入 **Phase 2（Supabase 云端邮箱登录同步 + PostgreSQL + PWA Service Worker 离线封装与部署）**。

## [Phase 1.5 完成 — MyEFB V2.0 全球化与开源社区版重构] 2026-12-17 14:52 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 归档任务指令至 `docs/prompts/P02_global_v2_refactor.md`，并在 `docs/04_review_and_decisions.md` 记录 `DEC-003`（沿用 MyEFB 命名并升级为全球化开源社区架构）。
  2. 编写一次性清洗脚本 `app/scripts/buildAirports.mjs`，生成精简压缩版全球商业机场数据库 `app/src/data/globalAirports.json`（共 **5,201** 个商业机场，含 ICAO/IATA/经纬度/IANA 时区，确保原 33 组国泰航线与 14 家航司枢纽 100% 覆盖），并在 `timeUtils.ts` 新增 Haversine 大圆距离计算（`calculateGreatCircleNm`）。
  3. 改造 `HeaderBar.tsx`：左侧保持 `UTC / ZULU` 主时钟，右侧升级为可搜索切换的**全球任意机场本地时钟**（按 ICAO/IATA/城市实时搜索，自动适配冬/夏令时与 UTC 偏移）。
  4. 解耦基地与航司：新增 `PilotProfile` 模型与 `app/src/data/airlinePresets.ts`（完整保留国泰 49 架 A350 + 33 组航线，并新增 ANA、汉莎、阿联酋、南航、国航、东航、长荣、星宇、新航、菲航、英航、卡塔尔、澳航共 14 家预设包 + 自定义航司模式），新增 `AirlineHubModal.tsx` 支持「追加合并」而不丢失老用户日志；`storageService.ts` 实现 `myefb_cpa_state_v1` → `myefb_v2_state` 平滑迁移。
  5. 建立可扩展强类型国际化引擎 `app/src/i18n/`：完整实现 `zh-CN` 与 `en` 双语切换（顶栏 `中文 / EN` 一键切换并持久化），并在注册表与类型层预留 `es`、`pt`、`ar`（含 `<html dir="rtl" | "ltr">` 自动切换）。
- **新增/修改文件列表**：
  - `docs/prompts/P02_global_v2_refactor.md`, `docs/04_review_and_decisions.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/scripts/buildAirports.mjs`, `app/src/data/globalAirports.json`, `app/src/data/airportDb.ts`, `app/src/data/airlinePresets.ts`
  - `app/src/i18n/types.ts`, `app/src/i18n/locales/zh-CN.ts`, `app/src/i18n/locales/en.ts`, `app/src/i18n/I18nContext.tsx`
  - `app/src/components/AirlineHubModal.tsx`, `app/src/components/HeaderBar.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/FleetView.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/LogbookView.tsx`
  - `app/src/types/efb.ts`, `app/src/utils/timeUtils.ts`, `app/src/services/storageService.ts`, `app/src/App.tsx`, `app/src/main.tsx`
- **校验与构建结果**：
  - 机场数据库校验：5,201 个商业机场及全部核心枢纽均通过存在性与时区校验。
  - 飞行计划解析器复测：`VHHHYBCS01.fpl` 与 `VHHHYBCS_M24_16Dec26.pln` 断言全部通过。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过（gzip 后主包 290.91 KB）。
- **遗留问题与后续计划**：
  - Phase 1.5 已闭环，下一步可进入 **Phase 2（Supabase 云端邮箱登录同步 + PostgreSQL + PWA Service Worker 离线封装与部署）**。

## [Phase 1 完成 — 过站体验打磨与 .fpl/.pln 飞行计划解析器] 2026-12-17 14:15 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 归档任务指令至 `docs/prompts/P01_phase1_and_fpl_parser.md`。
  2. 基于真实样本 `samples/flps/VHHHYBCS01.fpl` 与 `samples/flps/VHHHYBCS_M24_16Dec26.pln`，完成纯前端飞行计划解析器 `app/src/utils/flightPlanParser.ts` 与可复用拖拽组件 `app/src/components/FlightPlanDropzone.tsx`：自动识别 `CPAxxx`→`CXxxx` 航班号、起降/备降机场（`ADEP`/`ADES`/`ALTN`）、AIRAC 周期、离场跑道与 SID/STAR、压缩生成标准 ICAO 航路字符串及燃油/载重/巡航风备注，并在 **新建签派弹窗** 与 **历史日志手动补录** 中支持一键解析填表与 33 组航线库自动匹配。
  3. 签派与过站看板（`DispatchView.tsx`）新增 `NOW (UTC)` 一键填入当前世界时按钮、跨 UTC 零点倒置校验提示，以及 `TURNAROUND` 状态卡片上的**实时当前已过站时长**动态显示。
  4. 机队中心（`FleetView.tsx`）新增「全部机队 (49) / 活跃执飞 / 外站停靠 / 驻港 VHHH」筛选与「按累计工时降序 / 按注册号排序」切换，核验去程落地更新外站停场、回程落地归位 `VHHH` 并累加单机工时与架次的闭环。
  5. 历史飞行日志（`LogbookView.tsx`）新增备降场 `ALTN` 与可选航路标签（`标准航路`/`延长绕飞`/`备降/改航`/`测试`），支持点击任意航班号快速对比该航班历史上所有不同 AIRAC 版本与航路记录，并提供「复制航路到 SimBrief」按钮。
- **新增/修改文件列表**：
  - `docs/prompts/P01_phase1_and_fpl_parser.md`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
  - `app/src/utils/flightPlanParser.ts`, `app/src/components/FlightPlanDropzone.tsx`
  - `app/src/types/efb.ts`, `app/src/utils/timeUtils.ts`, `app/src/App.tsx`
  - `app/src/components/DispatchModal.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/FleetView.tsx`, `app/src/components/LogbookView.tsx`
- **校验与构建结果**：
  - 使用 Node 断言脚本对 `samples/flps/VHHHYBCS01.fpl` 与 `VHHHYBCS_M24_16Dec26.pln` 进行解析校验，全部断言 100% 通过。
  - `npm --prefix app run build`（`tsc -b && vite build`）零报错通过。
- **遗留问题与后续计划**：
  - Phase 1 已闭环，下一步可进入 **Phase 2（Supabase 云端邮箱登录同步 + PostgreSQL + PWA Service Worker 离线封装与部署）**。

## [Phase 0 完成 — 脚手架、种子数据与四大核心视图] 2026-12-17 13:57 (+08:00)
- **操作者**：执行者（Antigravity）
- **完成功能点**：
  1. 在 `app/` 下初始化 Vite 6 + React 18 + TypeScript + Tailwind CSS 3 + `lucide-react` 现代前端工程，配置 PWA `manifest.json` 与图标。
  2. 实现深色航空仪表盘视觉主题（底色 `#0B0F19`、卡片 `#111827`、国泰翡翠绿 `#006564`、航电青 `#38BDF8`、琥珀黄与雷达绿状态灯），航班号、四字码、注册号、UTC/当地时间与航路字符串全面采用等宽字体，顶栏配备实时 UTC / `VHHH` 双时钟与外站过站呼吸告警条。
  3. 100% 准确写入 49 架国泰 A350（19 架 `A35K` 含主力 `B-LXS` + 30 架 `A359`，初始位置全部为 `VHHH`）与 33 组往返航线（66 个无冲突单程航班，含各目的地 IANA 时区映射）至 `app/src/data/seedData.ts`。
  4. 建立 `app/src/services/storageService.ts` 抽象仓储层（`IEfbDataRepository` + `LocalStorageEfbRepository` + `.env.example` 环境变量占位），为 Phase 2 无缝切换 Supabase 做好隔离，并在顶栏“数据备份”菜单提供**一键导出/导入 JSON 备份**及重置种子数据能力。
  5. 完成四大视图基础闭环（签派与过站看板含 `SCHEDULED → OUTBOUND → TURNAROUND → INBOUND → COMPLETED` 状态机与外站停靠高亮/回程建议登机及 ETD 自动推算；航线库含 6 大区域筛选、搜索、新增航线与一键签派；机队中心含总工时、A35K/A359 对比、外站追踪与新增机型注册号；飞行日志含多版本 AIRAC 航路独立归档、复制与手动补录）。
- **新增/修改文件列表**：
  - `app/package.json`, `app/package-lock.json`, `app/tsconfig*.json`, `app/vite.config.ts`, `app/tailwind.config.js`, `app/postcss.config.js`, `app/index.html`, `app/.env.example`
  - `app/public/manifest.json`, `app/public/efb-icon.svg`
  - `app/src/types/efb.ts`, `app/src/data/seedData.ts`, `app/src/utils/timeUtils.ts`, `app/src/services/storageService.ts`
  - `app/src/components/HeaderBar.tsx`, `app/src/components/DispatchModal.tsx`, `app/src/components/DispatchView.tsx`, `app/src/components/RoutesView.tsx`, `app/src/components/FleetView.tsx`, `app/src/components/LogbookView.tsx`
  - `app/src/App.tsx`, `app/src/main.tsx`, `app/src/index.css`, `app/src/vite-env.d.ts`
  - `.gitignore`, `docs/02_schedule.md`, `docs/03_execution_log.md`, `docs/prompts/HANDOFF.md`
- **启动与构建命令**：
  - 本地开发：`npm --prefix app run dev`（默认运行于 `http://localhost:5173/`）
  - 生产构建：`npm --prefix app run build`（`tsc -b && vite build` 零报错通过）
- **遗留问题与后续计划**：
  - 当前暂无阻塞问题；`samples/` 下的 `.fpl` / `.pln` / OFP 解析及 AIRAC 2612 导航数据提取按计划留待后续阶段迭代。

## [立项初始化] 2026-12-16
- **操作者**：军师（Gemini）
- **内容**：完成 `MyEFB` 项目骨架搭建、Git 规范制定、初始 49 架国泰 A350 机队与 33 组往返航线数据清洗，生成立项文档包与 `P00_bootstrap.md`。
- **下一步**：机长（用户）在 MacBook 就绪后，使用 Antigravity 打开 `MyEFB` 文件夹并执行 `docs/prompts/P00_bootstrap.md`。
