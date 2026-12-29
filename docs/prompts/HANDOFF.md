# HANDOFF — 项目当前状态交接单

> **最后更新时间**：2026-12-29 16:45 (+08:00)  
> **当前阶段**：**Phase 2 + P20（MSFS SimConnect 轻桥接 Phase 1 + OOOI/TOC/S/C/TOD 防抖状态机 + 异常告警 + Mac 端回放联调 + `v20.0`）全部完成并推送**  
> **生产部署地址**：`https://my-efb.vercel.app`（Vercel 免费托管，Root Directory = `app`，含 SW 自动热激活与 `v20.0 · <sha>` 版本角标）

---

## 一、已完成的核心能力总览

1. **核心架构与红线遵守**：
   - 100% 永久免费、零付费 API（离线 **5,204** 机场库含 `VGHS` + 离线避俄含冰岛 `BIKF` 与西亚南缘走廊引擎 + 离线东西向盛行风偏与实飞航时校准 + 免费 SimBrief 公开接口 + 纯离线 `d3-geo` 全球/局部 2D 矢量地图 + 免费 Supabase Auth/Snapshot + 可选独立 RLS `sim_telemetry` 通道 + 零重型依赖 Python 轻桥接 + 免费 Vercel + 零云端膨胀 Living Fleet 全量托管、只读公司航网目录 & 动态航网探索器）。
   - 严守 `docs/06_ux_design_principles.md` 全部 **16 条 UX 设计铁律**；全站及备注模板零可见 `AIRAC`；严禁在前端或仓库出现 `service_role` 或真实密钥。
   - 本仓库 Git 署名固定绑定至已核验 GitHub noreply 邮箱；严禁改动/删除用户个人 `routes` 与历史 `Logbook`。

2. **近期关键里程碑**：
   - **P14.1–P19.4**：四级航班号编制宪章、外站单源位置与第五航权 OCC、局部 2D 地图、确定性 Living Fleet 与机身档案、全端去噪与 390px 零叠字/零 `<select>` 压图、新用户开局向导、航线簿三态分层与 5,204 机场探索器、国泰主线 182 架全量机队（含 `B-LQG`）、SW 自动热激活、按运营日排他锁、固定时刻表与 T-45m 截止、隔夜换机与回程 `SimBrief 配载`、双层 Airframe 直绑 + 批量粘贴、SimBrief 官方 `date=DDMMMYY` URL、`Sim Time` 回调保护、离线避俄与西亚南缘走廊引擎、12 条多航段第五航权/经停链 `legs[]`、单腿唯一活跃锁、只读「公司航网」目录切页、过站未来 7 天返程班期选择器 + 全外站同日同号唯一不变量、FIDS 顶栏实时 Sim/LT 同步时钟、客运航线全面提频（5–7 班/周）+ 短途小机/洲际大机两级选机、240 组 AI 机组防分身与轻量中文城市简称。
   - **P20（本轮最新完成，`v20.0`）**：
     - **独立 Python 轻桥接包（`bridge/msfs_bridge/`）**：零第三方依赖标准库核心 `state_machine.py`（精确捕获 `OUT / OFF / TOC / S/C / TOD / ON(-fpm) / IN`、`BLK / FLT`、防跑道颠簸与巡航短暂掉高误报、跨 `00:00Z` 安全进位及 `PAUSED / CRASHED / DISCONNECTED` 告警）、Windows 延迟导入 `simconnect_adapter.py`、双模 `publisher.py`（本地 CORS `http://127.0.0.1:18765/telemetry` + 可选 Supabase RLS 45s 低频/事件即时推送）、确定性 `VHHH → HECA` 与 `--crash` 回放剧本 `mock_replay.py`、可选 `bridge/supabase_telemetry_optional.sql`、`bridge/README.md` 与 4 项 `unittest` 单元测试。
     - **前端纯可选遥测与 OOOI 集成（`telemetryService.ts` & 四处 UI）**：`OFF / LOCAL_POLL / SUPABASE / REPLAY` 四模式（默认 `OFF` 零轮询，缺表静默降级，`>180s` 自动追加 `STALE_HEARTBEAT`）；`HeaderBar` 联机微标与 `Sim Clock` 可选自动同步；`DispatchView` 单行实时指标条、高对比异常告警条与默认折叠 `节点时间 (OOOI / TOC / S/C / TOD)` 抽屉（支持一键回填 `ATD/ATA`、手动记录并无损归档至 `FlightLogEntry.oooi`）；`LogbookView` 展开态展示 `BLK/FLT` 与节点详情（旧记录外观与 `durationMinutes` SSOT 零改动）；`AirlineHubModal` 折叠配置区支持一键导入回放 JSON 与连接测试。

---

## 二、下次开工必读顺序

1. `AGENT.md`
2. `docs/01_data_catalog.md`
3. `docs/02_schedule.md`
4. `docs/03_execution_log.md`
5. `docs/04_review_and_decisions.md`
6. `docs/05_future_simconnect_bridge.md`
7. `docs/06_ux_design_principles.md`
8. `docs/prompts/HANDOFF.md`

---

## 三、待实机验收项与后续方向

- **机长 Mac 端回放验收 & 宿舍 Windows 实机直连**：
  1. 刷新 `https://my-efb.vercel.app` 确认版本角标为 **`v20.0 · <sha>`**；
  2. 在 Mac 运行 `cd bridge && python3 -m msfs_bridge.main --mode mock --export ./vhhh_heca_replay.json`，于 MyEFB「航司与设置 → MSFS 轻桥接 (可选)」点击「导入模拟回放 JSON」，核验顶栏 `REPLAY` 微标、活跃卡实时指标与折叠 OOOI 抽屉一键回填 `ATD/ATA` 及落地归档入日志；
  3. 回到 Windows 电脑后按 `bridge/README.md` 3 步运行直连 MSFS（如需手机远程查看，先在 Supabase 执行 `bridge/supabase_telemetry_optional.sql`）。
- **可选后续迭代方向**：
  - Phase 2 联机增强（如基于真实 SimConnect 经纬度的首页实时飞机图标驱动、Windows 托盘 GUI 与开机自启打包）；
  - 更多航司主线真实机队扩编与开源社区文档完善。
