# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-22 21:25 (+08:00)  
> **当前阶段**：**Phase 2 + P16（Living Fleet 虚拟航司生态 + 机身双轨历程档案 + 公司实时雷达 + OCC 交接调度）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 PWA 无感版本热更新）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线机场库 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀纯前端确定性 Living Fleet 引擎）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **15 条 UX 设计铁律**（每次 UI 修改前必读、提交前逐条自检）。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`）。

2. **近期关键里程碑**：
   - **P14.1 / P14.2（四级航班号编制宪章 & 零冲突防错硬门禁）**：国泰 36 组内置航线（27 组 3 位数旗舰正班 + 9 组 `1xxx` 区域支线）全量零冲突，81 架国泰全主力机库（`A35K`/`A359`/`A21N`/`A333`/`B77W`/`B748F`）幂等迁移（`SEED_CATALOG_VERSION = 5`），OCC 发派前强制 `passesHardDispatchGate` 复核。
   - **P15（机长外站位置感知 OCC + 局部 2D 航线详情 + 四级多样性发牌）**：`getPilotLocationState` 追踪活跃任务与 `Logbook` 最近记录（含 `DEADHEAD`），身处/预计抵达外站自动置顶外站返港主线并生成第五航权延伸；`RouteDetailModal` 提供跨日界线/极区零割裂的局部 2D 地图；新增 `MEGA_HUB / METRO / REGIONAL_CITY / HIDDEN_GEM` 四级分类 + 14 个宝藏航点 + 3 批防重复冷却池。
   - **P16（Living Fleet 虚拟航司生态，本轮最新完成）**：
     - **确定性轮转引擎（`livingFleetEngine.ts`）**：`FNV-1a + Mulberry32` 按 `SimNow` 跨端一致推演全机队 4 态互斥运行（`USER_ACTIVE` / `AI_IN_FLIGHT` / `AI_TURNAROUND` / `IDLE_READY`）；严守用户最高权威（2.5h 落地冷却期、外站 AI 首腿返港不瞬移、历史 AI 与 `Logbook` 零重叠、`B748F` 严格 `TIER4_CARGO CX0xx`）；**绝不写入 `Logbook` 或 Supabase**。
     - **机队中心升级（`FleetView.tsx`）& 机身双轨历程档案（`AircraftDetailModal.tsx`）**：顶部 `虚拟航司生态（AI 轮转）` 开关持久化在 `profile.livingFleetEnabled`；顶部总工时保持 100% 纯血 `PIC` SSOT；每架飞机支持打开双轨历程档案（左右对比「我的纯血执飞」vs「机身全生命周期」、行内保存 SimBrief Airframe ID、局部 2D 实时航迹/停场地图、6–8 腿人机混合交接时间线、一键指派或带确认的接管执飞）。
     - **首页可选「公司实时雷达」（`GlobalRouteMap.tsx`）**：默认关闭（`localStorage` 持久化），开启后以低噪点 62% 不透明度小机头展示同航司空中 AI 机队，悬停/点击仅高亮该机单条柔和虚线航迹与雷达标牌并直通机身档案。
     - **OCC 交接调度联动（`occScheduler.ts` & `OccDispatchModal.tsx`）**：优先指派 `IDLE_READY` 待命机并展示 1 行前序交机摘要；全忙时选取最快抵港/过站机支持一键接管（永不死锁）；AI 态势复制文本同步纳入 `Company Fleet Live Readiness`。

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
  1. 在「机队中心」切换 **`虚拟航司生态（AI 轮转）`** 开关，核验顶部 4 态统计条、AI 执飞进度条、双轨工时与纯血 PIC SSOT 分离；
  2. 点击任意飞机 **`机身历程`**，核验 `AircraftDetailModal` 中的局部 2D 地图（空中与停场两种模式）、6–8 腿混合交接时间线及行内保存 SimBrief Airframe ID；
  3. 在首页全球地图工具栏开启 **`公司实时雷达`**，悬停/点击 AI 飞机查看单条柔和虚线航迹并点击 **`查看机身档案`**；
  4. 打开 OCC 排班弹窗，核验推荐机号优先选择 `IDLE_READY` 待命机、下拉状态标签与 1 行交机摘要。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司精细化真实航班号护栏与开源社区贡献指南完善。
