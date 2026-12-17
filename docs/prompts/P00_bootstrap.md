# P00_bootstrap — 初始化 MyEFB 工程脚手架与核心界面

请先按顺序阅读 `AGENT.md`、`docs/00_background_and_scope.md`、`docs/01_data_catalog.md` 和 `docs/02_schedule.md`。

## 本次任务目标（完成 Phase 0）
1. 在 `MyEFB/app/` 目录下初始化一个基于 **Vite + React + TypeScript + Tailwind CSS** 的现代 Web 应用（图标库使用 `lucide-react`）。
2. 设计并实现极具专业质感的**深色航空电子飞行包（EFB）界面**，参考 Flightradar24 与 SimBrief 的配色（深石板灰底色 `#0B0F19`、卡片底色 `#111827`、国泰翡翠绿 `#006564` / 航电青 `#38BDF8` 高亮、状态灯使用琥珀黄与雷达绿），所有航班号、机场四字码、UTC 时间、航路均使用等宽字体（Monospace）。
3. 将 `docs/01_data_catalog.md` 中的**全部 49 架国泰 A350 机队**和**全部 33 组往返航线（66 个航班）**结构化为项目初始数据文件（`src/data/seedData.ts`），并在首次加载时自动写入本地存储（为 Phase 2 接入 Supabase 云端数据库预留清晰的数据服务层接口 `src/services/storageService.ts`）。
4. 完成四大核心视图的完整交互界面（先基于本地持久化运行，确保零报错）：
   - **签派与过站看板（Dispatch）**：展示当前进行中的任务。重点实现“去程落地后进入【外站过站中】状态”，醒目提示飞机当前停靠的外站机场，并支持设置过站时长以自动推算回程的建议登机时间与 ETD（同时展示 UTC 与当地时间）。
   - **航线库（Routes）**：按区域（北美、欧洲、非洲、大洋洲、日韩、东南亚）筛选展示 33 组航线，支持搜索，支持点击“签派此航线”选择飞机注册号生成新任务，也支持手动新增航线。
   - **机队中心（Fleet）**：展示 A35K 与 A359 的累计飞行时长、机长总工时，以及每架注册号飞机的执飞架次、累计工时和当前所在机场（默认均在 `VHHH`）。
   - **飞行日志（Logbook）**：归档已完成的航班，每次执飞独立保存当次的 AIRAC 版本（默认 `2612`）、完整航路字符串（Route String）、实际起降时间与备注。
5. 配置好 `.gitignore`（排除 `node_modules`、`dist`、`.env*`、`samples/`），初始化 Git 仓库并完成首次规范提交 `feat: initialize MyEFB phase 0 scaffold and CX seed data`。
6. 完成后更新 `docs/02_schedule.md` 勾选状态，并在 `docs/03_execution_log.md` 中写下首条执行记录，最后启动本地开发服务器给出访问地址。
