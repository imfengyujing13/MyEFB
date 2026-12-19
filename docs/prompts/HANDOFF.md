# HANDOFF — 阶段交接摘要

- **当前阶段**：P12（折叠式 SimBrief 放行简报 + T/D 与极区 NORTH REF 提醒 + PWA 自动热更新横幅 + 机长生涯概览 / CSV 导出 + 航线/机场宵禁标签）已完成并推送 GitHub，Vercel 自动部署中
- **已完成（Phase 0 ~ Phase 3 核心能力）**：
  - **SimBrief 放行简报 & 智能执飞提示（P12）**：零额外请求从 SimBrief JSON 提取跑道/高度层/梯级爬升/CI/风分量/油量载重与 METAR（默认折叠抽屉，支持复制 METAR）；巡航 `ETA` 区实时推算 `T/D ≈ ETA-32m`（24h UTC + 目的站 LT）；纯球面几何检测最高绝对纬度 `≥ 73°` 自动提示 `NORTH REF (TRUE / MAG)`。
  - **PWA 无感版本热更新（P12）**：`vite.config.ts` 内置插件构建时向 `dist/sw.js` 注入版本戳，`sw.js` 导航 Network-First + 静态 Cache-First + 严格跳过 Supabase/SimBrief，`main.tsx` 与 `App.tsx` 监听更新及前台恢复并弹出可关闭的「发现新版本 · 点击刷新应用」横幅。
  - **机长生涯概览 & CSV 导出（P12）**：`LogbookView` 顶部新增默认折叠纯 CSS 生涯概览（最长单程、主驾总航段、独立机场数、Top 5 机场、近 6 月工时柱状图）；数据备份区新增「导出飞行日志 (.csv)」（UTF-8 BOM + RFC 4180 转义，17 列字段）。
  - **宵禁 / 运行限制标签（P12）**：`RoutePair.opsRestriction` 支持新增航线录入并在 `RoutesView` 卡片与 `GlobalRouteMap` 机场态势卡轻量展示。
  - **既有核心能力**：全站严格 24h 可控时间选择器、SSOT 机队统计自动恢复、可逆单航司预设、零 AIRAC 真实轨迹 V3 动态地图、Sim Clock 引擎、Supabase 免费档双模云同步与 14 条永久 UX 铁律。
- **待执行**：
  - 机长在桌面端（1440px）与 iPhone 主屏幕 PWA（390px）实机验收 P12 全部体验。
