# P14.2 — 国泰运控「四级航班号编制宪章」、3 位数余量台账与 OCC 零出错监理门禁

请先按顺序阅读 AGENT.md、docs/01_data_catalog.md、docs/02_schedule.md、docs/03_execution_log.md、docs/04_review_and_decisions.md、docs/06_ux_design_principles.md 和 docs/prompts/HANDOFF.md。

请将本指令归档为 `docs/prompts/P14_2_four_tier_flight_numbering_and_occ_audit.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-011`（确立国泰运控「四级航班号编制宪章」：按战略价值、客流密度、经济效益与货客属性区分 Tier 1 3位数正班 / Tier 2 `2100–2999` 加密加班 / Tier 3 `1100–1999` 区域支线 / Tier 4 `001–099` 货机，并建立 OCC 发派防错监理门禁），更新 `docs/06_ux_design_principles.md` 原则 15 补充四级分级规范，随后完成以下 6 项精准改造与全量压测：

### 1. 升级 `flightNumberGuard.ts` 为「四级动态发号器 + 现实客/货双黑名单 + 余量台账」
- **补全现实国泰全货机黑名单（`001–099` 与常用货机加班段）**：在现有客运黑名单基础上，补充国泰现役/常用货机主干号段（如 `CX002/004/006/007/011/017/025/037/038/043/044/045/046/067/068/080/081/084/085/086/088/096/098`），以及客运补漏号（如 `CX237/238/239`、`CX412/415/423/424/449`、`CX509`、`CX601/603/605/611/612/623/624/631/632/633/634/675/676/709/741/779/780/781/791/792`、`CX820/825/858/860/861/868/869/890/891/893/899`、`CX966/988/994/995/996/997/998`），确保客运与货运均零撞号。
- **定义四级航班号类型与发号器**：
  - 类型 `FlightNumberTier = 'TIER1_FLAGSHIP' | 'TIER2_EXTRA' | 'TIER3_REGIONAL' | 'TIER4_CARGO'`
  - 新增 `classifyFlightNumberTier(params)` 确定性评级引擎：
    1. **`TIER4_CARGO`**：货机机型（`B748F` 等）或货运需求（`货运刚需` / `工业旺季`）→ 优先分配 **`CX001–099`**（3 位补零格式如 `CX015 / CX016`）；若货机旺季加密或 `0xx` 满额，自动使用 **`CX2001–2098`** / **`CX3001–3298`**。
    2. **`TIER1_FLAGSHIP`**：① 洲际长途新航点（B 类、`≥ 3,500 NM` 或 `≥ 8h`）及第五航权航线；② 现实低频非饱和洲际线；③ 区域一级核心枢纽高收益首班 → 优先分配对应大区干净 **3 位数 `CX100–999`**（`1xx` 大洋洲、`2xx` 欧洲、`4xx` 台韩、`5xx` 日本、`6xx/7xx` 东南亚/中东/非洲、`8xx` 美洲、`9xx` 菲律宾）；**仅当该大区 3 位数真正用满时，才安全溢出至 `2xxx`**。
    3. **`TIER2_EXTRA`**：① 现实班次已高度饱和的超级干线加密（A 类：`EGLL`、`KJFK`、`KLAX`、`LFPG`、`EDDF`、`YSSY`、`RCTP`、`ZBAA`、`ZBAD`、`ZSPD`、`ZSSS`、`RJAA`/`RJTT` 旺季加班等）；② 旅游旺季/商旅会议临时加班 → 分配 **`CX2100–2999`**（后三位严格沿用对应大区）。
    4. **`TIER3_REGIONAL`**：① 中国大陆省会及二三线新开支线（`ZUUU`/`ZUTF`/`ZUCK`/`ZLXY`/`ZHHH`/`ZPPP`/`ZUGY`/`ZWWW`/`ZYHB`/`ZSAM`/`ZJSY`/`ZSQD` 等）；② 东南亚/日韩/菲律宾次级旅游与海岛支线、固定刚需但低客流/低收益支线 → 分配 **`CX1100–1999`**（后三位严格沿用对应大区，如大陆/菲律宾 `19xx`、东南亚 `16xx`、日本 `15xx`、台韩 `14xx`）。
  - 升级 `suggestSafeFlightPair(airlinePrefix, region, existingRoutes, options?: { tier?: FlightNumberTier; excludeNumbers?: Set<string> })`：严格按上述四级号段生成**奇数去程 / 偶数回程**，自动跳过全部黑名单、本地已有航线与 `excludeNumbers` 批次占用集合。
