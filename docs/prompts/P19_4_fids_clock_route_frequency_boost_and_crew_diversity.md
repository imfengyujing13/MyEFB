# P19.4 — FIDS 实时时钟、客运航线全面提频、按航程分级选机与 AI 机组防分身

请先按顺序阅读 `AGENT.md`、`docs/01_data_catalog.md`、`docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/04_review_and_decisions.md`、`docs/06_ux_design_principles.md` 和 `docs/prompts/HANDOFF.md`。

重要提醒：
1. 严禁修改本仓库的 `git config user.name` / `user.email`（继续保持当前 GitHub noreply 署名）。
2. 用户个人 `routes` 为手动收录数据，**严禁删除、清理、重置或改动其中任何一条航线**。

请将本指令归档为 `docs/prompts/P19_4_fids_clock_route_frequency_boost_and_crew_diversity.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-023`（确立“FIDS 顶栏实时 Sim/LT 同步时钟 + 航线频次提升至每日/每周 5–6 班 + 短途小机/洲际大机弹性配机 + AI 机组防分身轮转”），严格遵守 `docs/06_ux_design_principles.md` 全部 16 条铁律（100% 免费离线、零新增 npm 依赖、不改 Supabase 表结构、绝不向 `Logbook` 写入 AI 假记录、零可见 `AIRAC`、严格 24h 制且零时区统一 `UTC+0`、移动端 390px 零叠字零 `<select>` 压图标、简洁专业航空微文案），完成以下 5 项任务：

### 1. `FidsBoardModal.tsx` 顶栏同步 `Sim Time` & `LT` 时钟
- 在 `FidsBoardModal` 标题栏（标题与右上角 `×` 关闭按钮之间）新增紧凑实时时钟组，直接复用应用层 `simNowMs` 与 `simClock` 状态（每秒跳动）：
  - 展示 **`SIM` / `REAL` 状态微标** + **严格 24h UTC（含日期，如 `27 DEC 07:30:12Z`）**；
  - 展示 **当前大屏机场 `LT` 与偏移（如 `VHHH 15:30 LT · UTC+8`）**；若当前切换至外站大屏（`!== homeBaseIcao`），附一行/副标精简基地 `VHHH LT` 对照；零时区严格格式化为 `UTC+0`。
  - 桌面 `1440px` 单行清爽排布；iPhone `390px` 下自动置于标题下方极简一行，确保零叠字零溢屏。

### 2. 全面提升客运航线周频次（淘汰低频 2 班/周）+「短途小机 / 洲际大机」弹性配机（`scheduleTimetableEngine.ts`）
- **全面审计并提升低频客运航线（覆盖核心正班 + 背景托管 + 合并的个人收录直飞航线；严禁写入或改动用户个人 `routes`）**：
  - 将此前仅 `2` 班/周（或 `2–3` 班/周）的直飞客运航线系统性提频：
    - 核心干线、重要直飞门户及高价值直达航点（包含 **`HECA`、`KEWR`、`KLGA`** 等已存在于背景池或个人收录中的直飞航点）：优先排为 **每日 1 班（7x/周）或每周 5–6 班**；
    - 其余区域与中/远程客运直飞航点：原则上提升至 **每周 5–7 班**（仅当 182 架机队运力受真实物理排班上限约束时，允许个别超远程低优先级航点降为 4–5 班/周，**并在汇报中明确列出最终仍 `< 5` 班/周的航点清单及具体原因**，避免无声回退到 2 班/周）；
    - 注意：`KLGA` 仅在用户/背景池已存在时保留并提频（不删改用户航线）；货运航线与 12 条多航段第五航权链维持合理周频次且不挤占客运洲际宽体机。
- **强化「按航程分级选机」以释放宽体运力**：
  - 改造 `scheduleTimetableEngine.ts` 的尾号指派排序权重：
    - **短途区域线（`≤ 4.5h`）**：优先使用 **`A21N` → `B773` → `A333`**（严格压低 `A359 / A35K / B77W` 参与短途航班的权重，除非区域池全部忙碌且有富余长途机空闲）；
    - **中程线（`4.5–7.5h`）**：优先使用 **`A333` → `B773`（限 `≤ 3,750 NM`）→ `A359`**；
    - **远程/超远程洲际线（`> 7.5h`）**：集中由 **`A359 / A35K / B77W`**（按航程与机队负荷率均衡轮转）执飞；
    - **货运线**：维持仅由 **`B748F / B744F`**（`TIER4_CARGO`）执飞。
  - 在保持 **单机零重叠、防瞬移、`MAINT` 定检备机约 `5%–8%`、同运营日同航班号严格唯一（`P19.3.1` 硬不变量）** 的前提下，尽可能提高机队满载灵活性；确保 `buildCompanyNetworkDirectory` 准确反映提频后的真实周班次（如 `每周 5 班` / `每周 6 班` / `每日 1 班`）。
  - **性能保护**：控制提频后的 182 机主滚动窗口计算开销（冷算目标 `< 100ms`，热缓存 `< 1ms`），必要时优化索引/分桶。

