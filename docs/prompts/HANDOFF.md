# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-22 21:45 (+08:00)  
> **当前阶段**：**Phase 2 + P16.1（iPhone 390px 重叠修复 + OCC 紧凑折叠方案卡 + 全站去噪与专业航空微文案）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 PWA 无感版本热更新）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线机场库 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀纯前端确定性 Living Fleet 引擎）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**（新增原则 16：零重叠、渐进折叠与专业航空微文案；每次 UI 修改前必读、提交前逐条自检）。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`）。

2. **近期关键里程碑**：
   - **P14.1 / P14.2（四级航班号编制宪章 & 零冲突防错硬门禁）**：国泰 36 组内置航线全量零冲突，81 架全主力机库幂等迁移（`SEED_CATALOG_VERSION = 5`），OCC 发派前强制 `passesHardDispatchGate` 复核。
   - **P15（机长外站位置感知 OCC + 局部 2D 航线详情 + 四级多样性发牌）**：`getPilotLocationState` 自动衔接外站返港主线与第五航权延伸；`RouteDetailModal` 提供跨日界线/极区局部 2D 地图；四级目的地分类 + 14 个宝藏航点 + 3 批防重复冷却池。
   - **P16（Living Fleet 虚拟航司生态）**：确定性轮转引擎（`livingFleetEngine.ts`，零云端膨胀、用户最高权威、2.5h 冷却期、外站首腿返港、零重叠、`B748F` 严格 `CX0xx`）、机身双轨历程档案弹窗（`AircraftDetailModal.tsx`）、首页可选低噪点「公司雷达」图层与 OCC 交接调度联动。
   - **P16.1（全端界面去噪、iPhone 390px 重叠修复与专业航空微文案，本轮最新完成）**：
     - 彻底修复 `OccDispatchModal` 390px 标题行叠字（双行弹性布局）、移除机号 `<select>` 内嵌飞机图标压字、修复零时区 `LT UTC` 为 `UTC+0`、载荷摘要条改 `flex-wrap` 不再硬裁。
     - OCC 方案卡重构为「默认紧凑 + `▾ 详情` 按需展开」（390px 一屏可扫视约 2 张卡），移除每卡重复的 FTL 长句蓝框与卡底 2 行 Airframe 说明书提示。
     - 全站删减开发期长副标题与废话，统一中英双语简洁航空运控术语（`运行看板 / Ops Board`、`OCC 排班 / OCC Roster`、`航线簿 / Routes`、`机队 / Fleet`、`日志 / Logbook`、`接单签派 / Accept`、`拉取 OFP / Fetch OFP`、`航司生态 / Living Fleet`、`公司雷达 / Fleet Radar` 等）。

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

- **机长实机验收（iPhone 390px PWA & 桌面 1440px）**：
  1. 打开 **`OCC 排班`**，核验 390px 下航线标题双行零叠字、默认紧凑态一屏扫视约 2 张卡、载荷条完整换行不截断；点击 **`▾ 详情`** 核验完整 24h 时刻表（`EGLL` 等零时区显示 `UTC+0`）与机号 `<select>` 无图标压字；
  2. 浏览顶栏与四大主视图（`运行看板 / 航线簿 / 机队 / 日志`），确认无冗余说明书废话、所有按钮简洁一致。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司精细化真实航班号护栏与开源社区贡献指南完善。
