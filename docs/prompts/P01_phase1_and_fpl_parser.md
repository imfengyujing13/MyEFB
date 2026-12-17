# P01_phase1_and_fpl_parser — Phase 1 核心体验打磨 + SimBrief/MSFS 飞行计划解析

请先按顺序阅读 `AGENT.md`、`docs/02_schedule.md`、`docs/03_execution_log.md` 和 `docs/prompts/HANDOFF.md`，然后执行 **Phase 1（核心体验打磨 + SimBrief/MSFS 飞行计划解析）** 开发任务。

## 本次任务目标

1. **开发 `.fpl` 与 `.pln` 飞行计划解析器（基于真实样本）**
   - 读取 `samples/flps/VHHHYBCS01.fpl` 和 `samples/flps/VHHHYBCS_M24_16Dec26.pln` 的实际结构，在 `app/src/utils/flightPlanParser.ts` 中编写严格兼容这两种格式的纯前端解析器（不上传后端，纯浏览器 FileReader 解析）。
   - 提取字段包括：航班号（若为 `CPAxxx` 自动规范或提示对应 `CXxxx`）、起飞/到达/备降机场 ICAO（`ADEP` / `ADES` / `ALTN`）、AIRAC 周期（如 `2609`/`2612`）、离场跑道与 SID（如 `.pln` 中的 `DALO1A`）、完整航路字符串（Route String）、以及可读取的燃油/载重备注。
   - 在 **新建签派弹窗（DispatchModal）** 和 **历史日志手动补录（LogbookView）** 顶部加入「拖入或选择 `.fpl` / `.pln` 文件自动填表」区域；解析成功后自动填入表单，若起降机场命中 33 组航线库则自动关联对应航线，且所有字段仍支持用户手动微调。

2. **签派与过站时间机打磨（DispatchView）**
   - 在 `ATD`、`ATA`、回程 `ATD`/`ATA` 时间输入框旁增加 **`NOW (UTC)`** 一键填入当前 UTC 时间的按钮。
   - 完善跨 UTC 零点的时间差计算逻辑，确保 13–16 小时跨日飞行能准确计算空中耗时（Airborne Time），防止出现负值或跨日错乱。
   - 在 `TURNAROUND`（外站过站中）卡片上，醒目展示**当前已过站时长**，并确保修改过站预设（90m / 2h / 12h / 16h / 24h / 自定义）时，实时同步更新回程建议登机时间（ETD - 45m）与回程 ETD（UTC + 外站当地时间双显）。

3. **机队中心与轮转闭环优化（FleetView）**
   - 核验状态联动：去程落地（进入 `TURNAROUND`）时，自动将该注册号飞机的当前停场位置更新为目的站（如 `YBCS`），并累加去程工时与 1 个起降架次；回程落地（进入 `COMPLETED`）时，自动更新回 `VHHH`，并累加回程工时与 1 个起降架次。
   - 增加筛选开关：**「全部机队 (49)」/「活跃执飞 / 外站停靠」**，并支持按“累计工时降序”排序，方便快速定位常用主力机（如 `B-LXS`）。

4. **多版本航路日志增强（LogbookView）**
   - 每条历史执飞记录增加可选**航路标签**（如 `标准航路`、`延长绕飞`、`备降/改航`、`测试`）和**备降场（ALTN）**展示。
   - 支持点击任意航班号（如 `CX146`）快速筛选出该航班历史上所有不同 AIRAC 版本与不同航路的执飞记录进行对比，并保留一键复制航路字符串到 SimBrief 的按钮。

5. **校验、文档同步与 Git 提交**
   - 使用 `samples/flps/VHHHYBCS01.fpl` 和 `samples/flps/VHHHYBCS_M24_16Dec26.pln` 的内容编写或运行单元测试/校验脚本，确认解析结果 100% 准确。
   - 执行 `tsc -b && vite build` 确保零报错。
   - 更新 `docs/02_schedule.md`（勾选 Phase 1 完成项）、追加 `docs/03_execution_log.md`、刷新 `docs/prompts/HANDOFF.md`。
   - 执行规范 Git 提交：`feat: complete phase 1 workflow polish and simbrief fpl/pln parser`（确保 `samples/` 依然被 `.gitignore` 忽略，不入库）。
