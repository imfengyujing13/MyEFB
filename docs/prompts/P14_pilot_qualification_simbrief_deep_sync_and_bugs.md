# P14 — 机长资质分部、SimBrief 深度联动（Airframe/载荷/单位）、航路三轨协同与地图/OCC 实测 Bug 修复

## 任务目标
严格遵守 `docs/06_ux_design_principles.md` 全部 15 条铁律（100% 免费、零付费 API、不改动 Supabase 表结构、兼容旧快照无损迁移），完成以下 4 大项开发与修复任务：

### 1. 修复 2 处实测 Bug + 提权 AI 协同按钮
- **Bug 1（首页地图活跃航迹丢失）**：修复自定义/新建航线保存至 `customAirports` 覆盖丢失经纬度及跨 180° 国际日期变更线/`DEADHEAD`/无 `trackPoints` 活跃任务不显示航迹与飞机图标的问题；统一渲染所有 `OUTBOUND` / `INBOUND` 任务，并为 `DEADHEAD` 提供清晰轻量视觉区分（青紫/天蓝分段 + 飞机标签 `DH`）。
- **Bug 2（执飞中 OCC 误显已休息）**：`occScheduler` 读取当前活跃任务，存在 `OUTBOUND` / `INBOUND` / `TURNAROUND` 时顶栏高亮「当前执勤中 / 外站过站停靠中」，并自动将后续预排起飞窗口顺延至当前活跃任务最终 `ETA` 之后。
- **提权 AI 协同按钮**：将「复制态势给 AI」与「粘贴 AI 派单」提至 `OccDispatchModal` 顶部工具栏，零滚动 1 秒触达。

### 2. 新增「机长资质与执飞分部（Pilot Qualification）」
- `PilotProfile` 新增 `pilotDivision?: 'PAX' | 'CARGO' | 'ALL'` 与 `typeRatings?: string[]`（空数组表示不限）。
- 在 `AirlineHubModal` 新增「机长资质档案」配置区；OCC 默认严格按资质过滤机型/航程/客货分部，并在 OCC 筛选条提供 1 键临时切换 `按机长资质` / `临时全机型放开`。

### 3. SimBrief 深度联动：Saved Airframe 绑定 + KG/LB 单位 + 商业载荷与燃油政策
- `PilotProfile` 新增 `simbriefUnits?: 'KGS' | 'LBS'` 与 `simbriefAirframesByType?: Record<string, string>`；`Aircraft` 新增可选单机覆盖 `simbriefAirframeId?: string`。
- `simbriefService.ts` 自动学习 OFP JSON 中的自定义 Saved Airframe ID（在对应绑定为空时自动记录并轻提示）；`AirlineHubModal` 与 `FleetView` 提供手动绑定入口。
- `occScheduler.ts` 生成确定性商业放行载荷与燃油政策（`paxCount`、`cargoKg`、`costIndex`、`extraFuelMin`、`extraFuelReason`），并在接单时写入任务备注。
- 严格按 SimBrief 公开 URL 规范拼装跳转参数（`cargo` 按吨/千磅精确换算、`cruise=CI&civalue=...`、`addedfuel` + `addedfuel_units=min` + `addedfuel_label`、`deph`/`depm`、`units`、Airframe 三级降级优先级及未绑定柔和提示）。

### 4. 航路「三轨协同」策略
- 默认「去 SimBrief 配载」不传 `route=`，交由 SimBrief 自动按当前 AIRAC 与高空风算路。
- 为每张 OCC 方案卡生成 1 行实用「航路走廊建议」并在接单时写入备注。
- 仅当 `Logbook` 存在同起降历史记录时，展示默认不勾选的「带入上次已飞航路」复选框，勾选后才拼入 `route=` 参数。

### 5. 校验、15 条 UX 铁律自检、文档同步与 Git 推送
- 全量接入 `zh-CN.ts` 与 `en.ts`，通过 P14 自动化断言校验、15 条 UX 铁律自检、`git grep` 安全检查与 `tsc -b && vite build` 零报错，同步文档并提交推送。