### 3. 扩充 AI 机组池并消除同时段“机组飞多机分身”（`livingFleetEngine.ts` & `scheduleTimetableEngine.ts`）
- 扩充国际化、多航司友好的确定性 AI 机组池（例如 `>= 120–160` 组不同机长 + 副驾组合，按真实轮转足以覆盖在飞 + 过站机队，零个人化硬编码）；
- 在排班或分配 `crewLabel` 时加入轻量时间冲突校验：**同一时刻处于空中/过站的两架不同飞机尽量不分配同一组 AI 机长姓名**（在 `FIDS` `6h` 窗口的同期在飞航班中消除 `Capt. J. Fraser / FO K. Chow` 同时执飞 `CX1681`、`CX2403`、`CX2621` 的“分身”现象）。

### 4. 顺手补齐 FIDS 常见英文城市名中文简称（轻量）
- 检查 `PGUM`、`RCTP`、`ZMUB` 等常见航点在中文字幕下是否直接显示英文（如 `Agana`、`Taipei`、`Ulan Bator`），在不膨胀包体积的前提下补齐常用中文城市名（如 `关岛`、`台北`、`乌兰巴托`），并在 `CompanyNetworkPanel` / `FidsBoardModal` 一致呈现。

### 5. 版本号升至 `v19.4`、校验 `verify_p19_4.mjs` + 全量回归 + 推送
- `vite.config.ts` 升级 `__APP_VERSION__ = 'v19.4'`；同步更新 `zh-CN.ts`、`en.ts` 与 `App.tsx`、`AirlineHubModal.tsx` 回退版本字串。
- 编写并运行 `verify_p19_4.mjs`，验证以下硬断言：
  1. **频次提升验证**：在含 `HECA`、`KEWR`、`KLGA` 及 140 条模拟个人航线的场景下，验证 `HECA`、`KEWR`、`KLGA` 均达到 **5–7 班/周**；统计并汇报所有客运直飞航点的周频次分布（`7/6/5/<5` 各有多少条）以及仍 `< 5` 班/周的原因（如有）；
  2. **机型分级与利用率验证**：验证在 3 个时间截面（`07:48Z / 14:00Z / 22:00Z`）下，短途线（`≤ 4.5h`）中 `A21N / B773 / A333` 占比显著高于宽体远程机（目标 `>= 80%`），洲际线（`> 7.5h`）100% 由远程宽体/货机执飞，8 机型全部活跃、`MAINT` 保持约 `5%–8%`；
  3. **AI 机组防分身验证**：扫描 `VHHH` 任意同期空中在飞航班集合，断言 **0 组** 同一 `crewLabel` 同时执飞两架及以上空中飞机；
  4. **单日唯一不变量与性能**：全外站扫描保持 P19.3.1 硬不变量（0 同日重号、0 `<6h` 孪生、0 黑名单冲突、0 俄领空点入界），记录冷算耗时与热缓存耗时；
  5. **FIDS 时钟与文案检查**：静态/逻辑核验 `FidsBoardModal` 接入实时 `simNowMs` 与 station `LT`（严格 24h、`UTC+0`），零 `AIRAC`、零 `<select>` 压图；
  6. **全量回归与构建推送**：兼容重跑 `verify_p19_3_1.mjs` 至 `verify_p16.mjs` 全部通过（如因机队频次提高导致旧测试中的班次上限/耗时断言需要调整，请逐项说明）；`npm --prefix app run build` 零报错且 `dist/sw.js` 含 `v19.4`；`git grep --cached` 零敏感凭据；更新 `docs/02_schedule.md`、`docs/03_execution_log.md`（含 16 条 UX 铁律自检）与 `docs/prompts/HANDOFF.md`；提交：`feat: add live FIDS clock, boost passenger route frequencies with fleet-tier matching and deconflict AI crews`，并 `git push origin main`。