- **新增 3 位数号段余量台账函数 `getThreeDigitSlotLedger(routes)`**：统计当前全网及各大区（北美/欧洲/大洋洲/日本/台韩/东南亚中东非/菲律宾）3 位数正班已用组数与剩余可用组数（扣除现实黑名单后），供界面展示。

### 2. 更新 36 组国泰内置航线库（`seedData.ts`、`airlinePresets.ts`、`docs/01_data_catalog.md`）
按经审核的零冲突四级总账全量更新内置 36 组 CPA 航线（并标注每条航线的 `flightTier?: FlightNumberTier`）：
- **北美 Tier 1（7 组）**：`PHNL CX809/CX808`、`KBOS CX815/CX816`、`CYVR CX821/CX822`、`CYUL CX835/CX836`、`KSEA CX855/CX856`、`KAUS CX863/CX864`、`KDFW CX875/CX876`
- **欧洲 Tier 1（9 组，归回 `2xx`）**：`EKCH CX205/CX206`、`LOWW CX211/CX212`、`LPPT CX221/CX222`、`EIDW CX225/CX226`、`LTFM CX241/CX242`、`LGAV CX245/CX246`、`ENGM CX265/CX266`、`ESSA CX275/CX276`、`EFHK CX281/CX282`
- **非洲 / 大洋洲 Tier 1（3 组）**：`FACT CX743/CX744`、`YBCS CX147/CX146`、`NZAA CX185/CX186`
- **东亚 / 东南亚一级枢纽 Tier 1（8 组）**：`RJAA CX517/CX518`、`RJTT CX545/CX546`、`RJBB CX561/CX562`、`RKSI CX435/CX436`、`WSSS CX651/CX652`、`WMKK CX621/CX622`、`VTBS CX615/CX616`、`RPLL CX915/CX916`
- **次级旅游与区域支线 Tier 3（9 组）**：`RJGG CX1535/CX1536`、`RJFF CX1515/CX1516`、`RJCC CX1583/CX1584`、`WBKK CX1637/CX1638`、`VTSP CX1657/CX1658`、`VTCC CX1667/CX1668`、`VVNB CX1677/CX1678`、`VVPQ CX1687/CX1688`、`RPVM CX1927/CX1928`

### 3. 幂等平滑迁移至 `SEED_CATALOG_VERSION = 5`（`storageService.ts` & `App.tsx`）
- 仅对 CPA 存量快照中仍匹配 v4（`CX2xxx`）或更早内置默认号的 34 组内置航线自动平滑更新为上述 Tier 1 / Tier 3 新号，并附带 `flightTier`；
- **严格保护**：`PHNL CX809/CX808`、`YBCS CX147/CX146`、任何用户手动编辑过的自定义航线、所有活跃执飞中任务、所有已归档 `Logbook` 日志及机队工时**100% 保持原样不动**；从 Supabase 拉取 v4 旧快照完成升级后自动回写云端。

