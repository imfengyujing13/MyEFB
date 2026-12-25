# P19.1 — 全主线高频背景托管班表 + 负载均衡尾号指派 + 单腿唯一活跃锁 + 机队动态状态与前序站点校验 (`v19.1`)

> **归档日期**：2026-12-25  
> **关联决策**：`DEC-019`  
> **前置基线**：`599d91a`（P19）

---

## 核心约束
- 严禁修改本仓库 `git config user.name` / `user.email`。
- 严格遵守 `docs/06_ux_design_principles.md` 全部 16 条铁律：零新增 npm 依赖、不改 Supabase 表结构、绝不向用户 `Route Book` 与 `Logbook` 写入 AI 数据、零可见 `AIRAC` UI、严格 24h 制且零时区统一 `UTC+0`、移动端零叠字零 `<select>` 压图标、简洁专业航空微文案。

## 任务清单

### 1. 扩充背景 AI 托管网络规模 + 改为负载均衡尾号指派（`scheduleTimetableEngine.ts`）
- 保留既有 36 组核心客运航线（原号不动）与 12 条多航段第五航权/经停链，新增背景托管客/货高频网点（仅用于 `CAREER` 模式 AI 托管与 `班表接班`，绝不写入用户 `routes` 或云端），总规模达到约 **160–210 组往返/日（~320–420 单程航段/日）**，覆盖台海/内地、日韩/东南亚、澳新/南亚/中东/非洲/欧美与全货机骨干加密；全部新增班次采用合规 `TIER2_EXTRA CX2xxx`、`TIER3_REGIONAL CX1xxx` 与 `TIER4_CARGO CX0xx/20xx/30xx–32xx`，0 黑名单冲突、同运营日零重号、继续严格走 P19 避俄走廊，`MAINT` 保持 `~6%`（10–13 架）。
- 废除固定数组顺序抓机逻辑，改为 **「跨机型负载均衡 + 最久空闲优先」**：按兼容机型当前派工占比最低者优先、单机累计航段最少/最早空闲者优先，确保 8 大机型（`A333 / B77W / A359 / A35K / B773 / A21N / B748F / B744F`）全部充分轮转，目标正常白天/傍晚波次在飞 ~50%–65%（~90–115 架）、过站 15%–25%、零机型趴窝，同时保持冷算 `< 60ms`、缓存命中 `< 0.5ms`。

### 2. 修复「我的活跃」同时锁死 2 架飞机的 Bug（单腿唯一活跃锁）
- 抽离并统一使用 `getOccupiedAircraftRegForTask(task, simNowMs)`：
  - `OUTBOUND` 仅占去程注册号；`TURNAROUND` 若已隔夜换机则立即释放已落地去程尾号回 AI 托管池（过完 2.5h 冷却后由 AI 执飞离港）；`INBOUND` 仅占返程注册号；`MULTI_LEG` 仅占 `legs[currentLegIndex]` 对应注册号；远期 `SCHEDULED`（`> 2h`）仅锁班次不提前占机。
  - 确保 1 个进行中任务 = 最多 1 架 `USER_ACTIVE` 飞机。

### 3. 修复 `FleetView` & `AircraftDetailModal` 动态状态文案与前序站点校验
- `FleetView.tsx` 硬编码 `当前停场` 升级为动态 **`当前状态` / `Status`**：`USER_ACTIVE` 空中执飞时展示清晰航班进度条 + `%` + `ETA HH:MMZ`；地面则展示 `停场于 <ICAO>` / `过站于 <ICAO>`。
- 校验 `lastHandover.destIcao === currentStation` 方可显示为前序交接，严禁展示目的站不符的幽灵前序；若外站换机接力无对应 AI 落地记录，清晰显示 `外站接力交机 · @<ICAO>`。
- 微调 `GlobalRouteMap.tsx` 公司雷达高密度光点克制尺寸/透明度；核对 `FidsBoardModal.tsx` 默认窗口为 `6h`。

### 4. 版本号升级 `v19.1` & 双语同步
- `vite.config.ts` 升至 `v19.1`，同步 `zh-CN.ts`、`en.ts` 与 `App.tsx`。

### 5. `verify_p19_1.mjs` + 全量回归 + 安全与推送
- 验证 6 项铁证（3 时刻全机型活跃率 >= 60% 且 8 机型全 > 0、0 黑名单/重号/奇偶/避俄入俄、单腿唯一活跃锁复现 `B-LRC`+`B-LQA` 场景、性能基准、全量既有回归、构建/安全/文档）并规范提交推送。
