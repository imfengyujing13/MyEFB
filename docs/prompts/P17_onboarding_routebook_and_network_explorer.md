# P17 — 新用户 10 秒开局向导、航线簿三态分层与 5,203 机场全球动态航网探索器

## 背景与目标
随着 MyEFB 演进为面向全球模拟飞行玩家的开源社区版电子飞行包，首次进入即塞满 36 组国泰内置航线对新玩家及自由机长显得臃肿；同时玩家希望能随时从内置 5,203 座全球机场中按航时、大区、目的地级别动态发现新航线、查看局部 2D 地图并按需收录，而不膨胀本地或 Supabase 云端同步体。

本轮归档 `DEC-014`，严守 `docs/06_ux_design_principles.md` 全部 16 条铁律（100% 免费离线、零新增重型 npm 依赖、不改 Supabase 表结构、严格 24h 制、简洁专业航空文案、无个人化硬编码、兼容旧版快照无损迁移、适配 1440px 与 390px）。

---

## 本次 5 项开发任务

### 1. 新用户 10 秒开局向导（新建 `app/src/components/OnboardingModal.tsx`）
- `PilotProfile` 新增可选字段：`pilotMode?: 'CAREER' | 'FREELANCE'`（默认 `'CAREER'`）、`onboardingCompleted?: boolean`。
- **存量老用户无损保护**：迁移既有本地或云端旧快照时自动标记 `onboardingCompleted: true`，绝不打断老用户；仅真正首次打开（无历史快照）时自动弹出。
- 在 `AirlineHubModal` 提供紧凑入口 **`运行模式 / 开局向导`** 供随时切换或重开。
- **3 步精简引导**（支持右上角跳过）：
  1. 执飞模式：`航司职业`（选基地 + 航司预设 + 分部 `PAX/CARGO/ALL` + 机型签注） vs `自由机长`（无固定基地限制，自由选常用机型与任意机场出发）。
  2. 初始航线簿：`空白起步`（推荐 · 飞一条解锁一条）/ `精选起步包`（按所选航司自动精选 8–10 条短/中/长途代表航线）/ `完整航司预设`（如国泰 36 组）。
  3. 运行偏好：`KG / LB`、可选 `SimBrief Pilot ID`、`航司生态`（Living Fleet）开关；点 `进入驾驶舱` 即刻初始化。

### 2. 界面 2 重塑为「航线簿 / Route Book」（`RoutesView.tsx` & `efb.ts`）
- 底部 4 Tab 保持简洁，第 2 个 Tab 升级为 `航线簿 / Route Book`，顶部内置双切页：**`我的航线簿`** | **`探索航网`**。
- `RoutePair` 新增可选字段：`source?: 'SEED' | 'USER' | 'OCC' | 'EXPLORE'`、`isFavorite?: boolean`；`EfbSnapshot` 新增 `purgedSeedRoutes?: boolean` 防止清理未飞预设后刷新复活。
- **三态分层**：`已飞 / 收藏`（`Logbook` 真实执飞 ∪ `isFavorite` ∪ `USER/OCC/EXPLORE`）、`未飞预设`、`全部`；每卡新增 `★` 收藏开关与 SSOT 执飞次数微标；`未飞预设` 视图提供带二次确认的 **`清理未飞预设`**（绝不触碰日志、收藏、自建与活跃任务）。
- **执飞自动解锁入簿**：任意任务落地归档至 `Logbook` 时，若对应航线不在 `routes` 中，自动轻量补录一条 `source: 'OCC'` 的已解锁航线。

### 3. 「全球动态航网探索器」（新建 `app/src/components/NetworkExplorerPanel.tsx`，嵌入界面 2 `探索航网` 切页）
- 基于内置 5,203 座 `globalAirports.json` 纯前端动态算线，零云端膨胀（仅用户点击 `收录` 或 `签派` 时写入航线簿）。
- 起点选择器（职业模式默认基地可临切；自由模式任意搜索 5,203 机场 + `当前位置` / `随机枢纽`）。
- 6 档时长（`Flight / Block`）+ 大区 + 目的地级别 + `仅看未收录` + 关键词搜索；经 `flightNumberGuard.ts` 四级配号器动态分配 0 黑名单冲突、严格奇偶合规航班号（已在航线簿中则复用并标 `已收录`）。
- 分批渲染（每批 24 条 + `加载更多`，支持按距离/航时/级别排序），每卡支持 **`★ 收录`**、**`详情`**（直开 `RouteDetailModal` 局部 2D 地图）、**`签派`**（直达 `DispatchModal`）。

### 4. 空航线簿 & 自由机长模式全链路兼容（`occScheduler.ts` & `livingFleetEngine.ts`）
- `routes = []` 或 `pilotMode === 'FREELANCE'` 时，OCC 仍稳定从全球拓展池在 6 档时长下产出 100% 通过硬门禁的合规方案；Living Fleet 正常回退合规机场池推演 81 架四态轮转，绝不崩溃或 `NaN`。

### 5. 全面自动化校验、16 条 UX 铁律自检、文档同步与 Git 推送
- 完整补齐 `zh-CN.ts` 与 `en.ts`；运行 `verify_p17.mjs` 6 项核心证明 + `tsc -b && vite build` + `git grep --cached`；同步文档并推送 `origin main`。
