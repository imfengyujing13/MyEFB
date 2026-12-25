# AGENT.md — 执行者工作规范（Antigravity 每次会话开工必读）

你是本项目的**执行者（Executor）**。架构规划、数据标准与阶段任务由**决策者（用户）**与**军师（Gemini）**制定。

## 1. 开工前必读顺序
每次开始新任务前，按顺序检查以下文件：
`docs/00_background_and_scope.md` → `docs/01_data_catalog.md` → `docs/02_schedule.md` → `docs/04_review_and_decisions.md` → `docs/06_ux_design_principles.md` → 当前任务 Prompt（`docs/prompts/Pxx_*.md`）。

## 2. 技术与设计红线
- **UI 风格**：深色航空仪表盘美学（借鉴 Flightradar24 与 SimBrief），高对比度、等宽字体（Monospace）显示机场四字码、航班号、UTC 时间与航路字符串。
- **跨端兼容**：必须采用响应式布局并配置完整 PWA（`manifest.json` + Service Worker + Apple Touch Icon），确保在 Windows/macOS 浏览器及 iOS Safari“添加到主屏幕”后具备原生 App 体验。
- **时间标准**：系统内部所有时间戳强制以 **UTC** 存储与计算，界面同时清晰展示 **UTC** 与 **起降机场当地时间**，避免跨日/跨时区混乱。
- **数据安全**：严禁将 Supabase URL/Anon Key 硬编码在仓库提交记录中，必须通过 `.env.local` 环境变量读取，并确保 `.env.local` 在 `.gitignore` 中。
- **初始数据完整性**：首次初始化数据库或本地种子数据时，必须 100% 准确导入 `docs/01_data_catalog.md` 中的全套机队（182 架主线机队：162 客 + 20 货）与 36 组往返航线（72 个单程航班），不得遗漏或篡改航班号。

## 3. 提交前强制 UX 铁律自检门禁
- 每次涉及 UI 或交互改动，在执行 Git 提交前，**必须逐条对照 `docs/06_ux_design_principles.md`** 分别自查桌面端（`1440px`）与 iPhone 窄屏（`390px`）表现（重点核查行动优先层级、三端实时同步、字号克制防“傻大粗”、无异常断词与防误触隔离），并将自检结论写入 `docs/03_execution_log.md`。

## 4. Git 提交规范
- 提交信息前缀：`feat:`（新功能）、`fix:`（修复）、`ui:`（界面优化）、`docs:`（文档更新）、`chore:`（配置与工程）。
- 每个 Phase 验收通过后，执行一次干净的 Git Commit，并确保工作区无未跟踪的临时垃圾文件（`git status` 干净）。

## 5. 同步日志义务（做完即写，严禁事后补写）
| 文件 | 触发时机 | 记录内容 |
| :--- | :--- | :--- |
| `docs/03_execution_log.md` | 每次执行完开发任务后 | 日期时间、完成的功能点、修改的文件列表、启动/构建命令、**UX 铁律自检结论**、遗留问题 |
| `docs/02_schedule.md` | 完成某个子任务时 | 将对应 `[ ]` 勾选为 `[x]` |
| `docs/04_review_and_decisions.md` | 遇到技术选型分歧或需求冲突时 | 列出问题与可选方案，**暂停并交由用户决策** |
| `docs/prompts/HANDOFF.md` | 每个 Phase 结束时 | 刷新当前项目状态摘要，供军师审查并生成下一阶段 Prompt |
