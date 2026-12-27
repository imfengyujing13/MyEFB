# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-27 23:44 (+08:00)  
> **当前阶段**：**Phase 2 + P19.3.1（全外站同运营日同航班号严格唯一 + 单一公式就地 15 分钟取整 + 调机回收腿隔离 + `v19.3.1`）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 SW 自动热激活与 `v19.3.1 · <sha>` 版本角标）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 **5,204** 机场库含 `VGHS` + 离线避俄与西亚南缘走廊引擎 + 离线东西向盛行风偏与实飞航时校准 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀 Living Fleet 全量托管、只读公司航网目录 & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**；全站及备注模板零可见 `AIRAC`（含旧快照历史备注渲染清洗）。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`），本仓库 Git 署名固定绑定至已核验 GitHub noreply 邮箱；严禁改动/删除用户个人 `routes`。

2. **近期关键里程碑**：
   - **P14.1–P19.3**：四级航班号编制宪章、外站单源位置与第五航权 OCC、局部 2D 地图、确定性 Living Fleet 与机身档案、全端去噪与 390px 零叠字/零 `<select>` 压图、新用户开局向导、航线簿三态分层与 5,204 机场探索器、国泰主线 182 架全量机队（含 `B-LQG`）、SW 自动热激活、按运营日排他锁、固定时刻表与 T-45m 截止、隔夜换机与回程 `SimBrief 配载`、双层 Airframe 直绑 + 批量粘贴、SimBrief 官方 `date=DDMMMYY` URL、`Sim Time` 回调保护、离线避俄与西亚南缘走廊引擎、12 条多航段第五航权/经停链 `legs[]`、全主线高频背景托管 + 个人全量航线并网 AI 托管（140 航线 7 天 100% 覆盖）、单腿唯一活跃锁、机队动态状态、只读「公司航网」目录切页、高频长途默认 `>= 22h` 满休过夜、过站未来 7 天返程班期选择器 + 一键 `PIC/DEADHEAD`、官方时刻取整与风偏实飞校准及幽灵滞留/已归档 `CX809`/残留 `AIRAC` 缺陷清零。
   - **P19.3.1（本轮最新完成，`v19.3.1`）**：
     - **根治 `HECA` 及全外站同日同号重复与 15 分钟取整双胞胎（`scheduleTimetableEngine.ts`）**：
       1. 调机回收腿明确标注 `isRecoveryFerry: true` 并仅保留在 `slotsByReg`/`recoveryLegsByReg` 维持机身不瞬移，彻底隔离出商业 `timetable.slots` 与 `getUpcomingReturnFlightOptions`（根治 `26 DEC 14:30Z` 幽灵班）。
       2. 抽离单一共享公式 `computePublishedReturnEtdMs(outEtdMs, tpl, outTurnMin)` 供主时刻表与 7 天返程选择器统一调用（根治 `27 DEC 06:45Z / 07:00Z` 15 分钟孪生并保证锁态切换后 `slotId` 100% 稳定）。
       3. 全站强制执行 `(originIcao, destIcao, operatingDayKey, flightNumber)` 唯一 + 同号间隔 `>= 6h` 硬不变量；全量扫描 **2,329 商业槽位 + 217 外站**实现 **0 同日重号 / 0 `<6h` 孪生**，`HECA` 严格每日 1 班（8 张卡，统一固定 `07:45Z`），多班干线（`YSSY`/`EGLL`/`RJTT`/`RCTP`）完整保留独立多波次与独立航班号。
     - **核验 `自定义时刻` 默认折叠态（`DispatchView.tsx`）**：确认初始 `false` 且随 `task.id` / `task.status` 自动收起，`+15m / +30m` 仅就地调整当前返程任务 ETD。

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
  1. 刷新 `https://my-efb.vercel.app` 确认版本角标为 **`v19.3.1 · <sha>`**；
  2. 打开 `HECA` 过站页展开 `未来 7 天返程班期`，核验每日仅 1 班固定时刻 `CX758`（共 7–8 张卡，彻底消失 `26 DEC 14:30Z` 与 `27 DEC 06:45Z/07:00Z` 重复卡），且 `自定义时刻` 默认折叠。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司主线真实机队与背景托管网络扩编、开源社区 README / 贡献指南完善。
