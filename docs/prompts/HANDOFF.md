# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-25 16:12 (+08:00)  
> **当前阶段**：**Phase 2 + P19.2（只读「公司航网」目录切页 + `VGHS` 坐标补齐与全网总表审计 + 高频长途默认 22h+ 满休过夜 + `v19.2`）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 SW 自动热激活与 `v19.2 · <sha>` 版本角标）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 **5,204** 机场库含 `VGHS` + 离线避俄绕飞走廊引擎 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀 Living Fleet 高频时刻表托管、只读公司航网目录 & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**；全站零可见 `AIRAC` UI。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`），本仓库 Git 署名固定绑定至已核验 GitHub noreply 邮箱。

2. **近期关键里程碑**：
   - **P14.1–P19.1**：四级航班号编制宪章、外站单源位置与第五航权 OCC、局部 2D 地图、确定性 Living Fleet 与机身档案、全端去噪与 390px 零叠字/零 `<select>` 压图、新用户开局向导、航线簿三态分层与 5,204 机场探索器、国泰主线 182 架全量机队（含 `B-LQG`）、SW 自动热激活、可见 AIRAC 清零、按运营日排他锁、固定时刻表与 T-45m 截止、隔夜换机与回程 `SimBrief 配载`、双层 Airframe 直绑 + 批量粘贴、SimBrief 官方 `date=DDMMMYY` URL、`Sim Time` 回调保护、离线避俄走廊引擎（0 点入俄）、12 条多航段第五航权/经停链 `legs[]`、全主线高频背景托管班表（8 机型负载均衡、活跃率 64%–70%、冷算 ~29ms）、单腿唯一活跃锁（`getOccupiedAircraftRegForTask`）及机队动态当前状态/前序站点强校验。
   - **P19.2（本轮最新完成，`v19.2`）**：
     - **`VGHS` 坐标补齐与全量航网清单审计**：在 `globalAirports.json`（5,204 座）与 `buildAirports.mjs` 补齐 `VGHS`（达卡 `DAC`，`23.8433/90.3978`，`Asia/Dhaka`）并纳入背景托管池；138 条公司航网机场 100% 坐标与时区核验无误，并在 `docs/01_data_catalog.md` 输出完整《香港（VHHH）全规模背景托管航网总表》。
     - **只读「公司航网」目录切页（`CompanyNetworkPanel.tsx` & `RoutesView.tsx`）**：界面 2 顶部升级为 390px 单行 3 分段（`我的航线簿 | 公司航网 | 探索航网`），`buildCompanyNetworkDirectory` 纯只读呈现 **101 客运航点 · 25 货运航点 · 12 条联程 · 日均约 520 班（计划网络）**（绝不污染个人 `routes` 与云端），支持分类/大区/机型/关键词筛选、30 条分页、复用 `RouteDetailModal` 2D 地图、手动 `★ 收录` 与一键 `去接班`（客/货直达预筛目的地的 24h FIDS，联程直达预筛该链的 OCC 班表接班）。
     - **高频长途线用户默认 `>= 22h` 满休过夜 + 可选 `>= 14h` 早班（`scheduleTimetableEngine.ts` & `occScheduler.ts` & `OccDispatchModal.tsx`）**：对单程 `> 6h` 用户长途往返，优先默认匹配 `22h–28.5h`（回退 `27h`）充分过夜休整固定回程班次与换机尾号，同时在 OCC 展开态支持一键改选较早 `>= 14h` 固定回程班次（如 `YSSY 17.0h`、`YMML 18.0h`），AI 托管机队仍保持高利用率快速轮转。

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
  1. 刷新 `https://my-efb.vercel.app` 确认版本角标为 **`v19.2 · <sha>`**；
  2. 打开界面 2「航线簿」，核验 390px 下 **`我的航线簿 | 公司航网 | 探索航网`** 单行清晰无挤字，切至 **`公司航网`** 查看 `101 客运 · 25 货运 · 12 联程`，搜索 `VGHS` 确认达卡显示正常，点击 **`详情`**、**`★ 收录`** 与 **`去接班`**（验证客/货跳 24h FIDS 对应目的地、联程跳 OCC 联程接班）；
  3. 打开 **OCC 班表接班** 查看多班次长途干线（如 `YSSY`/`YMML`/`EGLL`），展开详情确认默认过夜休整 `>= 22h`（`27h`），并可一键切换较早 `>= 14h` 固定回程班次。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司主线真实机队与背景托管网络扩编、开源社区 README / 贡献指南完善。
