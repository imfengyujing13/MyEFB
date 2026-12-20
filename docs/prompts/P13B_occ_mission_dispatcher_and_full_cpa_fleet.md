# P13B — OCC 智能排班引擎、独立去/回程 Deadhead 执勤、零付费 AI 桥接与国泰全主力机库

## 任务目标
保持 100% 免费离线核心、不改动 Supabase 表结构、兼容旧版快照无损迁移，并严格遵守 `docs/06_ux_design_principles.md` 全部 15 条铁律，完成以下开发任务：

### 1. 扩充国泰全主力机库与补齐新建机场（幂等无损增量迁移）
- 核查并补齐 `globalAirports.json` & `buildAirports.mjs`：包含中国大陆新机场（`ZBAD`、`ZUTF`、`ZSQD`）及拓展枢纽（`ZBAA, ZSPD, ZSSS, ZUUU, ZUCK, ZLXY, ZHHH, ZPPP, ZUGY, ZWWW, ZYHB, ZSAM, ZJSY, RCTP, EGLL, KLAX, KJFK, LFPG, EDDF, YSSY, KMIA, KIAH, MMMX, LEMD, SBGR, SCEL, SAEZ, HECA, HKJK, GMMN, BIKF`）。
- 扩编国泰多机型机队（保留原有 49 架 A350，增量补充 32 架共 81 架，默认停场 `VHHH`）：
  - `A21N`（8 架）：`B-HPA`–`B-HPH`
  - `A333`（10 架）：`B-LAA`–`B-LAE`、`B-HLO`–`B-HLS`
  - `B77W`（10 架）：`B-KPA/KPB/KPC/KPF/KPM/KPO/KQA/KQB/KQE/KQM`
  - `B748F`（4 架）：`B-LJA`–`B-LJD`
- `storageService.ts` 将 `SEED_CATALOG_VERSION` 升级至 `3`：对已加载 CPA 存量用户按 `registration` 去重增量追加缺失机型，不破坏存量工时/停场/任务/日志。

### 2. 升级航段独立 `crewRole` 与扩展现实航班号护栏
- 支持 `DispatchTask` 去程（`outboundCrewRole`）与回程（`inboundCrewRole`）分别独立配置 `PIC` / `DEADHEAD`（向下兼容既有 `crewRole`），仅 `PIC` 航段计入机长与单机工时。
- 升级 `flightNumberGuard.ts`：扩充国泰大陆/港台/日韩/欧美/澳新现实正班黑名单（保留本地已核准既定映射清晰标注），新增 `suggestSafeFlightPair(airlinePrefix, region, existingRoutes)`。

### 3. 核心纯前端「OCC 智能排班引擎」（`app/src/utils/occScheduler.ts`）
- FTL 疲劳合规与月度配额核算（严格 CAD 371 36h vs 模拟灵活 ≥24h/12h；近 7/28 天滚动工时占 100h 上限；检测外站滞留飞机优先生成接机建议）。
- 6 档精确时长筛选（`1–6h`、`6–8h`、`8–10h`、`10–12h`、`12–14h`、`14–16h` 及 `全部`）+ 空中/轮挡时间口径切换 + 区域/航线来源/执勤模式筛选。
- A/B 类动态拓线池 + 商业需求标签 + 智能配机（优先启封 `00h 00m` 或最久未飞飞机）+ 完整 24h 时刻表与宵禁避让 + 盲盒换一批。

### 4. 界面 1 集成「查看 / 接取任务（OCC 排班抽屉）」+ 零付费 AI 桥接
- 界面 1 标题升级为「运行与签派看板 / Operations & Dispatch」，顶部新增「查看 / 接取任务 / OCC Missions」，空态卡展示休息时长、28 天进度与引导按钮。
- 新建 `OccDispatchModal.tsx`（含 FTL 态势条、筛选器、3–4 张差异化任务方案卡、一键接单签派、去 SimBrief 配载、以及底部折叠的零付费 AI 态势复制与 JSON 派单导入）。

### 5. 校验、15 条 UX 铁律自检、文档同步与 Git 推送
- 验证 32 架新机无重号与幂等迁移、拓展机场库 100% 覆蓋、6 档时长（Flight/Block）产出零冲突航班号、`DH→PIC`/`PIC→DH` 工时归档准确、`.fpl`/`.pln` 零回退。
- 对照 `docs/06_ux_design_principles.md` 15 条铁律自检、`git grep` 安全检查、`tsc -b && vite build` 零报错，同步文档并提交推送。
