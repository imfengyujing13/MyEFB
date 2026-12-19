# P12：折叠式 SimBrief 放行简报、PWA 无感热更新、机长生涯概览 / CSV 导出与宵禁运行标签

## 目标与红线

严格遵守 `docs/06_ux_design_principles.md` 全部 14 条铁律（100% 免费零付费 API、不改动 Supabase 表结构、全站严格 24 小时制、通用化无个人硬编码、兼容旧版快照无损迁移），交付以下 4 项功能：

### 1. 折叠式「SimBrief 放行简报（OFP Briefing）」与智能执飞提示
- 在 `efb.ts`、`flightPlanParser.ts` 与 `simbriefService.ts` 新增可选字段 `ofpBriefing?: OfpBriefing`（从既有 `xml.fetcher.php?json=1` 响应一次性提取 `originRwy`, `destRwy`, `cruiseFl`, `stepClimbs`, `costIndex`, `avgWindComp`, `airDistNm`, `blockFuel`, `zfw`, `tow`, `weightUnit`, `originMetar`, `destMetar`, `altnMetar`，零额外请求），并在 `DispatchModal` 与 `DispatchView` 透传保存。
- 在 `DispatchView.tsx` 活跃航段展开区默认折叠展示：`▸ 放行简报 · RWY ... · FL... · CI ...`，展开后以紧凑 2 列仪表卡呈现跑道、高度层/梯级爬升、油量/载重与原始 METAR（支持一键复制）。
- 新增两条轻量智能执飞提示：
  - **预计下高参考（T/D）**：在 `OUTBOUND`/`INBOUND` 的 `ETA` 调整区实时计算并显示 `预计下高参考 (T/D ≈ ETA-32m): HH:MMZ (目的站 24h LT)`，随 `ETA` 修改实时联动。
  - **极区 `NORTH REF` 提醒**：纯几何检测当前航段 `trackPoints`（无则用起降点大圆采样）最高绝对纬度；当 `>= 73°` 时展示柔和航电胶囊 `高纬极区航路 · 巡航留意 NORTH REF (TRUE / MAG)`。

### 2. PWA 无感版本热更新提示
- 在 `app/vite.config.ts` 中编写轻量内置 Vite 插件（不装新包），构建 `dist/sw.js` 时自动将 `__BUILD_VERSION__` 替换为实际构建戳。
- 优化 `app/public/sw.js`：导航 HTML 走 Network-First（断网回退缓存），静态 hashed 资源走 Cache-First，严格跳过 `supabase.co` 与 `simbrief.com` 动态请求，支持接收 `SKIP_WAITING` 后激活新版并清理旧缓存。
- 在 `main.tsx` 与 `App.tsx` 监听 `registration.waiting`、`updatefound` 及切回前台 `visibilitychange` 主动 `registration.update()`，检测到新版本待激活时展示可关闭的柔和横幅「发现新版本 · 点击刷新应用」，点击发送 `SKIP_WAITING` 并在 `controllerchange` 后平滑重载。

### 3. 机长生涯微统计 + 一键导出 CSV 飞行日志
- 在 `LogbookView.tsx` 顶部新增默认折叠面板 `▸ 机长生涯概览`（纯 CSS/SVG，零图表库，SSOT 仅计入 `crewRole !== 'DEADHEAD'`）：
  1. 核心纪录卡（最长单程执飞、总执飞航段数、点亮独立机场数）；
  2. 最常执飞机场 Top 5（纯 CSS 细进度条）；
  3. 近期月度工时分布（最近 6 个有记录的模拟起降月份，紧凑柱状条）。
- 在数据备份入口（桌面端顶栏下拉与移动端菜单抽屉）新增 **「导出飞行日志 (.csv)」** 按钮，严格 RFC 4180 转义并前置 UTF-8 BOM（`\uFEFF`），涵盖 17 个标准字段。

### 4. 航线与机场「宵禁 / 运行限制」轻量标签
- `RoutePair` 新增可选字段 `opsRestriction?: string`，自然映射既有航线库中已有的宵禁/噪音限制备注（不造假数据）。
- `RoutesView` 新增航线表单增加可选「运行限制 / 宵禁提示」单行输入；航线卡片与 `GlobalRouteMap` 机场态势卡若存在对应运行限制，以柔和紧凑胶囊展示。

### 5. 校验、14 条 UX 铁律自检、文档同步与 Git 推送
- 全文接入 `zh-CN.ts` 与 `en.ts`；编写校验脚本验证 `ofpBriefing` 提取、极区纬度检测、T/D 跨零点计算、CSV UTF-8 BOM 与 RFC 4180 转义、`.fpl`/`.pln` 解析及 `dist/sw.js` 版本注入。
- 执行 14 条 UX 铁律自检、`git grep` 安全检查、`tsc -b && vite build`，更新 `docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/prompts/HANDOFF.md`，提交 `feat: add SimBrief OFP briefing, PWA update banner, career stats CSV export and ops tags` 并 `git push`。
