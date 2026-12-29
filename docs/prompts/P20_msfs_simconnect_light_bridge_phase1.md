# P20 — MSFS 联机轻桥接 Phase 1（SimConnect + OOOI/TOC/S/C/TOD 状态机 + 回放联调）

请先按顺序阅读 `AGENT.md`、`docs/01_data_catalog.md`、`docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/04_review_and_decisions.md`、`docs/05_future_simconnect_bridge.md`、`docs/06_ux_design_principles.md` 和 `docs/prompts/HANDOFF.md`。

重要提醒：
1. 严禁修改本仓库的 `git config user.name` / `user.email`（继续保持当前 GitHub noreply 署名）。
2. 用户个人 `routes` 与历史 `Logbook` 为真实数据，**严禁删除、清理、改写任何既有记录**。
3. 本期为 **MSFS 联机轻桥接 Phase 1**，必须在 MacBook 上完成全部开发与端到端模拟回放验证；**不得**引入付费 API、重型 npm 依赖或破坏既有离线/云同步功能；**不得**将任何密钥写入仓库（所有凭据配置必须入 `.gitignore`）。

请将本指令归档为 `docs/prompts/P20_msfs_simconnect_light_bridge_phase1.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-024`（确立“解耦式 MSFS SimConnect 轻桥接 + 纯函数 OOOI/TOC/S/C/TOD 状态机 + 可选独立 `sim_telemetry` 通道 + 零破坏 Mac 端回放联调”），严格遵守 `docs/06_ux_design_principles.md` 全部 16 条铁律（零可见 `AIRAC`、严格 24h 制且零时区统一 `UTC+0`、移动端 390px 零叠字零 `<select>` 压图标、简洁专业航空微文案），完成以下 6 项任务：

### 1. 扩展前端可选数据模型（`app/src/types/efb.ts` & `storageService.ts`）
保留所有既有字段不动，仅新增纯可选字段（零破坏向后兼容）：
- 定义 `StepClimbEvent`: `{ fromFl: number; toFl: number; startUtc: string; reachedUtc: string }`；
- 定义 `FlightTelemetryEventLog`: `{ outUtc?: string; offUtc?: string; tocUtc?: string; tocFl?: number; stepClimbs?: StepClimbEvent[]; todUtc?: string; todFl?: number; onUtc?: string; inUtc?: string; blockTimeMin?: number; flightTimeMin?: number; touchdownFpm?: number }`；
- 定义 `LiveSimTelemetrySnapshot`: `{ source: 'SIMCONNECT' | 'MOCK_REPLAY'; sessionId: string; updatedAtRealMs: number; simTimeUtc: string; altitudeFt: number; groundSpeedKt: number; verticalSpeedFpm: number; headingDeg: number; fuelRemKg: number; onGround: boolean; enginesRunning: boolean; parkingBrakeSet: boolean; phase: 'PREFLIGHT' | 'TAXI_OUT' | 'CLIMB' | 'CRUISE' | 'DESCENT' | 'TAXI_IN' | 'SHUTDOWN'; warnings: Array<'PAUSED' | 'CRASHED' | 'DISCONNECTED' | 'STALE_HEARTBEAT'>; events: FlightTelemetryEventLog; callsign?: string; lat?: number; lon?: number }`；
- 在 `DispatchTask`（及对应 `TaskLeg`）新增可选 `oooi?: FlightTelemetryEventLog`（落地归档时同步写入 `FlightLogEntry.oooi?: FlightTelemetryEventLog`）；核查现有 `LogbookView` 的 `durationMin` SSOT 口径，保持历史工时统计不被破坏（若存在 `flightTimeMin` 与 `blockTimeMin`，明确将飞行时间对齐现有口径，并在卡片展开态独立展示 `BLK` 与 `FLT`）。
- 在 `PilotProfile` 新增可选 `telemetryAutoSyncSimTime?: boolean`（默认 `false`）与 `telemetryEnabled?: boolean`（默认 `false`）。

