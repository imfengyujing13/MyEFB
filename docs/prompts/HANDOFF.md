# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-25 15:08 (+08:00)  
> **当前阶段**：**Phase 2 + P19（避开俄罗斯领空离线真实走廊引擎 + 12 条多航段第五航权/技术经停任务链 `legs[]` + 全链运营日排他锁 + `v19.0`）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 SW 自动热激活与 `v19.0 · <sha>` 版本角标）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 5,203 机场库 + 离线真实绕飞走廊引擎 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀 Living Fleet 时刻表托管 & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**（每次 UI 修改前必读、提交前逐条自检）；全站零可见 `AIRAC` UI。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`），本仓库 Git 署名固定绑定至已核验 GitHub noreply 邮箱。

2. **近期关键里程碑**：
   - **P14.1–P18.2**：四级航班号编制宪章、外站单源位置与第五航权 OCC、局部 2D 地图、确定性 Living Fleet 与机身档案、全端去噪与 390px 零叠字/零 `<select>` 压图、新用户开局向导、航线簿三态分层与 5,203 机场探索器、国泰主线 182 架全量机队、时刻表驱动 AI 托管与基地 `FIDS` 离到港大屏。
   - **P18.3**：SW 自动热激活与 `v18.3 · <sha>` 角标、补录 `B-LQG`（182 架 `v7` 迁移）、可见 AIRAC UI 清零、按运营日全局排他锁、固定时刻表 ETD + `T-45m` 截止、长途隔夜换机与回程 `SimBrief 配载`、双层 Airframe 直绑 + 批量导入、SimBrief 官方 `date=DDMMMYY` URL 及 `Sim Time` 回调保护。
   - **P19（本轮最新完成，`v19.0`）**：
     - **离线真实航路走廊引擎（`app/src/utils/airspaceCorridors.ts`）**：`PilotProfile.avoidRussianAirspace` 默认开启（`AirlineHubModal` 可随时切换），东亚/东南亚 ↔ 欧洲走 **中亚绕飞走廊**（中国西部→中亚南缘→里海/巴库→土耳其→欧洲，北欧航线绕开加里宁格勒/白俄），东亚 ↔ 北美走 **北太平洋绕飞走廊**（日本以东→北太平洋/阿留申南侧→阿拉斯加/加拿大）；贯通 182 机时刻表、Living Fleet、全球雷达地图与局部 2D 地图，且绝不篡改用户已导入的真实 SimBrief `trackPoints`。
     - **12 条内置多航段第五航权 / 技术经停走廊（`scheduleTimetableEngine.ts`）**：覆盖大洋洲↔南美（`NZAA/YSSY→SCEL`）、北美↔南美（`KLAX→SBGR`、`KJFK→SAEZ`）、欧洲中亚绕飞↔南美（`LEMD→SBGR`、`LFPG→SAEZ`）、内地经停↔墨西哥城/迈阿密（`ZBAA/ZSPD/ZYHB × MMMX/KMIA` 客货兼顾）；按周频次托管，中间站默认 `150–180m` 同机快停、远端终点默认次日班期隔夜换机；认领后全链所有航段按各自运营日加入全局排他锁，取消预约原子释放全部锁。
     - **全端多航段交互闭环（`multiLegOps.ts`、`OccDispatchModal`、`DispatchView`、`GlobalRouteMap`、`FidsBoardModal`、`LogbookView`）**：OCC `班表接班` 新增 **`联程 / 第五航权`** 筛选胶囊（支持 `全程 4 段` / `去程 2 段` 与逐段 `PIC/DH` 切换）；首页顶部紧凑横向可滑 **航段步进条**，每段独立提供 **`SimBrief 配载`** / OFP 拉取 / 落地归档（每段独立归档 1 条扁平日志附 `联程 X/Y` 与 `第五航权` 徽章，绝不重复计工时）与安全回退；FIDS 标出 `经 LEMD` / `经 ZYHB` 微标。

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
  1. 刷新 `https://my-efb.vercel.app`，确认页脚与设置页已更新至 **`v19.0 · <sha>`**；打开首页地图「公司实时雷达」或蓝图叠加，核验欧线走中亚/土耳其走廊、美东线走北太平洋走廊（可在 `航司与基地` 切换 **`避开俄罗斯领空`** 实时对比）；
  2. 打开 **`OCC 排班`** → `班表接班` → 点亮 **`联程 / 第五航权`**，查看如 `VHHH → LEMD → SBGR`（中亚绕飞）、`VHHH → NZAA → SCEL`、`VHHH → ZSPD → MMMX`（货机）方案卡，展开切换 `全程 4 段` / `去程 2 段` 并接班签派；
  3. 体验首页联程任务顶部的 **航段步进条**、各段独立 **`SimBrief 配载`**（确认 URL 含精确 `date=DDMMMYY` 与载荷）及逐段落地在 `Logbook` 中生成的 `联程 X/Y` + `第五航权` 扁平记录。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司主线真实机队扩编、开源社区 README / 贡献指南完善。
