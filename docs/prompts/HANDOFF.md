# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-25 15:46 (+08:00)  
> **当前阶段**：**Phase 2 + P19.1（全主线高频背景托管班表 + 跨机型负载均衡尾号指派 + 单腿唯一活跃锁 + 机队动态状态与前序站点校验 + `v19.1`）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 SW 自动热激活与 `v19.1 · <sha>` 版本角标）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 5,203 机场库 + 离线避俄绕飞走廊引擎 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀 Living Fleet 高频时刻表托管 & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**；全站零可见 `AIRAC` UI。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`），本仓库 Git 署名固定绑定至已核验 GitHub noreply 邮箱。

2. **近期关键里程碑**：
   - **P14.1–P18.3**：四级航班号编制宪章、外站单源位置与第五航权 OCC、局部 2D 地图、确定性 Living Fleet 与机身档案、全端去噪与 390px 零叠字/零 `<select>` 压图、新用户开局向导、航线簿三态分层与 5,203 机场探索器、国泰主线 182 架全量机队（含 `B-LQG`）、SW 自动热激活、可见 AIRAC 清零、按运营日排他锁、固定时刻表与 T-45m 截止、隔夜换机与回程 `SimBrief 配载`、双层 Airframe 直绑 + 批量粘贴、SimBrief 官方 `date=DDMMMYY` URL 及 `Sim Time` 回调保护。
   - **P19**：离线真实避俄走廊引擎（欧线中亚绕飞 + 美东/美中北太平洋绕飞，0 点入俄）、12 条多航段第五航权/技术经停任务链 `legs[]`、全链运营日排他锁、OCC `联程 / 第五航权` 接班与首页航段步进条。
   - **P19.1（本轮最新完成，`v19.1`）**：
     - **全主线高频背景托管班表 + 3 级排班优先级 + 跨机型负载均衡指派（`scheduleTimetableEngine.ts`）**：保留 36 核心线与 12 多航段链优先排班，增补 64 座背景主干/区域/全货机网点与早班/红眼波次（绝不污染 `Route Book` 与云端），VHHH 24h FIDS 达 **436 架次/日**；跨机型按派工占比最低 + 单机最久空闲均衡分配，3 时刻实测活跃率 **63.2%–69.2%**（95–107 架在飞、12–27 架过站、12 架维护），8 大机型全部充分轮转，2,206 班冷算 **29.01ms**、缓存 **0.021ms**。
     - **单腿唯一活跃锁（`getOccupiedAircraftRegForTask`）**：统一贯通时刻表、Living Fleet 与机身档案弹窗——`OUTBOUND`/`INBOUND`/`TURNAROUND` 换机/`MULTI_LEG` 严格最多锁定当前活跃的 **1 架** `USER_ACTIVE` 飞机，已归档去程机号立即释放回归 AI 轮转池；远期 `SCHEDULED`（`>2h`）仅锁班次不霸占机号。
     - **机队动态「当前状态」与前序站点强校验（`FleetView.tsx` & `livingFleetEngine.ts` & `GlobalRouteMap.tsx`）**：`USER_ACTIVE` 空中执飞中直接渲染进度条 + `%` + `ETA`（告别硬编码 `当前停场`）；强制校验 `lastHandover.destIcao === expectedStation` 彻底消除幽灵前序，外站接力清晰标注 `外站接力交机 · @<ICAO>`；同步收小/降透高密度公司雷达未选中光点。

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
  1. 刷新 `https://my-efb.vercel.app` 确认版本角标为 **`v19.1 · <sha>`**；
  2. 打开 **机队中心**，核验「我的活跃」严格为 **`1`**（仅当前执飞的 `B-LQA` 且动态展示 `执飞 CX186 中` + 进度条 + `ETA`，无幽灵前序），已落地归档的 `B-LRC` 已回到 AI 轮转池；同时查看 8 大机型（含 `A333`、`B77W`、`A359`、`A35K`、`B773`、`A21N`、`B748F`、`B744F`）均呈现 ~95–107 架在飞的高活力均衡生态；
  3. 打开首页地图 **「公司雷达」** 与 **「离到港 FIDS（默认 6h）」**，体验高密度但克制清爽的实时机队态势。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司主线真实机队扩编、开源社区 README / 贡献指南完善。
