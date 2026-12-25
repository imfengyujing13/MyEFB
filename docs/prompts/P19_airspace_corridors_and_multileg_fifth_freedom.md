# P19 — 避开俄罗斯领空真实走廊引擎 + 多航段第五航权/技术经停任务链 (`v19.0`)

> **归档日期**：2026-12-25  
> **关联决策**：`DEC-018`  
> **前置基线**：`a0e984a` / `9073132`（P18.3）

---

## 核心约束
- 严禁修改本仓库 `git config user.name` / `user.email`。
- 严格遵守 `docs/06_ux_design_principles.md` 全部 16 条铁律：100% 免费离线、零新增 npm 依赖、不改 Supabase 表结构、绝不向 `Logbook` 写入 AI 假记录、零可见 `AIRAC` UI、严格 24h 制且零时区统一 `UTC+0`、移动端零叠字零 `<select>` 压图标、简洁专业航空微文案、适配 1440px 与 390px。

## 任务清单

### 1. 构建离线真实航路走廊引擎（`app/src/utils/airspaceCorridors.ts`）
- `PilotProfile` 新增纯可选字段 `avoidRussianAirspace?: boolean`（默认 `true`，迁移旧快照默认 `true`），在 `AirlineHubModal` 提供简洁开关 **`避开俄罗斯领空`** / **`Avoid Russian Airspace`**。
- 导出 `buildFlightCorridorPolyline` 与 `samplePolylinePosition`，覆盖两大类真实绕飞走廊（双向对称、跨 ±180° 无割裂）：
  1. 东亚/东南亚 ↔ 欧洲：中国西部 → 中亚南缘 → 里海/南高加索 → 土耳其/黑海 → 欧洲（`中亚绕飞走廊` / `Central Asia Bypass`）。
  2. 东亚 ↔ 北美（西岸/夏威夷/美中/美东/墨西哥）：日本以东 → 北太平洋/阿留申南侧 → 阿拉斯加/加拿大（`北太平洋绕飞走廊` / `North Pacific Bypass`），绝不横穿西伯利亚与俄远东。
  3. 欧↔南美、大洋洲↔南美、北美↔南美保持自然大圆跨洋路径；关闭开关时退回标准大圆。
- 全链路统一消费：`scheduleTimetableEngine.ts`、`livingFleetEngine.ts`、`GlobalRouteMap.tsx`（绝不篡改已导入的真实 `trackPoints`）、`localMapProjection.ts`、`RouteDetailModal.tsx`、`AircraftDetailModal.tsx`。

### 2. 扩展多航段任务链数据模型（`efb.ts` & `storageService.ts`）
- `DispatchTask` 追加纯可选字段：`missionPattern?: 'ROUND_TRIP' | 'ONE_WAY' | 'MULTI_LEG'`、`legs?: TaskLeg[]`、`currentLegIndex?: number`。
- `FlightLogEntry` 追加纯可选字段：`chainMissionId?: string`、`legSequenceLabel?: string`、`isFifthFreedom?: boolean`（每段落地独立归档 1 条扁平日志，绝不重复计算工时）。

### 3. 多航段第五航权与技术经停编入固定时刻表与 AI 托管
- 核查并补全 4 大类共 12 条联程走廊涉及机场坐标/时区：
  1. 香港 ↔ 大洋洲 ↔ 南美：`VHHH→NZAA→SCEL→NZAA→VHHH`、`VHHH→YSSY→SCEL→YSSY→VHHH`
  2. 香港 ↔ 北美 ↔ 南美：`VHHH→KLAX→SBGR→KLAX→VHHH`、`VHHH→KJFK→SAEZ→KJFK→VHHH`
  3. 香港 ↔ 欧洲（中亚绕飞）↔ 南美：`VHHH→LEMD→SBGR→LEMD→VHHH`、`VHHH→LFPG→SAEZ→LFPG→VHHH`
  4. 香港 ↔ 内地经停 ↔ 墨西哥城/迈阿密：`ZBAA / ZSPD / ZYHB` × `MMMX / KMIA`（共 6 条，客货兼顾，严格校验机型航程）
- 纳入 `scheduleTimetableEngine.ts` 固定基地波次（每周 2–3 班），中转快停 `150–180m` 同机，远端终点对齐下班隔夜休整并自动推荐接力新尾号；认领后全部关联航段航班号按各自运营日纳入全局排他锁；过 `ETD - 45m` 自动移交 AI；不把未飞联程塞进个人 `Route Book`。

### 4. 打通多航段任务链交互 UI
- `OccDispatchModal.tsx`：`班表接班` 新增 **`联程 / 第五航权`** 筛选胶囊，折叠卡展示单链摘要/走廊微标，展开支持选 `全程 4 段` / `去程 2 段`、逐段班表/角色微调与首段 `SimBrief 配载`。
- `DispatchView.tsx` & `App.tsx`：顶部紧凑航段步进条（横向可滑），每段独立 `SimBrief 配载` / `拉取 OFP` / `.fpl/.pln` 导入；每段落地独立归档 1 条日志、解锁航线、自动推进下一经停站，支持 `回退上一步` 与取消未飞预约释放全部 `scheduledSlotId`。
- `GlobalRouteMap.tsx`、`FidsBoardModal.tsx`、`LogbookView.tsx` 完整渲染联程航迹、经停微标与 `联程 X/Y` / `第五航权` 徽章。

### 5. 版本号升级 `v19.0` & 双语词典同步
- `vite.config.ts` `__APP_VERSION__` 升至 `v19.0`，完整同步 `zh-CN.ts` 与 `en.ts`。

### 6. 全量自动化验证 `verify_p19.mjs` + 全量回归 + 安全与推送
- 验证 6 项核心铁证 + 重跑 P16–P18.3 全部回归脚本 + `npm --prefix app run build` + `git grep --cached` + 16 条 UX 铁律自检 + 规范提交并推送 `origin main`。