### 4. 严谨监督 OCC 智能发派引擎（`occScheduler.ts` — 零出错硬门禁）
对 `occScheduler.ts` 实施严格的运控合规审查与加固：
1. **一城一号落库锁死**：若选中目的地已存在于用户 `Routes` 库中（且非临时的 `TIER2_EXTRA` 旺季加班/货机切换），必须严格复用 `Routes` 中已锁定的双向航班号，绝不重复另起新号。
2. **动态拓线精准定级**：
   - B 类新航点与第五航权（如 `KMIA`、`KIAH`、`MMMX`、`SBGR`、`SAEZ`、`SCEL`、`HECA`、`HKJK`、`GMMN`、`BIKF` 等）自动定级为 **`TIER1_FLAGSHIP`**（分配干净 3 位数）；
   - A 类超级干线加密（`EGLL`、`KJFK`、`KLAX`、`LFPG`、`EDDF`、`YSSY`、`RCTP`、`ZBAA`、`ZBAD`、`ZSPD`、`ZSSS` 等）自动定级为 **`TIER2_EXTRA`**（分配 `CX2xxx`）；
   - 中国大陆省会/旅游支线（`ZUUU`/`ZUTF`/`ZUCK`/`ZLXY`/`ZHHH`/`ZPPP`/`ZUGY`/`ZWWW`/`ZYHB`/`ZSAM`/`ZJSY`/`ZSQD` 等）自动定级为 **`TIER3_REGIONAL`**（分配 `CX19xx`）；
   - 全部 `B748F` / 货运刚需自动定级为 **`TIER4_CARGO`**（优先分配 `CX0xx`）。
3. **强制发派前防错守卫（Hard Gate）**：在生成每批次 3–4 张方案卡时，维护批次级 `batchUsedNumbers` 集合，对每张卡片的去程与回程航班号强制执行二次复核（校验：非黑名单跨站冲突 + 非活跃任务冲突 + 非同批重号 + 严格奇偶合规 + 区域号段匹配），任何不合规号码自动重新抽号，绝不把错误航班号放行到前端 UI。
4. **经济效益与分级透出**：在 `OccMissionOffer` 上附带 `flightTier` 与简洁经济效益/客流评级标签（如 `Tier 1 旗舰正班 · 高收益`、`Tier 2 干线加密 · 高峰满载`、`Tier 3 区域支线 · 刚需保底`、`Tier 4 全货机 · 货运刚需`）。

### 5. 克制清晰的前端可视化（`OccDispatchModal.tsx` & `RoutesView.tsx`）
- **OCC 方案卡**：在航班号旁展示紧凑柔和的 Tier 级别小徽章（如 `T1 正班` / `T2 加班` / `T3 支线` / `T4 货机`），让机长一眼理解经理定号依据；不增加卡片高度和文字堆砌。
- **3 位数号段余量台账**：在 `RoutesView.tsx` 筛选栏下方提供一个**默认折叠**的极简一行入口 `▸ 3 位数正班号段台账（已分配 X / Y 组）`，点击展开可清晰查看各大区 3 位数已用与剩余容量，透明可审计。
- 全部新增文案完整接入 `zh-CN.ts` 与 `en.ts`。

### 6. 全矩阵自动化压测、15 条 UX 铁律自检与 Git 推送
- 编写并运行严格的压力测试脚本 `verify_p14_2.mjs`，强制验证 6 项铁证（36 组内置航线审计、v4→v5 幂等迁移、OCC 全矩阵高压测试、3 位数号段溢出测试、号段台账数学准确性、`.fpl`/`.pln`/SimBrief 回归护航）。
- 逐条对照 `docs/06_ux_design_principles.md`（15 条铁律）执行桌面（`1440px`）与 iPhone（`390px`）自检并写入 `docs/03_execution_log.md`。
- 执行 `git grep --cached` 安全检查确保零敏感凭据；运行 `tsc -b && vite build` 确认零报错。
- 更新 `docs/02_schedule.md`、`docs/03_execution_log.md` 与 `docs/prompts/HANDOFF.md`，规范提交：`feat: implement 4-tier CX flight numbering charter, slot ledger and strict OCC dispatch guard`，并执行 `git push` 触发 Vercel 自动更新 `my-efb.vercel.app`。
