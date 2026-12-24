# P18.2 — 时刻表驱动 AI 机队托管、FIDS 离到港大屏与未来航班预约接班

请先按顺序阅读 AGENT.md、docs/01_data_catalog.md、docs/02_schedule.md、docs/03_execution_log.md、docs/04_review_and_decisions.md、docs/06_ux_design_principles.md 和 docs/prompts/HANDOFF.md。

请将本指令归档为 `docs/prompts/P18_2_ai_timetable_hosting_and_crew_bidding.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-016`（确立“时刻表优先的确定性 AI 机队托管 + 基地波次与定检备机 + 机长未来航班预约接班锁 + 离到港 FIDS 大屏”架构），随后严格遵守 `docs/06_ux_design_principles.md` 全部 16 条铁律（100% 免费离线、零新增 npm 依赖、不改 Supabase 表结构、绝不向 `Logbook` 写入 AI 假记录、严格 24h 制且零时区统一 `UTC+0`、移动端零叠字零 `<select>` 压图标、简洁专业航空微文案、适配 1440px 桌面端与 390px iPhone 竖屏），完整实现以下 6 项开发任务：

### 1. 构建「时刻表驱动 + 尾号指派」托管引擎（新建 `app/src/utils/scheduleTimetableEngine.ts`）
打造纯前端、跨设备完全一致、带分钟级缓存的周时刻表与尾号分配引擎（滚动计算窗口 `[simNowMs - 48h, simNowMs + 72h]`，键控缓存避免重渲染卡顿）：
- **航线覆盖池（保证内置基地航线全周期覆盖，但不污染个人航线簿）**：
  - 优先纳入用户 `routes` 中属于当前 `airline` / `homeBaseIcao` 的全部航线（标记 `inRouteBook: true`）。
  - 在 `CAREER` 模式下（如用户使用 P17 清理过未飞预设），自动从 `airlinePresets.ts` 对应航司的内置核心航线库补齐尚未存在于 `routes` 的基地航线（标记 `inRouteBook: false`，**绝不写入用户 `routes` 或云端**），同时为全货机（`isCargoAircraftType`）补充一组合规的 `TIER4_CARGO`（`CX0xx`）基地货运骨干航线池（涵盖欧美亚主要工业与货运枢纽，经 `flightNumberGuard` 校验零黑名单冲突），使 181 架（161 客 + 20 货）机队各司其职且内置核心航线周内覆盖率达到 100%。
  - `FREELANCE` 模式下绕开航司固定预设，围绕用户当前/选定枢纽与 `routes` 优雅降级运行。
- **真实基地波次（Hub Waves）与周频次**：
  - 短途区域（`≤ 4.5h`，`A21N / A333 / B773`）：按基地当地时间安排早/午/晚出港波次（`07:30–21:30 LT`），每条航线每日 1–2 班往返；
  - 中程/澳新（`4.5–9h`，`A333 / A359 / B77W`）：上午或深夜出港波次，每日 1 班或高频率周班；
  - 远程/超远程（`> 9h`，`A359 / A35K / B77W`）：经典深夜出港主波次（`22:30–02:30 LT`）与少量日间波次（`10:00–13:30 LT`），依据航线等级排布每日或每周 3–7 班（确保每条内置基地航线在一周内均至少有确定性班次）；
  - 全货机（`B748F / B744F`）：独立货运波次，严格分配 `TIER4_CARGO`（`CX0xx` 补零号段）。
  - 同一航线的往返航班严格使用其已锁定的 `outboundFlightNo / inboundFlightNo`（若存在多日班次加密且无冲突需求，错开日期复用或按 `TIER2_EXTRA` 区分，避免同一时刻出现同号两机重飞）。
- **尾号指派、定检备机与用户最高权威（防撞、防瞬移）**：
  - 使用确定性哈希轮换预留约 **5%–8%** 机队作为周期性定检备机（`readyReason: 'MAINT'`，如 `B773`/`A333` 等每周轮换，绝不永久停飞；保持 4 态互斥总计数与既有架构兼容，展示时标出精简 `维护` 微标且允许机长手动接管）。
  - 尾号分配严格匹配客/货属性（`isCargoAircraftType`）与航程上限（`getAircraftMaxEteMinutes`，`B773` 严禁派发超远程跨极线、`A21N` 严禁派发洲际线），且单机在时间轴上零重叠。
  - **预约接班锁（`scheduledSlotId`）**：为每个往返/单程班次生成确定性唯一 `slotId`（如 `${airline}:${origin}:${dest}:${flightNo}:${scheduledEtdBucket}`）。在 `DispatchTask` 新增纯可选字段 `scheduledSlotId?: string`（及可选 `plannedHandoverNote?: string`）：
    - 一旦用户 `tasks` 中存在引用某 `slotId` 的未归档任务（无论 `SCHEDULED / OUTBOUND / TURNAROUND / INBOUND`），该班次在时刻表上强制标为 **`USER_CLAIMED` / `USER_OPERATING`**，AI 自动让位不执飞该班，并将目标尾号优先锁定予机长交接；
    - 用户取消/删除该 `SCHEDULED` 任务后，`slotId` 锁自动解除，班次无缝回归 AI 托管；
    - 用户刚刚落地的外站飞机仍遵守 `2.5h` 整备冷却期，首程必须从外站返港，绝不瞬移。
