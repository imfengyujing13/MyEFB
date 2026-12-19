# HANDOFF — 阶段交接摘要

- **当前阶段**：P11（全站四页核心修复 + SSOT 机队统计自动恢复 + 全局严格 24 小时可控时间选择器 + 14 条永久 UX 铁律）已完成并推送 GitHub，Vercel 自动部署中
- **已完成（Phase 0 ~ Phase 3 核心能力）**：
  - **永久 UX 记忆升级（P11）**：`docs/06_ux_design_principles.md` 扩充至 14 条实战铁律（新增 SSOT 统计单源真相、可逆航司预设、严格 24h 航空制、通用化与信息密度分级）。
  - **界面 1 地图修复 & 全局 24h 时间选择器（P11）**：修正 `GlobalRouteMap.tsx` 缩放后左右边缘平移受限与等比例拖拽 Bug；新建 `UtcDatetimePicker.tsx`（日期胶囊 + 独立 `00–23` 时 / `00–59` 分 / 可选秒步进框，支持键盘直输、`±1` 按钮与节流单步滚轮），全面取代全站原生 `datetime-local`。
  - **界面 2 航线库自动解析（P11）**：`RoutesView.tsx` 新增航线弹窗接入 `FlightPlanDropzone`（SimBrief + `.fpl`/`.pln`），自动填充起降 ICAO、区域/城市、对称回程航班号、大圆距离与 ETE 航时区间。
  - **界面 3 SSOT 机队统计 & 安全预设 & 极简卡片（P11）**：`reconcileFleetFromLogs` 以 `Logbook` 为单源真相自动推导/恢复每机累计工时、架次与上次执飞航班号；`AirlineHubModal.tsx` 简化为单家航司安全导入/移除；`FleetView.tsx` 实现动态机型工时分布、4 互斥状态精确分区计数、多维筛选排序与 5 项极简选机卡片。
  - **界面 4 历史日志分级 & 折叠详情 & 多维排序（P11）**：`LogbookView.tsx` 突出大号 24h 起降时间与飞行时长，默认折叠航路/ALTN/备注，新增航司/机场筛选、模拟时间与归档时间双维排序，以及单机跳转后的专属统计横幅。
- **待执行**：
  - 机长在桌面端（1440px）与 iPhone 竖屏 PWA（390px）实机验收 `my-efb.vercel.app` 的全站四页 P11 升级与 `B-LXS`/`B-LXL` 工时自动恢复效果。
