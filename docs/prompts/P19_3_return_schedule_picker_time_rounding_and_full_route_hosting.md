# P19.3 — 过站未来 7 天返程班期选择器、官方时刻取整与顺逆风实飞校准、个人航线全量 AI 托管与历史 Bug 清零

> 归档日期：2026-12-27  
> 关联决策：`DEC-021`

---

### 任务指令原文

请先按顺序阅读 AGENT.md、docs/01_data_catalog.md、docs/02_schedule.md、docs/03_execution_log.md、docs/04_review_and_decisions.md、docs/06_ux_design_principles.md 和 docs/prompts/HANDOFF.md。

重要提醒：
1. 严禁修改本仓库的 git config user.name / user.email（继续保持当前 GitHub noreply 署名）。
2. 用户个人 `routes`（当前约 140 条）均为用户手动收录/新增，**严禁删除、清理、重置或改动其中任何一条航线**。
3. 本轮**不需要**修改 `OCC 班表接班` 外站 48h 空框逻辑（用户在过站期间已另有 7 天返程班期选择器）。

请将本指令归档为 `docs/prompts/P19_3_return_schedule_picker_time_rounding_and_full_route_hosting.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-021`，严格遵守 `docs/06_ux_design_principles.md` 全部 16 条铁律（100% 免费离线、零新增 npm 依赖、不改 Supabase 表结构、绝不向 `Logbook` 写入 AI 假记录、零可见 `AIRAC`、严格 24h 制且零时区统一 `UTC+0`、移动端 390px 零叠字零 `<select>` 压图标、简洁专业航空微文案），完成以下 6 项任务：

### 1. 过站页改版：删除自由时长，改为「未来 7 天返程班期选择 + 一键 DH」（`DispatchView.tsx`、`scheduleTimetableEngine.ts`、`App.tsx`）
- 移除 `TURNAROUND` 过站面板上突兀的 `调整过站时长: 90m / 2.5h / 3h / 16h` 快捷按钮与常显 `1620 min` 手填框（如确需应急调整，仅保留极小折叠入口 `自定义时刻`，默认收起）。
- 在 `scheduleTimetableEngine.ts` 新增轻量按需查询函数 `getUpcomingReturnFlightOptions(originIcao, destIcao, afterMs, days = 7, airline, options)`（独立按目标航线推演未来 **7 天**真实固定班期，不拖慢全球 182 机主滚动缓存）：
  - 若该航线 **每日 1 班**（如 `HECA → VHHH` `CX758`）：列出未来 7 天各日班期（如 `次日 27 DEC 05:30Z`、`后日 28 DEC 05:30Z`、……），注明是否隔夜换机及对应可用尾号；
  - 若该航线 **每日多班 / 多航班号**（如短途/干线 `RJTT`、`RCTP`、`EGLL`、`YSSY`）：列出未来 7 天全部返程班次（含对应航班号、固定 UTC/LT 时刻与过站间隔，手机端前 4 个快捷胶囊 + 下拉/展开查看完整 7 天列表，零拥挤）；
  - 紧邻提供简洁执飞角色切换：**`PIC 主驾`** / **`DEADHEAD 乘机返港`**（若选到未满休的当日早班，温和提示 `推荐 DH`）。
- 切换任意返程班期时原子执行：释放原 `scheduledInboundSlotId` 锁回 AI、锁定新选班次 `scheduledInboundSlotId`、同步更新回程 `inboundFlightNo`、`inboundAircraftReg`（隔夜/跨日自动配该班次接力新尾号，当日 `2.5–3.5h` 快返可同机）、`plannedTurnaroundMin`、`建议登机 (ETD-45m)`、`预计返抵` 及 `SimBrief 配载` 目标日期时刻。

### 2. 官方整数时刻取整 + 顺逆风与去程实飞航时校准（`scheduleTimetableEngine.ts`、`airspaceCorridors.ts`、`occScheduler.ts`）
- **官方整数时刻取整**：新增共享工具 `roundUpToScheduleStep(utcMs, stepMin = 15)`（对齐 `5 / 15 / 30` 分钟刻度）：
  - 核查所有 `scheduleTimetableEngine` 固定正班与 `resolveOvernightReturnAlignment` / 过站回退计算，避免产出如 `05:24Z`、`04:39Z` 这类零碎分钟时刻（例如 `02:24Z` 落地 + `3h` 或 `24h + 3h` 向上取整为 **`05:30Z`**，登机同步为 **`04:45Z`**，可选展示相邻正式刻度 `05:30Z / 05:45Z / 06:00Z`），`起飞确认 ATD` 默认值同步对齐该正式 `ETD`。
