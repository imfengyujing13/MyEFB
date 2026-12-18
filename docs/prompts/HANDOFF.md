# HANDOFF — 阶段交接摘要

- **当前阶段**：P07（Sim Clock 模拟时钟引擎 + 极简首屏状态卡 + 返程换机/导计划 + SimBrief 在线直连）已完成并推送 GitHub，Vercel 自动部署中
- **已完成（Phase 0 ~ Phase 3 核心能力）**：
  - **Sim Clock Engine（DEC-005）**：支持 `SIM / REAL` 切换、锚点校准、暂停/恢复与 `0.5x/1x/2x/4x` 倍速，所有 `NOW` 与航程进度条基于游戏内时间推算。
  - **极简首屏 Hero 状态卡**：顶部 1 行摘要条 + 渐进式披露 Hero 卡片（含 Sim-Clock 航程进度条），iPhone 390px 打开即见核心操作。
  - **返程自定义 & 执飞角色**：`TURNAROUND`/`INBOUND` 支持单独更换返程飞机注册号与导入 `.fpl`/`.pln`/SimBrief；区分 `PIC`（计入工时）与 `DEADHEAD`（仅归档不虚增工时），支持已落地单程「安排次日续飞返程」。
  - **SimBrief 免费在线拉取**：`simbriefService.ts` 直连 `xml.fetcher.php`（CORS `*`、零 API Key），保留 `.fpl`/`.pln` 拖拽兜底。
  - **未来可选备忘**：`docs/05_future_simconnect_bridge.md` 已沉淀联机版 SimConnect 最小可行架构。
- **待执行**：
  - 机长在 `my-efb.vercel.app` 实机验收 P07 全部体验。
