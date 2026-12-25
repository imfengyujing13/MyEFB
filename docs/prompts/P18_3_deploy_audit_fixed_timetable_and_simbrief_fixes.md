# P18.3 — 线上部署审计、移除可见 AIRAC UI、全局航班号排他锁、固定班表时刻、隔夜换机与子层 Airframe 绑定

请先按顺序阅读 AGENT.md、docs/01_data_catalog.md、docs/02_schedule.md、docs/03_execution_log.md、docs/04_review_and_decisions.md、docs/06_ux_design_principles.md 和 docs/prompts/HANDOFF.md。

请将本指令归档为 `docs/prompts/P18_3_deploy_audit_fixed_timetable_and_simbrief_fixes.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-017`（记录：移除实时气象与 AIRAC UI、确诊旧版线上缓存/部署问题、确立固定发车时刻表 + 同运营日航班号全球排他锁 + 隔夜过站换机与回程 SimBrief 载荷直传 + 子层注册号 Airframe 绑定 + Sim Time 回调保护）。

请严格遵守 `docs/06_ux_design_principles.md` 全部 16 条铁律（100% 免费离线、零新增重型 npm 依赖、不改 Supabase 表结构、绝不向 `Logbook` 写入 AI 假记录、严格 24h 制且零时区统一 `UTC+0`、移动端零叠字零 `<select>` 压图标、简洁专业航空微文案），完成以下 9 项任务：

### 0. 首要排查：为什么线上浏览器仍停留在 `81` 架飞机 / P17 界面？
- 依次核查并汇报真实结果：
  1. 执行 `git log -n 6 --oneline --decorate` 与 `git branch -vv` 确认当前 `HEAD` 与 `origin/main` 是否真实包含 `b4ac9f6`（P18.1）与 `2c47e5f`（P18.2），且构建无未提交改动；
  2. 检查 `vite.config.ts` / PWA Service Worker 缓存配置与 `index.html`，确保上线后自动触发 `skipWaiting` / `clientsClaim` 或无强缓存锁死旧 JS 包（若发现旧版 SW 锁死，补充安全清理/更新策略）；
  3. 核查 `storageService.ts` 的 `v5 -> v6` 迁移是否能无损将云端/本地的旧 81 机 CPA 快照升级至 `181` 架并自动触发回写 Supabase（同时顺查 `B-LQG` 是否在国泰 `A359` 清单中，若缺失且经核验无重复则纳入种子库并同步更新计数说明）；
  4. 在应用设置弹窗（`AirlineHubModal` 底部）与桌面/移动端不碍眼的角标位置，注入构建版本号与短 commit SHA（如 `v18.3 · <sha>`，由 Vite `define` 在构建期读取，无敏感信息），便于一眼核验线上真实版本。

### 1. 全面移除可见 `AIRAC` UI 与文案（向下兼容旧备份）
- 扫描 `app/src` 下所有组件与中英文词典（`zh-CN.ts` / `en.ts`）：移除 `DispatchView`、`LogbookView`、`RouteDetailModal`、`FlightPlanDropzone`、`OccDispatchModal`、`AirlineHubModal` 等处的 `AIRAC` 徽章、列、提示语与手动输入框。
- 类型定义（`efb.ts`）中 `airac` 保留为纯可选遗留字段，读取旧版快照或解析器输出时静默忽略而不报错、不渲染。

### 2. 建立「按运营日」的全局航班号排他锁（根治 CX185 人机撞号）
- 在 `scheduleTimetableEngine.ts` 与 `livingFleetEngine.ts` 中建立全局占号集合（覆盖：用户所有未归档任务 `SCHEDULED / OUTBOUND / TURNAROUND / INBOUND` + 当日已归档 `Logbook` 记录 + 其余 AI 已分配航班）：
  - **严格杜绝**：用户执飞/过站 `CX185`（或正在等次日 `CX186`）时，同运营日内任何 AI 飞机严禁再执行 `CX185`；
  - **严格杜绝**：同一运营日/同时段内两架 AI 飞机执飞同一个航班号（多班加密必须使用不同航班号，如 `TIER2_EXTRA` `CX2xxx`）。
