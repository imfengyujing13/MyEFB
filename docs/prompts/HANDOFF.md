# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-25 14:12 (+08:00)  
> **当前阶段**：**Phase 2 + P18.3（部署缓存根治 + 可见 AIRAC 移除 + 运营日全局航班号排他锁 + 固定时刻表与 T-45m 截止 + 隔夜换机与回程 SimBrief 配载 + 子层注册号 Airframe + SimBrief 官方日期 URL + Sim Time 回调保护）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 SW 自动热激活与 `v18.3 · <sha>` 版本角标）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 5,203 机场库 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 免费 Vercel + 零云端膨胀 Living Fleet 时刻表托管 & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**（每次 UI 修改前必读、提交前逐条自检）。
   - 零敏感凭据入库（`.env.local` 与 `samples/` 均已 `.gitignore`）。

2. **近期关键里程碑**：
   - **P14.1–P17**：四级航班号编制宪章、外站单源位置与第五航权 OCC、局部 2D 航线/机身地图、确定性 Living Fleet 与机身双轨档案、全端去噪与 390px 零叠字/零 `<select>` 压图、新用户 10 秒开局向导、界面 2「航线簿」三态分层与 5,203 机场动态探索器。
   - **P18.1–P18.2**：国泰主线完整机队与共享机型能力模块、时刻表驱动的确定性 AI 托管引擎（36 组核心航线 100% 覆盖、基地波次、6.6% 周期定检备机）、双向预约接班锁、OCC `班表接班 | 动态定制` 双模式、基地离到港 `FIDS` 大屏及机身档案后续班表直约。
   - **P18.3（本轮最新完成）**：
     - **部署缓存根治与版本可见性**：修复旧版 `sw.js` 未自动 `skipWaiting` / `clients.claim` 与 `navigate` 缓存问题，客户端注册增加 `updateViaCache: 'none'`；Vite 构建期自动注入 `v18.3 · <sha>` 显示于 `AirlineHubModal` 底部及页面不碍眼角标。
     - **补录 `B-LQG`（国泰 182 架 `v7` 迁移）**：增补真实在役 A350-941 `B-LQG`（162 客 + 20 货，`A359` 31 架），`v5/v6 → v7` 幂等无损迁移并在拉取旧云端快照时自动回写 Supabase。
     - **可见 `AIRAC` UI 清零**：全面移除界面与中英词典中所有可见 `AIRAC` 徽章、输入框与提示（数据模型保留可选遗留字段静默兼容旧备份）。
     - **按运营日全局航班号排他锁 & 严格固定发车时刻表**：用户活跃/待飞/过站与同日已归档航班号在对应运营日对 182 架 AI 严格锁定，AI 间同日零重号；OCC `班表接班` 严格锚定固定时刻表 ETD 并执行 `ETD - 45m` 截止移交 AI；`动态定制` 命中既有主干目的地时自动签发 `TIER2_EXTRA (CX2xxx)` 独立加班号。
     - **长途隔夜换机 & 回程 `SimBrief 配载` & 双层 Airframe & 官方日期 URL**：长途（`> 4.5h`）自动对齐次日班期（`~26.5–28h`）并切换至兼容新注册号，过站/待飞页新增 **`SimBrief 配载`** 按钮直传结构化载荷与官方 UTC 日期参数 `date=DDMMMYY&deph=HH&depm=MM`；`AirlineHubModal` Airframe 抽屉升级为 **子层注册号直绑（支持批量粘贴导入）> 父层机型默认 > 通用 ICAO**，`onLearnedAirframe` 优先学习到单机注册号。
     - **`Sim Time` 回调保护**：将模拟时钟往回拨早于最新日志时，FTL 不再出现负休息时间（柔和提示 `时钟早于最新日志`），机长位置忽略未来日志，未到 `ATD` 任务进度归 `0% · 待起飞`，182 机时刻表与雷达零 `NaN`。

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
  1. 刷新 `https://my-efb.vercel.app`（首次刷新触发新 SW 激活），核验页面角标与 `航司与基地` 底部已显示 **`v18.3 · <sha>`**，机队页总数自动升级至 **`182`** 且包含 **`B-LQG`**；
  2. 在 `航司与基地` → `SimBrief Airframe` 抽屉体验 **子层注册号直绑** 与 **批量粘贴导入**（如 `B-LQA=1307641_xxx`）；
  3. 体验长途 `TURNAROUND` 页面的 **`次日班期`** 换机与一键 **`SimBrief 配载`**（核验跳转 URL 已带 `date=DDMMMYY&deph=HH&depm=MM` 及回程新注册号对应子层 Airframe）；
  4. 体验 `OCC 排班` 的固定发车时刻表（对比不同时间点无 `simNow + 2h` 漂移、无撞号）及将 `Sim Time` 回调 1 天后的稳态表现。
- **可选后续迭代方向**：
  - 联机版轻量化只读 SimConnect Companion 桥接（延后评估，遵循 `DEC-005` 零入侵原则）。
  - 更多航司主线真实机队扩编、开源社区 README / 贡献指南完善。
