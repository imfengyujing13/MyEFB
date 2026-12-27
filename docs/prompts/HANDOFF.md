# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-27 23:32 (+08:00)  
> **当前阶段**：**Phase 2 + P19.3（过站未来 7 天返程班期选择器 + 官方时刻取整与风偏实飞校准 + 个人航线全量并网 AI 托管 + 三项历史缺陷清零 + `v19.3`）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 SW 自动热激活与 `v19.3 · <sha>` 版本角标）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 **5,204** 机场库含 `VGHS` + 离线避俄与西亚南缘走廊引擎 + 离线东西向盛行风偏与实飞航时校准 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀 Living Fleet 全量托管、只读公司航网目录 & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**；全站及备注模板零可见 `AIRAC`（含旧快照历史备注渲染清洗）。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`），本仓库 Git 署名固定绑定至已核验 GitHub noreply 邮箱；严禁改动/删除用户个人 `routes`。

2. **近期关键里程碑**：
   - **P14.1–P19.2**：四级航班号编制宪章、外站单源位置与第五航权 OCC、局部 2D 地图、确定性 Living Fleet 与机身档案、全端去噪与 390px 零叠字/零 `<select>` 压图、新用户开局向导、航线簿三态分层与 5,204 机场探索器、国泰主线 182 架全量机队（含 `B-LQG`）、SW 自动热激活、按运营日排他锁、固定时刻表与 T-45m 截止、隔夜换机与回程 `SimBrief 配载`、双层 Airframe 直绑 + 批量粘贴、SimBrief 官方 `date=DDMMMYY` URL、`Sim Time` 回调保护、离线避俄走廊引擎（0 点入俄）、12 条多航段第五航权/经停链 `legs[]`、全主线高频背景托管班表（8 机型负载均衡）、单腿唯一活跃锁（`getOccupiedAircraftRegForTask`）、机队动态状态/前序站点强校验、只读「公司航网」目录切页（`VGHS` 达卡补齐）及高频长途默认 `>= 22h` 满休过夜。
   - **P19.3（本轮最新完成，`v19.3`）**：
     - **过站页「未来 7 天返程班期选择器 + 一键 PIC/DEADHEAD」（`DispatchView.tsx`、`scheduleTimetableEngine.ts`、`App.tsx`）**：移除 `90m/2.5h/3h/16h` 自由过站按钮与常显 `1620 min` 输入框（保留默认折叠的 `自定义时刻` 应急入口）；新增按需轻算 `getUpcomingReturnFlightOptions`（7 天滚动，不拖慢 182 机主缓存），支持单班/多班航线原子切换 `scheduledInboundSlotId`、回程航班号、隔夜换机尾号/同机快返、`建议登机 (ETD-45m)`、`预计返抵` 与 `SimBrief 配载` 时刻，并支持 `PIC / DEADHEAD` 一键切换与未满休早班温和 `推荐 DH` 提示。
     - **官方整数刻度 + 离线风偏与去程实飞校准**：新增 `roundUpToScheduleStep` 消除 `:24Z` / `:39Z` 零碎分钟时刻（`02:24Z + 27h → 05:30Z`，登机 `04:45Z`）；`airspaceCorridors.ts` 新增西亚南缘走廊（`VHHH ↔ HECA` `1.078x`）；新增东西向盛行风偏与近期实飞 `Logbook`/去程 `durationMin` 校准（同向次日 AI 落于实飞 `±30m` 带内，返程带反向风差与 `参考去程` 微标）。
     - **个人收录航线 + 公司航网统一 AI 全方位托管**：合并用户全部 `routes`（含 `VHHH` 与非基地探索线，0 修改 `routes`）与公司背景航网，按无序起降对去重且个人锁定航号优先，4 级排班优先级确保 140 条模拟个人航线 **140/140 获 7 天 100% 确定性 AI 覆盖**（冷算 `38.2ms`、缓存 `0.036ms`），并在 `CompanyNetworkPanel` 标示 `个人收录`、`RoutesView` 轻标 `AI 托管`。
     - **三项历史缺陷清零**：① 根治 `B-LRC@NZAA` 等幽灵外站滞留误报；② 根治已归档 `CX809` 已返港后仍显示 `安排次日续飞返程`；③ 全仓清除 `occScheduler.ts` 备注模板与 CSV 中残留的 `AIRAC`，并在 `DispatchView`/`LogbookView` 清洗旧快照备注。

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
  1. 刷新 `https://my-efb.vercel.app` 确认版本角标为 **`v19.3 · <sha>`**；
  2. 打开当前外站过站任务（如 `HECA` 等待 `CX758`），验收全新 **「未来 7 天返程班期 + 一键 PIC/DEADHEAD」** 选择器、官方 15 分钟刻度时刻（如 `05:30Z` / 登机 `04:45Z`）、`参考去程` 航时校准与一键 `SimBrief 配载`；
  3. 核验 OCC 不再误报 `B-LRC@NZAA` 外站滞留、已归档 `CX809` 不再出现 `安排次日续飞返程`、界面备注零 `AIRAC` 残留，且 140 条个人航线簿完整无损并全部标有 `AI 托管` 参与公司实时轮转。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司主线真实机队与背景托管网络扩编、开源社区 README / 贡献指南完善。
