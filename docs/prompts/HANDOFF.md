# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-29 16:05 (+08:00)  
> **当前阶段**：**Phase 2 + P19.4（FIDS 实时 Sim/LT 同步时钟 + 直飞客运全面提频 + 按航程分级选机 + 240 组 AI 机组防分身 + 轻量中文城市名 + `v19.4`）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 SW 自动热激活与 `v19.4 · <sha>` 版本角标）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 **5,204** 机场库含 `VGHS` + 离线避俄含冰岛 `BIKF` 与西亚南缘走廊引擎 + 离线东西向盛行风偏与实飞航时校准 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀 Living Fleet 全量托管、只读公司航网目录 & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**；全站及备注模板零可见 `AIRAC`（含旧快照历史备注渲染清洗）。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`），本仓库 Git 署名固定绑定至已核验 GitHub noreply 邮箱；严禁改动/删除用户个人 `routes`。

2. **近期关键里程碑**：
   - **P14.1–P19.3.1**：四级航班号编制宪章、外站单源位置与第五航权 OCC、局部 2D 地图、确定性 Living Fleet 与机身档案、全端去噪与 390px 零叠字/零 `<select>` 压图、新用户开局向导、航线簿三态分层与 5,204 机场探索器、国泰主线 182 架全量机队（含 `B-LQG`）、SW 自动热激活、按运营日排他锁、固定时刻表与 T-45m 截止、隔夜换机与回程 `SimBrief 配载`、双层 Airframe 直绑 + 批量粘贴、SimBrief 官方 `date=DDMMMYY` URL、`Sim Time` 回调保护、离线避俄与西亚南缘走廊引擎、12 条多航段第五航权/经停链 `legs[]`、全主线高频背景托管 + 个人全量航线并网 AI 托管、单腿唯一活跃锁、机队动态状态、只读「公司航网」目录切页、高频长途默认 `>= 22h` 满休过夜、过站未来 7 天返程班期选择器 + 一键 `PIC/DEADHEAD`、全外站同运营日同航班号严格唯一与单一公式就地 15 分钟取整。
   - **P19.4（本轮最新完成，`v19.4`）**：
     - **`FidsBoardModal.tsx` 顶栏实时 `Sim Time` & `LT` 同步时钟**：复用应用层 `Sim Clock` 每秒跳动，展示 `SIM/REAL` 微标 + 严格 24h UTC（`DD MMM HH:MM:SSZ`）+ 当前大屏机场 `LT · UTC±X`（零时区统一 `UTC+0`）+ 外站基地 `LT` 对照；桌面 `1440px` 单行、iPhone `390px` 标题下极简一行零叠字。
     - **直飞客运全面提频（5–7 班/周）+「短途小机 / 洲际大机」两级选机（`scheduleTimetableEngine.ts`）**：淘汰 `2–3` 班/周低频设定，标准 101 客运公司航网 **101/101（100%）实现 5–7+ 班/周**；140 个人航线压力场景下 `HECA=7x/wk`、`KEWR=6x/wk`、`KLGA=6x/wk` 且 172/193 达 5–7+ 班/周（0 航线饿死，严禁改动用户 `routes`）；短途（`≤4.5h`）区域机（`A21N/B773/A333`）占比达 **91.7%–98.2%**，洲际（`>7.5h`）100% 由 `A359/A35K/B77W` 执飞，8 机型全活、`MAINT=6.6%`、冷算 `38.33ms` / 热缓存 `0.031ms`；顺手修复 `BIKF` 冰岛走中亚避俄走廊。
     - **240 组国际化 AI 机组池 + 区间防分身校验（`aiCrewRoster.ts`、`scheduleTimetableEngine.ts`、`livingFleetEngine.ts`）**：5 大航司风格各 240 组互异组合（零个人硬编码），24h 扫频（峰值 124 架同时在飞）实现 **0 组 AI 机组空中分身**。
     - **轻量中文城市简称（`airportCityZh.ts`）**：`PGUM`（关岛）、`RCTP`（台北）、`ZMUB`（乌兰巴托）、`HECA`（开罗）、`KEWR`（纽瓦克）、`KLGA`（纽约拉瓜迪亚）等在 `FidsBoardModal` 与 `CompanyNetworkPanel` 一致中英本地化。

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
  1. 刷新 `https://my-efb.vercel.app` 确认版本角标为 **`v19.4 · <sha>`**；
  2. 打开 `离到港 · FIDS` 大屏核验顶栏实时跳动的 `SIM UTC` 与当前机场 `LT`（切换外站时带基地 `VHHH LT` 对照），并核验 6h 窗口同期在飞 AI 机组无重名分身、`PGUM/RCTP/ZMUB` 显示中文简称；
  3. 打开 `公司航网` 查看 `HECA / KEWR / KLGA` 等航线提频为 `每日 1 班 / 每周 6 班` 及短途 `A21N/B773/A333` 主配机型。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司主线真实机队与背景托管网络扩编、开源社区 README / 贡献指南完善。