### 2. 新建独立 Python 轻桥接包 `bridge/msfs_bridge/`（Mac 可完整运行回放 + Windows 可直连）
保持零重型依赖（仅标准库用于核心状态机与 Mock 回放；`SimConnect` 与 `httpx/requests` 仅在真实 Windows/云端模式按需延迟导入）：
- `bridge/msfs_bridge/state_machine.py`（纯 Python，无 Windows 依赖）：
  - 输入时间序列遥测帧 `TelemetryFrame`（含 `real_ts_ms`, `sim_time_utc`, `lat`, `lon`, `alt_ft`, `gs_kt`, `vs_fpm`, `hdg_deg`, `fuel_kg`, `on_ground`, `engines_running`, `parking_brake`, `paused`, `crashed`）；
  - 实现防抖状态机，准确自动记录：`OUT`、`OFF`、`TOC`、`S/C`（支持多段阶梯爬升）、`TOD`（下降 `>= 400 ft` 记录候选、`>= 1,500 ft` 确认，防短暂扰动误报）、`ON`（保留首次触地 UTC 与 `touchdown_fpm`）、`IN`，自动计算 `blockTimeMin` 与 `flightTimeMin`；
  - 检测并输出警告：`PAUSED`、`CRASHED`、`DISCONNECTED`；
  - 支持将跨 `00:00Z` 进位的 `zulu_year / month / day / seconds` 安全合成 ISO UTC 字符串（`compose_sim_utc`）。
- `bridge/msfs_bridge/simconnect_adapter.py`：
  - 延迟导入 `SimConnect`（Mac 导入时抛出友好提示而不崩溃），完整映射 MSFS 常用 SimVar（高度、地速、垂直速度、航向、剩油、地面状态、各发动机燃烧标记、停泊刹车、暂停状态、坠机标志、UTC 日期时间、经纬度），实现断线重连与 `DISCONNECTED` 上报。
- `bridge/msfs_bridge/publisher.py`：
  - 支持两种输出驱动：`local_json`（写入/提供本地只读 JSON + 轻量 CORS `localhost` HTTP 端点，便于 Mac 调试）与 `supabase`（使用 `anon key` + 用户本地账号登录或 refresh token 走 RLS `auth.uid()`，巡航 30–60s 低频推送、阶段跳变与警告**立即推送**）。
- `bridge/msfs_bridge/mock_replay.py`：
  - 内置确定性全航程回放剧本（如 `VHHH → HECA`：`OUT → OFF → TOC FL360 → S/C FL380 → 模拟暂停 10s → TOD → ON (-145 fpm) → IN`，以及可选 `--crash` 坠机/CTD 剧本与 `--speed 120` 加速参数），可导出供前端直接导入预览的 JSON 回放包，或推给本地端点/可选 Supabase。
- `bridge/msfs_bridge/main.py`、`config.example.toml`、`requirements.txt`（注明 Windows 可选 `SimConnect`）、`.gitignore`（忽略 `config.local.toml`、`.env`、`*.log`）与简明中文 **`bridge/README.md`**（含“拷贝到宿舍 Windows PC 的 3 步运行法”与 PyInstaller 打包命令参考）。
- 提供可选 SQL 脚本 **`bridge/supabase_telemetry_optional.sql`**：创建极简 `sim_telemetry` 表（`user_id uuid primary key` 或复合键、`payload jsonb`、`updated_at timestamptz`），开启 RLS 严格限定 `auth.uid() = user_id`；明确说明**不运行此 SQL 也不影响 MyEFB 现有全部功能**。

### 3. 前端遥测服务与实时联机体验（`app/src/services/telemetryService.ts` + UI 整合）
- **遥测服务（`telemetryService.ts`）**：
  - 支持 3 种工作模式：`OFF`（默认）/ `LOCAL_POLL`（轮询 `http://127.0.0.1:<port>/telemetry`）/ `SUPABASE`（读取可选 `sim_telemetry` 表，若表未建或 404/42P01 优雅降级不刷报错），同时支持 **「导入回放 JSON 演示」** 以便在 Mac/手机直接体验完整联机界面；
  - 自动判定 `STALE_HEARTBEAT`（活跃飞行阶段超过 `180s` 未收到新帧时追加警告）。
  - 严格防止后台轮询覆盖用户正在手改的字段或触发不必要的全站重绘。
