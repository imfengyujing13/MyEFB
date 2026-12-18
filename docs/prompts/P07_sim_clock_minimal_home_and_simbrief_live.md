# P07_sim_clock_minimal_home_and_simbrief_live — 游戏内时间锚点引擎、极简首屏状态卡与 SimBrief 在线直连

请先按顺序阅读 `AGENT.md`、`docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/04_review_and_decisions.md` 和 `docs/prompts/HANDOFF.md`。

## 本次任务目标

1. **「游戏内时间锚点引擎（Sim Clock Engine）」取代强制现实时间**
   - 全局时钟状态（`clockMode: 'SIM' | 'REAL'`、`simAnchorUtc`、`realAnchorMs`、`simRate`、`simPaused`）随 `PilotProfile` 一并存入本地与云端 `payload`（不改 Supabase 表结构）。
   - `SimNow` 计算公式：未暂停 `simAnchorUtc + (Date.now() - realAnchorMs) * simRate`；已暂停锁定 `simAnchorUtc`。
   - `HeaderBar` 清晰标注 `SIM`（支持点击校准 / 暂停 / 恢复 / 倍速 `0.5x/1x/2x/4x`）或 `REAL`；所有 `NOW` 快捷按钮在 `SIM` 模式下默认填入 `SimNow UTC`（保留小按钮切填现实 UTC）。

2. **首页「一屏极简状态卡」重构（渐进式披露）**
   - `DispatchView.tsx` 首屏聚焦 Hero 状态卡（执飞中展示可视化 Sim-Clock 航程进度条、已飞/剩余时长、ETA 及「记录落地 / 展开操作」；外站过站展示停靠机场、倒计时及「展开回程准备」；待飞展示计划 ETD 及「推出起飞」）。
   - 冗余细节（完整航路、备注、多行编辑、回退按钮）折叠进二级展开区；顶部 4 个 KPI 压缩为一行极简摘要条。

3. **修复返程自定义缺陷 + 引入「单程优先」与「执飞角色」**
   - `TURNAROUND` / `INBOUND` 面板补齐 `FlightPlanDropzone`（支持 `.fpl`/`.pln`/SimBrief 在线拉取）并支持单独更换返程执飞注册号。
   - 增加 `crewRole?: 'PIC' | 'DEADHEAD'`（仅 `PIC` 计入机长与单机工时，`DEADHEAD` 仍归档日志并显示徽章）。
   - `DispatchModal` 提示长途跨日/换机建议选「单程签派」，并在已落地单程任务提供「安排次日续飞返程」一键按钮。

4. **免费接入 SimBrief 在线 OFP 拉取（无 API Key）**
   - 在 `PilotProfile` 新增 `simbriefUsername`；新增 `app/src/services/simbriefService.ts` 调用 `https://www.simbrief.com/api/xml.fetcher.php`，在新建签派、返程准备、日志补录中支持「拉取 SimBrief 最新计划」，保留 `.fpl`/`.pln` 拖拽兜底。

5. **沉淀「未来可选：联机版 SimConnect 桥接」设计备忘**
   - 新建 `docs/05_future_simconnect_bridge.md`（本轮不写桥接脚本）。

6. **校验、安全检查与 Git 推送**
   - 补全 `zh-CN.ts` 与 `en.ts`；复测 `.fpl`/`.pln` 解析；`git grep` 安全检查；`tsc -b && vite build`；更新文档并推送 GitHub。