- 若 `TURNAROUND` 任务处于外站待返港状态，去程号 `outboundFlightNo` 在其落地所属运营日保持锁定，回程号 `inboundFlightNo` 在其计划返航日也由用户独占（AI 让位）。

### 3. 根治 OCC 滑动时间问题：严格锚定固定班表时刻（过点由 AI 执飞，绝不重推）
- 重构 `occScheduler.ts` 默认 `班表接班` 排班逻辑（及明确区分 `动态定制` 仅用于 `TIER2_EXTRA` 临时加班/B 类拓荒）：
  - **禁止把定期正班 `ETD` 写成 `simNow + 2h` 随点击时间滑动**！每条定期正班在 `scheduleTimetableEngine.ts` 中具有固定的基地/外站当地时间起飞时刻（`fixedLocalEtd`，例如 `CX185` 固定晚间出发、`CX186` 固定下午返回）。
  - **过点即让 AI 飞走**：一旦 `scheduledEtdUtc - 45m < simNowMs`，当日该班次自动视为由 AI 机组按点执飞离港，**绝不再推给机长**；OCC 只展示未来窗口（如 `[simNowMs + 45m, simNowMs + 24h~36h]`，覆盖香港主要 18h 出港波次与深夜洲际波次）内尚未起飞且未被占用的班次。
  - 确保不同 `simNowMs`（如 `22:30` 与次日 `10:30`）打开 OCC 时，看到的是真实不同时间波次的航班组合，绝不会重复把同一条 `CX185` 改个假时间一直塞给用户。
  - 若用户在 `动态定制` 中临时新建一条已存在正班的目的地，自动改用不冲突的 `TIER2_EXTRA`（`CX2xxx`）加班号并标明 `临时加班`，绝不复用 `CX185`。

### 4. 补齐结构化载荷持久化 + 过站回程 `去 SimBrief 配载` 按钮
- 在 `DispatchTask`（`efb.ts`）中新增可选结构化字段：`outboundLoadsheet?: OccLoadsheet`、`inboundLoadsheet?: OccLoadsheet`（向下兼容老任务，无该字段时仅以 `备注` / 合理默认兜底）。
- 接单签派时同时写入去/回程各自的结构化载荷（`paxCount`、`cargoKg`、`costIndex`、`extraFuelMin`、`extraFuelReason`、`corridorHint`）。
- 在 `DispatchView.tsx` 的 `TURNAROUND`（外站过站 `航前准备`）面板中，在 `拉取 OFP` 旁新增显眼的 **`SimBrief 配载`** 按钮，直接调用 `buildSimbriefDispatchUrl`，精确带入回程航班号、起降机场、**当前选定的回程执飞注册号及其子层/父层 Airframe ID**、**回程固定 `ETD` 的 UTC 日期与时分**，以及回程结构化 `PAX / 货重 / CI / 额外油`（单位遵循 `simbriefUnits`）。

### 5. 修复过站默认时长与隔夜换机逻辑（符合真实航司运营）
- 调整 `occScheduler.ts`、`DispatchModal.tsx` 与 `DispatchView.tsx` 的过站默认逻辑：
  1. **短途快返（单程 `≤ 4.5h`）**：默认过站 `90–120m`（同日同机往返）。
  2. **长途洲际单日同机返航**（用户手动选快速过站时）：`150–210m`（`2.5–3.5h`），同机返航。
  3. **长途洲际隔夜休整（默认）**：不再写死粗糙的 `24h`（`1440m`），而是优先对齐 `scheduleTimetableEngine` 中**下一周期的固定回程班次 `ETD`**（通常约 `24h + 2.5~3.5h` ≈ `26.5–28h`，低频周班则为 `48h + 2.5~3.5h`）；在过站快捷时长胶囊中增加 `2.5h / 3h / 次日班期` 等贴合实际的选项。
  4. **隔夜返程默认换机**：当过站时长 `>= 12h`（即跨天隔夜休息）时，去程飞来的原飞机（如 `B-LRC`）只在外站停留约 `2.5–3.5h` 后即交由 AI 机组飞走执行当天的回程班次，**绝不蹲在外站等机长 27 小时**；系统自动为机长的回程 `inboundAircraftReg`（及过站页 `执飞注册号` 默认选项）匹配**次日将执飞抵港该外站、整备后接力执飞该回程的可用新尾号**（下拉框仍保留全部兼容机号供手动覆盖）。