- **`HeaderBar.tsx` / `SimClock` 自动同步**：
  - 仅在 `telemetryEnabled` 且收到新鲜帧时展示极简联机微标（绿色 `MSFS` / 琥珀 `PAUSED` / 红色 `CRASH` 或 `失联` / 青色 `REPLAY`），点击查看精简状态；开启 `自动同步 Sim Time` 时自动将 `simClock` 对齐帧内 `simTimeUtc`。
- **`DispatchView.tsx` 活跃任务卡整合（遵循原则 16，简洁紧凑）**：
  - 当连接遥测或存在 `oooi` 节点时，渲染一行极简实时指标条（高度 `FL380` · 地速 `482 kt` · 剩油 `42.5T` · `BLK` / `FLT`）及高对比告警横条（暂停 / 坠机 / 断连疑似 CTD / 心跳超时）；
  - 提供紧凑折叠区 **`节点时间 (OOOI / TOC / S/C / TOD)`**：展示已捕获的 `OUT / OFF / TOC / S/C / TOD / ON / IN`（严格 24h UTC），支持**一键回填至当前任务 `ATD / ATA`** 与手动微调修正（允许用户在未开桥接时也能手动记录 `OOOI`），落地归档时无损带入 `FlightLogEntry.oooi`。
- **`LogbookView.tsx`**：
  - 历史记录卡片仅在存在 `oooi` 数据时，于展开态整洁展示 `OUT / OFF / ON / IN`、`BLK / FLT`、`TOC / S/C / TOD` 与接地率（`fpm`），不影响旧记录外观。
- **`AirlineHubModal.tsx`**：
  - 新增折叠区 **`MSFS 轻桥接 (可选)`**：总开关、数据源模式（`本地调试 / Supabase 云端 / 回放演示`）、本地端口配置、`自动同步 Sim Time` 开关、`导入模拟回放 JSON` 按钮与简洁连接测试按钮。**严禁在 UI 中存储或提示填写 Supabase `service_role` 密钥。**

### 4. 版本号升至 `v20.0` 与双语同步
- `vite.config.ts` 升级 `__APP_VERSION__ = 'v20.0'`，同步更新 `zh-CN.ts`、`en.ts` 与 `App.tsx`、`AirlineHubModal.tsx` 回退版本字串（零 `AIRAC` 可见文案）。

### 5. 全链路自动化校验（Python 单测 + JS 校验 + 既有回归）
1. 编写并运行 Python 测试 **`bridge/tests/test_state_machine.py`**（使用 `unittest` 标准库，Mac 零额外安装即可运行）：
   - 验证完整 `VHHH → HECA` 剧本准确捕获 `OUT`、`OFF`、`TOC`、`S/C`（至少 1 次阶梯爬升）、`TOD`、`ON`（含 `touchdown_fpm`）、`IN`、`blockTimeMin` 与 `flightTimeMin`；
   - 验证跑道滑跑颠簸不误触 `OFF`/`ON`、巡航短暂掉高 `< 1,500 ft` 不误触 `TOD`、跨 `00:00Z` 午夜日期进位正确；
   - 验证暂停（`PAUSED`）、坠机（`CRASHED`）与断连（`DISCONNECTED`）剧本均正确触发警告。
2. 编写并运行 **`verify_p20.mjs`**：
   - 验证前端可选字段向后兼容（旧 `Logbook`/`DispatchTask` 零 `oooi` 时统计与渲染无异常）；
   - 验证 `telemetryService` 离线/缺表降级、`STALE_HEARTBEAT` 超时检测、模拟回放 JSON 解析及 `OOOI → Logbook` 归档链路；
   - 静态扫描零 `AIRAC`、零 `service_role`、零 `<select>` 压图与 `dist/sw.js` 含 `v20.0`。
3. 兼容重跑 `verify_p19_4.mjs` 至 `verify_p16.mjs` 全部通过；
4. 运行 `npm --prefix app run build`（`tsc -b && vite build`）零报错；`git grep --cached` 确保零敏感凭据；
5. 更新 `docs/02_schedule.md`、`docs/03_execution_log.md`（含 16 条 UX 铁律自检）与 `docs/prompts/HANDOFF.md`，规范提交：`feat: add MSFS SimConnect light bridge phase 1 with OOOI/TOC/SC/TOD tracking and crash alerts`，并 `git push origin main`。
