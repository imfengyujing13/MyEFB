# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-24 11:05 (+08:00)  
> **当前阶段**：**Phase 2 + P18.1（国泰主线 181 架完整机队 + `B773`/`B744F` 统一货机引擎 + 大机队 UI 分页与雷达去噪筛选）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 PWA 无感版本热更新）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 5,203 机场库 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀 Living Fleet & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**（每次 UI 修改前必读、提交前逐条自检）。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`）。

2. **近期关键里程碑**：
   - **P14.1 / P14.2**：四级航班号编制宪章、36 组零冲突国泰航线与 OCC 强制硬门禁。
   - **P15**：机长单源位置引擎（外站返港 + 第五航权延伸 OCC）、局部自适应 2D 航线地图详情弹窗、四级目的地分类 + 14 个宝藏航点 + 3 批防重复发牌。
   - **P16 / P16.1**：确定性 Living Fleet 虚拟航司引擎、机身双轨历程档案弹窗、首页可选低噪点「公司雷达」、OCC 紧凑折叠方案卡、390px 重叠清零、`UTC+0` 修正与全站简洁专业航空微文案。
   - **P17**：新用户 10 秒开局向导（职业/自由 + 空白/精选/完整航线簿）、界面 2「航线簿」三态分层（已飞收藏/未飞预设安全清理/落地自动解锁）、5,203 机场零云端膨胀动态全球航网探索器。
   - **P18.1（本轮最新完成）**：
     - **共享机型能力与统一货机引擎（`app/src/utils/aircraftSpecs.ts`）**：统一 `isCargoAircraftType`、`getAircraftMaxEteMinutes`、`getAircraftCapacitySpec`、`getAircraftLivingOpsProfile`，补齐 `B773`（438 座区域宽体，`<= 450m`）与 `B744F`（0 座 `110T` 全货机，`TIER4_CARGO CX0xx`），全站消除 `B748F` 硬编码。
     - **国泰主线 181 架完整机队（`SEED_CATALOG_VERSION = 6`）**：完整保留既有 81 架并增量扩充 100 架（161 客 + 20 货：`A35K` 19、`A359` 30、`B77W` 36、`B773` 17、`A333` 41、`A21N` 18、`B748F` 14、`B744F` 6）；`v5 → v6` 幂等无损迁移且手动删机后刷新不复活。
     - **大机队性能与交互升级**：`FleetView` 新增 `全部 (181) / 客机 (161) / 货机 (20)` 筛选与 30 架/批渐进加载；`GlobalRouteMap` 公司雷达新增横向可滑动的 `全部 / 客机 / 货机 / 各在飞机型` 筛选条与低噪点小图标；`OccDispatchModal` 展开区配机 `<select>` 按航程/客货兼容自动分组精简（`待命可派` <=20 + `AI 接管` <=10）。

---

## 二、下次开工必读顺序

1. `AGENT.md`
2. `docs/01_data_catalog.md`
3. `docs/02_schedule.md`
4. `docs/03_execution_log.md`
5. `docs/04_review_and_decisions.md`
6. `docs/06_ux_design_principles.md`
7. `docs/prompts/HANDOFF.md`

---

## 三、待实机验收项与后续方向

- **机长实机验收（桌面 1440px & iPhone 390px PWA）**：
  1. 刷新后核验老账号自动平滑升级至 **181 架**（已有 `B-LXS` 等工时、SimBrief Airframe ID、日志 100% 保留），在 **`机队`** 体验 `全部 / 客机 / 货机` 筛选与 30 架 `加载更多` 分页；
  2. 在首页展开地图并开启 **`公司雷达`**，核验顶部横向可滑动多机型筛选条（可单独点 `B748F`/`B744F`/`A35K`/`货机` 去噪查看）；
  3. 打开 **`OCC 排班`** 展开任意方案卡，核验配机下拉框已自动分组精简为兼容机号；切换 `CARGO` 分部核验 `B744F`/`B748F` 双货机派单；在 **`航司与基地`** 确认 `B773`/`B744F` 已自动出现在机型签注与 SimBrief Airframe 绑定列表中。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司主线真实机队扩编、精细化真实航班号护栏与开源社区 README / 贡献指南完善。
