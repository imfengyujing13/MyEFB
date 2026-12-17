# P02_global_v2_refactor — Phase 1.5（MyEFB V2.0 全球化与开源社区版重构）

请先按顺序阅读 `AGENT.md`、`docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/04_review_and_decisions.md` 和 `docs/prompts/HANDOFF.md`。

## 本次任务目标

1. **全球商业机场与动态时区数据库（联网拉取并脚本清洗）**
   - 编写一次性构建脚本 `app/scripts/buildAirports.mjs`，从开源机场数据源（优先 `https://raw.githubusercontent.com/mwgg/Airports/master/airports.json`，若不可达则使用 OurAirports 等公开源）拉取全球机场数据。
   - 清洗规则：筛选出具备合法 4 位 ICAO 代码且具备 3 位 IATA 代码（或主要枢纽机场）的商业机场（约 3,500–4,500 个），保留字段：`icao`, `iata`, `name`, `city`, `country`, `lat`, `lon`, `tz`（标准 IANA 时区），输出为精简压缩的 `app/src/data/globalAirports.json`。
   - 确保原有 33 组航线及本次 14 家航司枢纽机场 100% 存在且时区准确。
   - 在 `timeUtils.ts` 中新增基于经纬度的 **Haversine 大圆距离计算函数（单位 NM）**。

2. **顶栏双时钟升级（UTC + 全球任意机场本地时钟）**
   - 改造 `HeaderBar.tsx`：左侧保持 **UTC（Zulu Time）** 主时钟；右侧升级为**可搜索切换的全球机场本地时钟**（默认跟随用户当前的基地机场 Home Base，如 `VHHH` 显示 `UTC+8`）。
   - 支持点击右侧时钟弹出快速搜索框（按 ICAO / IATA / 城市名搜索），选中后实时显示该机场的当地时间与当前 UTC 偏移（自动适配冬/夏令时）。

3. **解耦基地与航司：14 家全球热门航司预设包 + 自定义模式**
   - 重构数据模型与配置（`efb.ts` & `storageService.ts`）：新增 `PilotProfile`（`homeBase`, `activeAirlineId`, `airlineName`, `callsignPrefix`, `themeAccent`）；`Aircraft` 增加 `airlineIcao` / `airlineName` 字段，支持多航司混编与自由添加任意机型。
   - 建立 `app/src/data/airlinePresets.ts`，内置 **14 家全球航司预设包 + 1 个空白自定义模式**：
     CPA(`VHHH`), ANA(`RJTT`), DLH(`EDDF`), UAE(`OMDB`), CSN(`ZGGG`), CCA(`ZBAA`), CES(`ZSPD`), EVA(`RCTP`), SJX(`RCTP`), SIA(`WSSS`), PAL(`RPLL`), BAW(`EGLL`), QTR(`OTHH`), QFA(`YSSY`), Custom。
   - 在顶栏新增 **「航司与基地设置 / Airline & Hub」** 入口：支持切换基地机场、一键加载/追加某家航司预设包（支持“追加合并”而不强制清空现有飞行日志）。
   - 平滑数据迁移：确保 Phase 0/1 的 `localStorage` 数据无缝兼容升级。

4. **可扩展多语言引擎（i18n：首发中英双语，预留西/葡/阿语架构）**
   - 在 `app/src/i18n/` 下建立轻量、强类型的国际化系统：完整实现 `zh-CN` 与 `en`，并在类型与结构上预留 `es`、`pt`、`ar`（含 `<html dir="rtl" | "ltr">` 自动切换机制）。
   - 在顶栏右侧增加 **`中文 / EN`** 切换按钮并持久化到 `localStorage`。

5. **校验、文档同步与 Git 提交**
   - 运行机场清洗脚本并校验生成文件体积与关键枢纽时区准确性。
   - 运行 `tsc -b && vite build` 确保零报错，复测 `.fpl` / `.pln` 解析器。
   - 更新 `docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/prompts/HANDOFF.md`。
   - 完成规范 Git 提交：`feat: upgrade MyEFB to v2.0 global airports, 14 airline presets and extensible i18n`。
