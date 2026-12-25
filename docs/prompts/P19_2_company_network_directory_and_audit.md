# P19.2 — 只读「公司航网」目录、`VGHS` 坐标补齐、长途过夜休整策略与全量航网审计

> 归档日期：2026-12-25  
> 关联决策：`DEC-020`

---

### 任务指令原文

请先按顺序阅读 AGENT.md、docs/01_data_catalog.md、docs/02_schedule.md、docs/03_execution_log.md、docs/04_review_and_decisions.md、docs/06_ux_design_principles.md 和 docs/prompts/HANDOFF.md。

重要提醒：严禁修改本仓库的 git config user.name / user.email（保持当前 GitHub noreply 署名）。

请将本指令归档为 `docs/prompts/P19_2_company_network_directory_and_audit.md`，在 `docs/04_review_and_decisions.md` 追加 `DEC-020`，严格遵守 `docs/06_ux_design_principles.md` 全部 16 条铁律（零新增 npm 依赖、不改 Supabase 表结构、绝不向用户个人 `routes` 批量灌入未飞背景航线、零可见 AIRAC、严格 24h 制且零时区统一 `UTC+0`、移动端 390px 零叠字零 `<select>` 压图、简洁专业航空微文案），完成以下 5 项任务：

### 1. 补齐缺失航点坐标与全量公司航网清单审计
- 核查并补全 `globalAirports.json` 中缺失的香港出发重点机场（至少包含 P19.1 跳过的 `VGHS` 达卡，并核对当前背景池中全部客运/货运机场是否存在遗漏、坐标或 IANA 时区错误，同步纳入 `scheduleTimetableEngine.ts`）。
- 在 `docs/01_data_catalog.md` 输出一份清晰可读的 **「香港（VHHH）全规模背景托管航网总表」**，分别列出：核心正班（36 组）、第五航权/经停联程（12 条）、客运背景扩展（含 `VGHS` 等全部航点及日班次/主配机型/走廊标签）、全货机骨干网络（全部货运航点及日班次）。

### 2. 在 `RoutesView.tsx` 新增只读「公司航网」切页（零云端膨胀）
- 将 `航线簿` 顶部切换条升级为简洁紧凑的 3 项分段（确保 390px iPhone 竖屏单行清晰无挤字）：**`我的航线簿` | `公司航网` | `探索航网`**（`CAREER` 模式下默认或快捷切换，仅展示在 `livingFleetEnabled` 开启或航司职业模式下）。
- `公司航网` 数据源直接读取 `scheduleTimetableEngine`（**不写入个人 `routes` 或云端**），顶部展示简洁汇总：`香港出发 X 个客运航点 · Y 个货运航点 · Z 条联程 · 日均约 W 班`，支持按 `全部 / 客运 / 货运 / 联程`、大区、机型与关键词筛选；
- 每张航网卡清晰展示：`VHHH ↔ 目的站` + 城市 + 单程参考距离/航时 + 走廊微标（如 `中亚绕飞` / `北太平洋`）+ 每日/每周班次与主力机型（如 `每日 3 班 · A333/B773`）+ 来源微标（`正班 / 背景托管 / 联程 / 已收录`）；操作按钮提供 **`详情`**（复用局部 2D 地图 `RouteDetailModal`）、**`★ 收录`**（手动收入我的航线簿）与 **`去接班`**（跳转至 `OCC 班表接班` 或 `FIDS` 对应目的地）。

### 3. 核验并微调高频长途线默认过夜休整策略
- 核查 `occScheduler.ts` 中 `resolveOvernightReturnAlignment`：对用户本人执飞的长途洲际往返（单程 `> 6h`），即使该航线每日 2–4 班，也优先默认匹配 `>= 22h–28h`（至少次日休息充分后）的固定回程班次，并在展开态中依然允许用户手动改选较早同日/次晨的 `>= 14h` 班次（AI 托管机队仍保持高利用率快速轮转不受影响）。

### 4. 版本号升至 `v19.2` 与双语同步
- `vite.config.ts` 升级 `__APP_VERSION__ = 'v19.2'`；完整同步 `zh-CN.ts` 与 `en.ts`，更新 `App.tsx` 回退版本字串。

### 5. 校验、回归与推送
- 编写并运行 `verify_p19_2.mjs`，验证：① `VGHS` 坐标/时区有效且已进入背景班表；② `公司航网` 统计接口准确输出全部客/货/联程航点且未污染用户 `routes`；③ 用户长途往返默认回程过站满足 `>= 22h`（仍可选较早固定班次）；④ 390px 顶部三切页无冗余文案、零 AIRAC、零 `<select>` 压图；
- 兼容重跑 `verify_p19_1.mjs` 至 `verify_p16.mjs` 全部通过；
- 运行 `npm --prefix app run build` 零报错且 `dist/sw.js` 含 `v19.2`；执行 `git grep --cached` 确认零敏感凭据；
- 更新 `docs/02_schedule.md`、`docs/03_execution_log.md`（附 16 条 UX 铁律自检）与 `docs/prompts/HANDOFF.md`，提交：`feat: expose read-only full company network directory, add VGHS and audit long-haul layover defaults`，并 `git push origin main`。
