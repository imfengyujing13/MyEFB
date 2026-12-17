# HANDOFF — 阶段交接摘要

- **当前阶段**：Phase 1.5（V2.0 全球化 + 零付费开源全球航线统计地图）已全部完成，待进入 Phase 2 云端同步与 PWA 部署
- **已完成（Phase 0 + Phase 1 + Phase 1.5 + P03 地图）**：
  - **零付费开源全球航线地图**：`GlobalRouteMap.tsx` 基于 `d3-geo` + `topojson-client` + `world-atlas` 实现 100% 离线矢量地图（深海蓝+绿地），支持滚轮缩放/拖拽平移、跨日期变更线球面大圆弧线、图层叠加开关，以及点击航线/机场（态势卡）跨页跳转 `Logbook` / `Routes` 精准筛选。
  - **全球商业机场库 & 双时钟**：`globalAirports.json` 收录 5,201 个商业机场，支持 Haversine 大圆距离计算与顶栏可搜索全球机场本地时钟。
  - **14 家全球航司预设包 + 自定义模式 + 可扩展 i18n**：完整保留国泰 49 架 A350 + 33 组航线，支持多航司混编/追加合并与 `zh-CN` / `en` 一键切换（预留 `es`/`pt`/`ar` RTL 架构）。
  - **`.fpl` / `.pln` 解析与过站时间机**：纯前端解析器与多版本 AIRAC 航路日志均复测通过。
- **待执行（Phase 2）**：
  - 接入 Supabase 邮箱+密码认证与 PostgreSQL 数据表，实现 `SupabaseEfbRepository` 跨端（Windows / macOS / iOS）实时云同步。
  - 完善 PWA Service Worker 离线缓存，并部署至 Vercel / GitHub Pages 供 iOS Safari“添加到主屏幕”使用。
