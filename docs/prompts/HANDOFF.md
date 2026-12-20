# HANDOFF — 阶段交接摘要

- **当前阶段**：P14（机长资质分部与机型签注 + SimBrief Saved Airframe/KG-LB/商业载荷直传 + 航路三轨协同 + 首页跨日界线地图与 OCC 执勤态实测 Bug 修复）已完成并推送 GitHub，Vercel 自动部署中
- **已完成（Phase 0 ~ Phase 3 核心能力）**：
  - **实测 Bug 修复与 AI 顶栏提权（P14）**：修复 `customAirports` 覆盖丢失经纬度导致 `VHHH → PHNL` 等跨日界线/无 `trackPoints`/`DEADHEAD` 活跃任务不显示航迹与飞机图标的问题，为 `DEADHEAD` 航段提供柔和青紫分段 + `DH` 标签区分；修复执飞/过站中打开 OCC 误显“已休息”的问题，高亮展示当前执勤进度并自动将后续预排窗口顺延至当前任务最终 `ETA` 之后；将「复制态势给 AI」与「粘贴 AI 派单」提至 OCC 弹窗顶部工具栏 1 秒触达。
  - **机长资质分部 & SimBrief 深度联动 & 航路三轨协同（P14）**：`PilotProfile` 新增 `pilotDivision`（`PAX`/`CARGO`/`ALL`）、`typeRatings`、`simbriefUnits`（`KGS`/`LBS`）与 `simbriefAirframesByType`，`Aircraft` 新增单机 `simbriefAirframeId` 覆盖并支持 OFP JSON 自动学习；OCC 按机长资质与合理航程配机（支持一键「临时全机型放开」），自动生成确定性放行载荷与燃油政策（PAX/货重/CI/额外油/TANKERING）及 1 行走廊放行建议；精准拼装 SimBrief 免费公开跳转 URL（`cargo` 按吨/千磅精确换算、`cruise=CI&civalue`、`addedfuel_units=min`、默认不传 `route=`、有历史记录时可选勾选带入上次航路）。
  - **既有核心能力（P00 ~ P13B）**：三层混合 OCC 排班引擎（6 档时长 + 空中/轮挡 + FTL 合规 + 外站接机 + 独立去/回程 Deadhead）、国泰 81 架全主力机库与 36 组零冲突航线库、`flightNumberGuard` 98 条现实黑名单、SimBrief 折叠放行简报 / T/D / 极区 `NORTH REF`、PWA 自动热更新横幅、生涯概览/CSV 导出、24h 可控时间选择器、SSOT 机队统计、Sim Clock、Supabase 免费档双模云同步与 15 条永久 UX 铁律。
- **待执行**：
  - 机长在桌面端（1440px）与 iPhone 主屏幕 PWA（390px）实机验收 P14 全部修复与新功能。
