# P19.3.1 — 全外站返程班期去重、就地刻度取整不变量与单日唯一航班号热修

> 归档日期：2026-12-27  
> 关联决策：`DEC-022`

---

### 任务指令原文

请先按顺序阅读 AGENT.md、docs/02_schedule.md、docs/03_execution_log.md、docs/04_review_and_decisions.md、docs/06_ux_design_principles.md 和 docs/prompts/HANDOFF.md。

重要提醒：
1. 严禁修改本仓库的 git config user.name / user.email（继续保持当前 GitHub noreply 署名）。
2. 用户个人 `routes` 为手动收录数据，**严禁删除、清理、重置或改动其中任何一条航线**。

请将本指令归档为 `docs/prompts/P19_3_1_dedupe_return_schedule_and_single_daily_fix.md`，并在 `docs/04_review_and_decisions.md` 追加 `DEC-022`（确立“时刻表取整只就地对齐、绝不派生孪生班次；全外站同运营日同航班号严格唯一”），完成以下 4 项修复：

### 1. 排查并根治 `HECA → VHHH (CX758)`（及所有外站）同日重复同号班次（`scheduleTimetableEngine.ts`）
用户在 `v19.3` 实机 `HECA` 过站页看到 `返程班期 (未来 7 天)` 出现了 10 张卡：
- `当日 26 DEC` 同时有 `07:00Z (B-LXB)` **和** `14:30Z (B-LXS)` 两班 `CX758`；
- `次日 27 DEC` 同时有 `06:45Z (B-LXQ)` **和** `07:00Z (B-LXD)` 两班 `CX758`；
- `28 DEC`–`02 JAN` 为每天 1 班 `07:00Z`；
且 P19.3 测试输出曾打印 `HECA（11 班）`。

请彻底查明并修复全部根因（不只修 `HECA`，必须对**所有外站**生效）：
1. **查明 `14:30Z` 与 `06:45Z` 来源**：检查 `scheduleTimetableEngine.ts` 的 `getUpcomingReturnFlightOptions`、主时刻表合并逻辑（核心正班 / 背景扩展 / 个人 `routes` / 锁定槽位 `scheduledInboundSlotId` 注入 / `resolveOvernightReturnAlignment`），定位为何同一航线同一运营日会多出 `14:30Z` 与 `06:45Z`（特别排查：① 取整是否把旧未取整槽位和新取整槽位同时保留；② `getUpcomingReturnFlightOptions` 是否把“用户当前任务已锁的旧 `slotId` / 回退对齐时刻”额外 append 而未按 `(operatingDayKey, flightNumber)` 去重；③ 主时刻表是否因个人航线/背景航线/往返镜像在同一天为 `CX758` 生成了多于真实频次的班次）。
2. **确立全外站两条硬不变量**：
   - **取整只就地对齐（In-place Rounding）**：`roundUpToScheduleStep(utcMs, 15)` 只能将航班**自身**的唯一标准 ETD 规整到整数刻度（例如 `05:24Z → 05:30Z` 或 `06:45Z → 06:45Z`），**严禁**在同一天额外派生 `06:45Z` + `07:00Z` 等“取整孪生班次”；
   - **严格忠实于公司航线频次 + 同运营日同航班号唯一**：
     - 对所有 `(originIcao, destIcao, operatingDayKey, flightNumber)` 组合，**主时刻表与 `getUpcomingReturnFlightOptions` 均最多只允许存在 1 班**；
     - 一日 1 班的航线（如 `HECA → VHHH` `CX758`）在未来 7 天（最多跨 8 个自然日）只返回**每日 1 班**（`7–8` 张卡，严禁出现 `10–11` 张），且保留单一固定 ETD；
     - 一日多班的航线（如 `YSSY`、`EGLL`、`RJTT`、`RCTP` 等）继续保留真实多班频次，但每一班次须有独立波次时间与合规独立航班号（严禁同日出现两个 `CX758`）；
   - **稳定 `slotId`**：确保同一个标准班次的 `slotId` 不会因为其他槽位锁定状态变化而漂移（避免此前 P19.3 开发时出现的 `selected return slotId changed between ttBase and ttLockA` 问题）。

### 2. 核查过站页 `自定义时刻` 默认折叠态（`DispatchView.tsx`）
- 检查 `TURNAROUND` 过站面板中的 `自定义时刻` 行（`27 DEC 2026 | - 07 + : - 00 + Z | +15m | +30m`）：确认默认**收起隐藏**，仅在用户主动点击 `自定义时刻` 时展开；且 `+15m / +30m` 仅就地微调当前选中返程的 ETD，绝不往返程班期列表里新增卡片。

### 3. 版本号升至 `v19.3.1` 与双语/文档同步
- `vite.config.ts` 升级 `__APP_VERSION__ = 'v19.3.1'`，同步 `App.tsx` 与 `AirlineHubModal.tsx` 回退版本字串。

### 4. 全外站扫描验收脚本 `verify_p19_3_1.mjs` + 回归 + 推送
编写并运行 `verify_p19_3_1.mjs`，验证以下硬断言：
1. **复现用户 `HECA` 实机场景（`CX757` 于 `26 DEC 02:24Z` 落地、当前 `27 DEC 00:56Z`）**：
   - `getUpcomingReturnFlightOptions('HECA', 'VHHH', ...)` 每天**严格 === 1 班** `CX758`（总数 `<= 8`，绝无 `10`/`11` 班）；
   - 彻底消除 `26 DEC 14:30Z` 幽灵班与 `27 DEC 06:45Z / 07:00Z` 双胞胎；
   - 选定某日返程并切换锁定后，槽位 `slotId` 保持稳定、同日绝不新增第二张卡；
2. **全外站全量审计（覆盖所有核心正班 + 客/货背景扩展 + 140 条模拟个人航线）**：
   - 对每个外站 `origin → homeBaseIcao` 调用 `getUpcomingReturnFlightOptions` 并扫描整个主时刻表：断言 **0 处** `(originIcao, destIcao, operatingDayKey, flightNumber)` 同日重复，**0 处** 同一航班号两班相距 `< 6h` 的孪生班次；
   - 同时抽查每日多班航线（如 `YSSY`、`EGLL`、`RJTT`、`RCTP`）确认仍保留真实多班频次且航班号互不撞号；
3. **默认折叠态静态/逻辑校验**：确认 `自定义时刻` 初始状态为 `false`（默认收起）；
4. **全量既有回归**：同步更新 `verify_p19_3.mjs` 中原先写死 `HECA（11 班）` 的旧预期（若存在），重跑 `verify_p19_3.mjs` 至 `verify_p16.mjs` 全部通过；
5. **构建、安全与推送**：`npm --prefix app run build` 零报错且 `dist/sw.js` 含 `v19.3.1`；`git grep --cached` 零敏感凭据；更新 `docs/02_schedule.md`、`docs/03_execution_log.md`（含 16 条 UX 铁律自检）与 `docs/prompts/HANDOFF.md`；提交：`fix: enforce single daily flight per flight number across all outstations and collapse custom ETD nudge`，并 `git push origin main`。