- **与 `livingFleetEngine.ts` 无缝合流**：
  - 保持 `computeLivingFleetSnapshot` 既有导出签名与全部返回字段向后兼容，内部优先消费 `scheduleTimetableEngine.ts` 的实时班次状态与尾号分配（未被时刻表占用的富余机动飞机保持平滑待命/机动补位），同时为每架飞机追加 **`upcomingFlights`**（未来 `24–48h` 的 `2–4` 条已排定航段，含 `slotId`、`flightNumber`、`originIcao`、`destIcao`、`etdUtc`、`etaUtc`、`isClaimedByUser`、`prevLegSummary`）。

### 2. 打通「AI 托管 ↔ 申请任务」双向闭环（`occScheduler.ts` & `OccDispatchModal.tsx` & `App.tsx`）
- **核查并发任务安全性（`App.tsx` & `DispatchView.tsx`）**：
  - 检查并确保：当用户当前已有 1 条 `OUTBOUND` / `TURNAROUND` / `INBOUND` 活跃任务时，认领未来班次创建的 `SCHEDULED` 任务能够安全并存进 `tasks` 列表（**绝不覆盖或破坏正在飞行的活跃任务**），在 `DispatchView` 看板清晰区分当前执飞主卡与待执行预约队列，并支持一键取消预约（释放 `scheduledSlotId` 锁回 AI 托管）。
- **OCC 排班新增双模式切页（`OccDispatchModal.tsx` & `occScheduler.ts`）**：
  - 在 `OccDispatchModal` 顶部（当 `livingFleetEnabled` 为 `true` 时默认选中）提供紧凑双模式开关：**`班表接班`** | **`动态定制`**（`livingFleetEnabled` 为 `false` 时自动落回 `动态定制`）。
  - **`班表接班` 引擎逻辑**：
    - 从 `scheduleTimetableEngine` 抽取未来 `0–48h` 内尚未被用户认领的真实托管班次，结合机长当前/预计位置（`getPilotLocationState`，支持一键切回基地 `VHHH`）、机长资质（`PAX / CARGO / ALL` 与 `typeRatings`，保留 `临时全机型放开`）、6 档时长（`Flight / Block`）、大区与 `客/货` 筛选，输出 4–6 条真实排班选项，并支持 `换一批` 浏览更多窗口。
    - 按真实衔接度智能标注状态徽章：
      - **`即时可飞`**（尾号已 `IDLE_READY` 在出发站）；
      - **`AI 抵港接班`**（例：前序 `B-LXS ← CX212 (05:10Z 抵)` → 整备后 `07:30Z` 交由你飞）；
      - **`未来预排`**（例如 `14h 后起飞 · 预留 SimBrief`）。
    - **严守原则 16（手机 390px 极简紧凑卡）**：收起态仅展示航线 + 航班号 + 城市/距离/航时 + 单枚状态徽章 + 1 行精简交接摘要（如 `B-LXS · ETD 22 DEC 08:15Z · 接自 CX212`）+ `接班签派 / SimBrief / ▾ 详情`；完整前序链条、载荷单（PAX/Cargo/CI/Extra Fuel）、走廊建议、执勤模式切换（`PIC↔PIC / DH→PIC / PIC→DH / 单程`）全部收折进 `▾ 详情`。
    - 点击 **`接班签派`**：直接写入带 `scheduledSlotId` 与推算 `ETD/ETA` 的 `SCHEDULED` 任务并锁住该 AI 班次；若该班次为往返且用户选择 `PIC↔PIC`，自动锁定对应去/回程关联；若为未收入航线簿的基地航线，保留可选 `存入航线簿` 复选框。
  - **`动态定制`**：完整保留既有 P13B–P17 的 A 类加密、B 类开拓、第五航权、目的地级别与盲盒探索能力。