### 6. SimBrief Airframe 升级为「父层机型兜底 + 子层注册号直绑 + 批量导入」
- 重构 `AirlineHubModal.tsx` 中的 `SimBrief Saved Airframe 绑定` 折叠区：
  - **父层机型默认**（兜底用，支持所有实际存在机型含 `B773`、`B744F`）；
  - **子层注册号直绑（优先级最高）**：清晰展示已绑定的子机列表（如 `B-LQA → 1307641_...`、`B-LRJ → ...`），支持搜索/选择任意注册号单条添加/删除/修改，并提供 **「批量粘贴导入」** 文本框（支持 `B-LQA=1307641_xxx` 或 `B-LQA 1307641_xxx` 多行解析校验）。
- 复核 `simbriefService.ts` 的 `拉取 OFP` 自动学习逻辑：从 SimBrief JSON 提取自定义 `Internal ID` 时，**优先写入当前任务/OFP 对应注册号（子层）的 `aircraft.simbriefAirframeId`**，绝不盲目覆盖父层机型；解析优先级严格为 **`子层 reg ID` → `父层 type ID` → `通用 ICAO type`**，并在 `SimBrief` 跳转按钮旁或悬浮提示里显示命中层级（如 `子机模 B-LRC` / `机型 A359` / `通用`）。

### 7. 修复 SimBrief 跳转 URL 缺少 UTC 日期参数（实测核验官方规范）
- 核实 SimBrief 官方 Dispatch URL 的日期参数规范（如 `date` 参数格式 `DDMonYY` 或实际官方支持的字段，确认后写入注释与单测）；
- 在 `buildSimbriefDispatchUrl` 中同时传入**目标 `etdUtc` 对应的精确 UTC 日期与 `deph` / `depm`**（覆盖 `OccDispatchModal`、`FidsBoardModal`、`AircraftDetailModal` 及 `DispatchView` 回程 `SimBrief 配载` 所有跳转入口），确保 `2026-12-22T22:30:00Z` 跳转后 SimBrief 的 `EOBT` 同时对齐日期与时刻，而非落回现实世界当天。

### 8. 加固 `Sim Time` 回调（如 `24 Dec → 23 Dec`）边界保护
- 逐项核查并修复时间倒退边界：
  1. `occScheduler.ts` & `OccDispatchModal.tsx`：当 `simNowMs < lastLogAtaUtc` 时，禁止输出负数“已休息 `-14h`”，改为温和提示 `时钟早于最新日志` 并安全回退合理排班；
  2. `DispatchView.tsx` & `GlobalRouteMap.tsx`：活跃航段 `atdUtc > simNowMs` 时，进度严格钳制为 `0%`、展示 `待起飞`，不出现负时长或负百分比；
  3. `scheduleTimetableEngine.ts`：确认分钟级 LRU 缓存键仅依赖当前 `floor(simNowMs / 60000)`，支持任意前后跳转；
  4. `getPilotLocationState` 与 `livingFleetEngine.ts`：遇到未来时间戳日志（`ataUtc > simNowMs`）时安全过滤锚点，不发生瞬移或 `NaN`。

### 9. 自动化验收脚本 `verify_p18_3.mjs` + 全量回归 + 安全检查与推送
编写并运行 `verify_p18_3.mjs` 验证以下 **7 项铁证**并全量回归。
