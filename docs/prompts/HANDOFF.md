# HANDOFF — 阶段交接摘要

- **当前阶段**：Phase 1 已完成（核心业务流打磨 + `.fpl`/`.pln` 飞行计划解析器已就绪，待进入 Phase 2 云端同步与 PWA 部署）
- **已完成（Phase 0 + Phase 1）**：
  - **Phase 0 基础**：`app/` 下 Vite + React + TypeScript + Tailwind CSS 深色 EFB 工程、49 架国泰 A350 与 33 组往返航线种子数据、`storageService.ts` 抽象接口与 JSON 一键导出/导入备份。
  - **Phase 1 飞行计划解析**：`app/src/utils/flightPlanParser.ts` + `FlightPlanDropzone.tsx` 完整兼容 SimBrief/iniBuilds `.fpl` 与 MSFS `.pln`，在新建签派与手动补录中支持拖入自动填表与航线库自动匹配（已通过 `samples/flps/` 真实样本全量断言校验）。
  - **Phase 1 过站时间机与闭环**：`DispatchView.tsx` 支持 `NOW (UTC)` 一键填表、跨 UTC 零点倒置校验、`TURNAROUND` 实时已过站时长显示及实时重算回程建议登机/ETD；去程/回程落地自动联动更新机队停场位置与工时/架次。
  - **Phase 1 机队与多版本日志**：`FleetView.tsx` 支持「活跃执飞 / 外站停靠」筛选与「按累计工时降序」排序；`LogbookView.tsx` 支持 `ALTN`、航路标签、点击航班号一键筛选对比历史多版本 AIRAC 航路及一键复制航路到 SimBrief。
- **待执行（Phase 2）**：
  - 接入 Supabase 邮箱+密码认证与 PostgreSQL 数据表，实现 `SupabaseEfbRepository` 跨端（Windows / macOS / iOS）实时云同步。
  - 完善 PWA Service Worker 离线缓存，并部署至 Vercel / GitHub Pages 供 iOS Safari“添加到主屏幕”使用。
