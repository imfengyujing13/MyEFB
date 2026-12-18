# P10：建立永久 UX 记忆、手机端展开页信息层级重构与字号排版精修

## 背景与目标

基于 iPhone 实机验收与 `docs/feedback/pilot_walkthrough_p09.md` 的走查发现，本轮聚焦三大目标：
1. 将迄今所有实战 UX 经验沉淀为永久项目设计铁律与强制自检门禁，避免同类移动端回归；
2. 重构主界面往返任务展开后的信息层级，做到点开「展开操作 & 详情」零滚动直达当前活跃航段操作，折叠已飞前序航段、移除重复概览卡、将易误触的「回退上一步」移至底部静默位；
3. 移除粗暴全局强制 `16px` 规则，用精致紧凑的航空仪表盘触控胶囊（透明原生 `datetime-local` 覆盖层 + `13–14px` 视觉呈现）与“紧凑只读 + 按需编辑”的航路框终结手机端“傻大粗”输入框，并顺手修补断词、双语地图标题以及 `RoutesView`/`LogbookView` 的 3 项低风险一致性 Bug。

---

## 详细交付要求

### 1. 建立项目永久 UX 记忆与自检门禁（防复发机制）
- 新建 `docs/06_ux_design_principles.md`（不超过 12 条，简短可执行），至少包含：
  1. 行动优先（Action-First）
  2. 三端同步闭环
  3. 手机端视觉克制与字号协调
  4. 防误触隔离
  5. 全局 Sim Clock 一致性
  6. 无异常断词与单一语言洁癖
- 更新根目录 `AGENT.md`：将 `docs/06_ux_design_principles.md` 加入“开工前必读顺序”，并在提交前增加强制自检义务（每次改动 UI 后逐条对照自查，并在 `docs/03_execution_log.md` 写明自查结果）。

### 2. 重构主界面展开页信息层级（`DispatchView.tsx`）
- 严格遵循“机长此刻最想做的事”三段顺序：
  1. **第 1 块 — 当前活跃航段操作（巡航调整 / 过站准备）**：点开后零滚动直接可见。
  2. **第 2 块 — 落地确认与归档（或起飞推出确认）**：紧跟在调整区下方，边界清晰。
  3. **第 3 块 — 联程摘要 / 前序已飞航段（默认折叠为单行紧凑条）**：如 `▸ 已完成去程：CX837 VHHH→CYUL · B-LXS · 14h 17m（点击查看详情与航路）`；同时不再额外渲染与 Hero 卡高度重复的活跃航段概览卡。
- 将 `回退上一步` 从顶部标题栏移至操作面板底部静默次级行（与 `AIRAC` 并排、弱化样式），保留二次确认。

### 3. 精细化手机端表单与字号排版（`index.css` & `DispatchView.tsx`）
- 移除 `index.css` 中对 `< 640px` 所有 `input / textarea / select` 一刀切强制 `16px` 的粗暴规则。
- **日期时间控件（`ETA` / `ATA` / `ATD`）**：视觉展示为精致紧凑的 `13px–14px` 等宽数字胶囊（如 `18 DEC 2026 · 13:09Z`，高度约 `38px–40px`，带日历小图标），上方覆盖透明原生 `<input type="datetime-local">`（仅交互层 `text-[16px]` 防止 iOS 放大屏幕）。
- **下拉选择框（注册号 / 执飞角色）**：`font-sans`、`text-[14px]`、紧凑高度（`h-9 px-3`）。
- **长航路字符串（`Route String`）**：“紧凑只读 + 按需编辑”——默认展示 `12px` 等宽只读框（完整换行、带 `复制` 与 `编辑` 按钮），点击 `编辑` 后切换为 `<textarea>`。
- **执飞备注（`Remarks`）**：`font-sans`、`rows={2}`、`leading-snug`。

### 4. 顺手修复实机截图中发现的细节瑕疵
- 城市名括注（如 `（蒙特利尔）`）与时区标签（如 `(UTC-5)`）统一加 `whitespace-nowrap`。
- `GlobalRouteMap.tsx` 标题栏在中文模式下改为纯中文 `全球航线统计地图`（英文模式下为 `Flight Map Overview`）。

### 5. 顺手修复 `pilot_walkthrough_p09.md` 中的 3 项低风险一致性 Bug
- `RoutesView.tsx`：目的站实时当地时钟统一接入全局 `Sim Clock`；新增自定义航线后航班号前缀复位为 `profile.callsignPrefix` 而非硬编码 `'CX'`。
- `LogbookView.tsx`：手动补录弹窗默认 `ATD / ATA` 跟随 `Sim Clock`；补齐残留硬编码中文的双语词典键。

### 6. 校验、UX 铁律自检与 Git 推送
- 逐条对照 `docs/06_ux_design_principles.md` 自查桌面端（`1440px`）与 iPhone 窄屏（`390px`）逻辑。
- 复测 `.fpl` / `.pln` 解析器与 Sim Clock 进度数学；执行 `git grep` 安全检查；运行 `tsc -b && vite build` 确保零报错。
- 更新 `docs/02_schedule.md`、`docs/03_execution_log.md`（附自检结论）、`docs/prompts/HANDOFF.md`。
- 完成规范提交：`feat: streamline mobile action-first hierarchy, refine input typography and codify UX principles`，并执行 `git push`。