- **离线绕飞 + 方向性盛行风 + 去程实飞校准**：
  - 审计 `airspaceCorridors.ts` 对中东/北非/南亚走廊（如 `VHHH ↔ HECA`）的航路绕飞余量，必要时补全离线绕飞系数；
  - 在 `estimateFlightMinutes` 中引入轻量确定性 **东西向高空风偏修正**（纯离线近似，不接任何实时天气 API：中纬度西行远程略加逆风耗时、东行远程略减顺风耗时，幅度克制）；
  - **去程实飞参考校准**：当过站任务或 `Logbook` 中存在该方向（或同对反向）航线的近期真实 `durationMin`（如 `CX757 VHHH→HECA` 实飞 `11h 44m`）时：
    - 次日同向 AI 航班的预计航时以近期实飞时长为参考基线（叠加确定性 `±20–30m` 小幅波动）；
    - 回程 ETA 综合考虑绕飞距离与反向风差，并在展开详情或微字中简洁标注 `参考去程 11h 44m`。

### 3. 个人手动收录航线 + 公司航网统一交由 AI 全方位托管（`scheduleTimetableEngine.ts`、`CompanyNetworkPanel.tsx` / `RoutesView.tsx`）
- **合并托管（严禁改动/污染 `routes` 或云端）**：
  - 改造 `scheduleTimetableEngine.ts` 在 `CAREER` 模式下的背景托管航线构建逻辑，将用户 `routes` 中的 **全部航线**（含 `SEED / USER / EXPLORE / OCC` 与 `isFavorite`）与公司背景航网（核心正班 + 第五航权联程 + 客/货背景扩展）合并纳入 AI 周时刻表托管池；
  - **个人收录优先与去重**：按无序起降对 + 客/货属性（或归一化航班号）去重；若个人 `routes` 与公司背景扩展命中同一航线，**优先使用个人 `routes` 中锁定的航班号**，避免同航线重复刷出两套冲突班次；
  - **非基地出发航线兼容**：若个人 `routes` 中存在非 `homeBaseIcao` 出发的航线（如用户收录的外站/探索线），按兼容的往返/延展波次安全纳入时刻表并严格遵守单机连续性与客货隔离（不瞬移、`B773` 不飞超远程、货机仅走 `TIER4_CARGO`）；
  - **182 机运力与性能平衡**：合并后仍维持 **跨机型负载均衡 + 最久空闲优先** 指派，为扩展出的长尾个人航线分配合理周频次（如每周 2–7 班轮转），确保 **全部个人收录航线在 7 天周时刻表内有确定性 AI 班次覆盖**，同时保持 `MAINT` 定检比例约 `5%–8%`、机队整体健康活跃且冷计算耗时可控（目标 `< 80ms`，热缓存 `< 0.5ms`）；
  - **全仓互斥与合规**：所有合并后的 AI 班次继续严格通过 `flightNumberGuard` 校验与按运营日全局航班号排他锁（含 `USER_CLAIMED` / 活跃任务 / 同日已归档记录）；
  - 在 `buildCompanyNetworkDirectory` 中同步体现 `个人收录` 来源标识，并在 `RoutesView`（`我的航线簿`）卡片上可轻巧标出 `AI 托管` 微标（保持原则 16 简洁克制，无大段说明）。

### 4. 修复 2 个历史遗留 Bug + 彻底清除备注模板残留 `AIRAC`
1. **根治幽灵滞留警报 `发现外站滞留飞机: B-LRC(A359)@NZAA`（`occScheduler.ts`）**：
   - 当 `livingFleetEnabled` 为 `true` 时，换机释放后的历史外站飞机（如 `B-LRC` 在 `B-LQA` 执飞 `CX186` 后已归还 AI 托管）会由 AI 自动调离，**禁止再将其误报为“外站滞留待接机”**；
   - 无论生态开关状态，若机长当前已处于另一个外站（如 `HECA`），或某尾号其后已被 AI 执飞/用户已返港，均禁止弹出误导性滞留横幅。