### 3. 新建基地「离到港大屏 / FIDS」（新建 `app/src/components/FidsBoardModal.tsx`）
- **克制入口**：在 `DispatchView.tsx` 顶栏操作区（`OCC 排班` 旁，保持底部严格 4 Tab）新增紧凑按钮 **`离到港`** / **`FIDS`**（当 `livingFleetEnabled` 为 `false` 时隐藏）。
- **专业机场航显体验（响应式双形态）**：
  - 顶栏支持切换机场（默认 `homeBaseIcao`，若机长当前位于外站可 1 键切到当前外站）+ **`离港 DEP` | `到港 ARR`** + 时间窗（`6h / 24h`）+ 客货筛选（`全部 / 客机 / 货机`）+ 搜索（航班号/ICAO/机号）。
  - **桌面 1440px**：清爽等宽数字表格（`时刻 UTC/LT | 航班号 | 航线 | 机型/机号 | 状态 | 执飞 | 操作`）；
  - **iPhone 390px**：紧凑双行航显卡片，严禁横向滚动挤成乱码，零重叠。
  - **双向交互**：
    - 状态清晰区分：`执飞中`、`预计抵港`、`过站整备`、`计划待飞`、`机长接班`、`我的执飞`；
    - 尚未起飞且未被认领的离港班次提供 **`接班`** 按钮（点击直锁 `scheduledSlotId` 创建 `SCHEDULED` 预约任务，或跳进确认后预填 SimBrief）；到港班次若对应后续续飞出港，可点击查看/预约下一程；点击任意注册号直达 `AircraftDetailModal`。

### 4. 「机身档案」联动后续排班预约（`AircraftDetailModal.tsx`）
- 在 `AircraftDetailModal.tsx` 的实时局部 2D 地图与历史交接时间轴之间，新增紧凑的 **`后续班表（未来 24–48h）`** 区块（展示该机 `upcomingFlights` 前 2–4 段）：
  - 每行显示：`24h ETD→ETA (UTC)`、航班号、起降对、状态（`AI 托管` / `已预约`）与 **`接班`** 按钮（若已被你预约则显示 `已接班`）；点击即可直接锁单签派该架飞机的未来航班（或切入 `DispatchModal` 确认），真正实现“看中某架飞机 → 预约它落地后的下一班”。

### 5. `FleetView.tsx` 轻微配合
- 在状态微标中柔和区分 `IDLE_READY` 内的 **`定检维护`（`MAINT`）** 子标（保持既有 4 态互斥总数不变，仅在卡片/筛选提示里呈现 `待命` 含 `维护` 数量，且允许机长手动接管调配）。

### 6. 全面自动化校验、16 条 UX 铁律自检、文档同步与 Git 推送
- 全部新增/调整微文案完整同步至 `zh-CN.ts` 与 `en.ts`（简洁专业航空术语，零说明书长句，严格 24h 制与 `UTC+0`）。
- 编写并运行 `verify_p18_2.mjs`，强制验证以下 **6 项铁证**：
  1. **内置航线 100% 周期覆盖**：验证国泰 36 组内置核心客运航线在周时刻表（7 天）内覆盖率严格为 **36/36（100%）**，即使模拟用户清空了个人 `routes`（`routes = []`）在 `CAREER` 模式下仍能覆盖 36/36 且不污染 `routes`；
  2. **181 机分工与无重叠/零瞬移**：验证全 181 架飞机在滚动窗口内无单机时间重叠、定检备机比例落在合理区间（约 `5%–8%`）、`B773` 无超远程航段、`B744F/B748F` 仅执行 `TIER4_CARGO CX0xx` 货运波次、全部排定航班 0 跨站黑名单冲突与 0 奇偶违例；
  3. **预约接班锁双向闭环**：模拟用户当前正在执飞 `OUTBOUND` 时认领一班 `+14h` 后的 `SCHEDULED` 托管航班（含 `scheduledSlotId`）：断言活跃任务不被覆盖、时刻表与 FIDS 将该班标记为 `USER_CLAIMED` 且 AI 不再重复执飞、取消该 `SCHEDULED` 预约后班次自动恢复为 AI 托管；
  4. **OCC 班表接班 + 外站/资质联动**：验证 `班表接班` 模式下可返回「即时可飞 / AI 抵港接班 / 未来预排」三类班次，外站模式能返回外站出发接班，且 `PAX`/`CARGO` 与 `typeRatings` 筛选严格生效；
  5. **FIDS 大屏数据完整性与性能**：验证 `VHHH` 离/到港均非空且按时间升序，181 机冷算耗时与缓存命中耗时记录在案；
  6. **全量历史回归**：重跑 `verify_p18_1.mjs`、`verify_p17.mjs`、`verify_p16_1.mjs`、`verify_p16.mjs` 确认全部 PASS（含 4 态互斥计数 === `181`、跨端确定性、`UTC+0`、零 `<select>` 压图与 `.fpl/.pln` 解析零回退）。
- 逐条对照 `docs/06_ux_design_principles.md`（16 条铁律）执行桌面（`1440px`）与 iPhone（`390px`）自检并写入 `docs/03_execution_log.md`。
- 执行 `git grep --cached` 安全检查确保零敏感凭据；运行 `npm --prefix app run build`（`tsc -b && vite build`）确认零报错。
- 更新 `docs/02_schedule.md`、`docs/03_execution_log.md` 与 `docs/prompts/HANDOFF.md`，规范提交：`feat: add timetable-driven AI fleet hosting, FIDS board, future slot claiming and aircraft bidding`，并执行 `git push` 触发 Vercel 更新 `my-efb.vercel.app`。