2. **根治已归档 `CX809` 仍显示 `安排次日续飞返程`（`DispatchView.tsx`）**：
   - 仅当**同时满足**以下两项时，才在已归档单程去程卡片上显示 `安排次日续飞返程`：① 在 `Logbook` 与活跃 `tasks` 中不存在任何起飞时间晚于该去程 `ataUtc` 且从该目的站（如 `PHNL`）离港的后续返程/续飞记录；② `getPilotLocationState` 确认机长当前仍位于该外站。
3. **彻底清除备注模板里的残留 `AIRAC` 字样（`occScheduler.ts` 及全仓扫描）**：
   - 扫描 `app/src` 下 **所有** `.ts/.tsx` 字符串模板（重点包含 `occScheduler.ts` 的 `corridorHint` / `remark`），移除 `推荐由 SimBrief 按当前 AIRAC 与高空风自动计算最优航路` 中的 `AIRAC`（精炼为不含 `AIRAC` 的简洁备注）；并在渲染已有任务备注时轻量清洗旧快照中遗留的 `按当前 AIRAC 与` 片段，确保界面可见文本无 `AIRAC`。

### 5. 版本号升至 `v19.3` 与双语同步
- `vite.config.ts` 升级 `__APP_VERSION__ = 'v19.3'`；同步更新 `zh-CN.ts`、`en.ts` 与 `App.tsx`、`AirlineHubModal.tsx` 回退版本字串。

### 6. 编写 `verify_p19_3.mjs` + 全量回归 + 安全与推送
验证以下 **6 项铁证**：
1. **7 天班期选择与锁切换**：模拟 `HECA`（每日 1 班）与 `YSSY`（每日多班）过站，确认 `getUpcomingReturnFlightOptions` 返回未来 7 天全部班次；切换班期后原 `scheduledInboundSlotId` 释放、新槽位锁定、尾号正确更新，`DEADHEAD` 角色切换顺畅；
2. **官方时刻取整与航时校准**：验证 `02:24Z + 27h` 取整为 `05:30Z`（登机 `04:45Z`），新生成的固定班期分钟数为 `5/15` 的倍数（无 `:24Z` / `:39Z`）；模拟 `CX757` 实飞 `11h 44m` 后同向 AI `CX757` 航时落在 `±30m` 校准带内，反向 `HECA→VHHH` 含合理绕飞/风偏；
3. **个人收录 + 公司航网统一 AI 托管**：构造模拟用户 `routes`（包含 `VHHH` 出发新收藏航线、与公司背景同目的地但用户自定航号的航线、以及非 `VHHH` 出发的探索航线，总计约 140 条规模）：断言 **① 个人 `routes` 未被修改/删除；② 全部合并航线在 7 天周时刻表内获确定性 AI 班次覆盖且无同线双号冲突；③ 182 机全机型均衡活跃、`MAINT` 合理、0 跨站黑名单冲突/0 奇偶违例/0 俄领空点入界，冷/热计算耗时达标**；
4. **幽灵滞留警告清零**：复现用户场景（`B-LRC` 飞 `CX185→NZAA`，`B-LQA` 换机飞完 `CX186→VHHH`，用户现停 `HECA` 等 `CX758`），断言 OCC 滞留警报为空（无 `B-LRC@NZAA` 误报）；
5. **已归档 `CX809` 按钮隐藏**：模拟 `CX809 (PHNL→)` 后已完成 `CX808 (PHNL→VHHH)`，断言 `CX809` 隐藏 `安排次日续飞返程`；而未返港的独立外站单程仍正常显示；
6. **全仓 `AIRAC` 清零 + 全量回归 + 构建推送**：静态扫描 `app/src` 可见字符串模板（含 `occScheduler.ts` 备注模板）无 `AIRAC` 且旧备注渲染已清洗；确认 `verify_p19_2.mjs` 至 `verify_p16.mjs` 全部通过（如因合并 140 条个人航线需调整旧测试的性能/班次阈值，请同步说明）；`npm --prefix app run build` 零报错且 `dist/sw.js` 注入 `v19.3`；`git grep --cached` 零敏感凭据；更新 `docs/02_schedule.md`、`docs/03_execution_log.md`（含 16 条 UX 铁律自检）与 `docs/prompts/HANDOFF.md`，提交：`fix: add 7-day return schedule picker, host all personal routes in AI timetable, round ETDs and clear legacy bugs`，并 `git push origin main`。
