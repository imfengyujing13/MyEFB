# P16.1 — 全端界面去噪、iPhone 390px 叠字/压字修复、OCC 紧凑折叠卡与专业航空微文案升级

## 背景与目标
基于 iPhone 390px 实机截图反馈，重点解决 OCC 方案卡标题行叠字、`<select>` 内嵌图标压住注册号、零时区显示 `LT UTC`、载荷条被省略号硬裁、OCC 单卡过长及全站保留较多开发期“说明书废话”的问题。

同步在 `docs/06_ux_design_principles.md` 新增 **原则 16 — 零重叠、渐进折叠与专业航空微文案**。

---

## 本次 4 项整顿任务

### 1. 根治 iPhone 390px 重叠与截断 Bug（最高优先级）
- **`OccDispatchModal.tsx` 航线标题行叠字修复**：采用弹性双行布局（第 1 行 `[A]` + `VHHH ↔ EGLL` + 右侧 `shrink-0` 等宽航班号；第 2 行 `min-w-0` 城市名 + 距离/航时 + Tier 徽章，支持 `flex-wrap` 自动换行）。
- **全站 `<select>` 图标压字排查修复**：彻底移除或拉宽 `<select>` 左侧覆盖图标，避免在 iOS Safari 下与注册号/选项文字重叠。
- **载荷截断与零时区显示修复**：载荷摘要改为 `flex-wrap` 柔和换行不截断；修复 `timeUtils.ts` / `OccDispatchModal.tsx` 零时区 `UTC` 偏移统一输出为 `UTC+0`（如 `12-22 21:00 LT (UTC+0)`）。

### 2. OCC 方案卡「默认紧凑 + 按需展开详情」重构（`OccDispatchModal.tsx`）
- **默认收起态**（390px 一屏可清晰扫视约 2 张卡）：
  - 航线 + 航班号 + 城市 + 距离/航时 + 单枚精炼性质/Tier 徽章（合并冗余 4 枚堆叠徽章）；
  - 单行/柔和换行关键摘要：`A35K · B-LXA` · `ETD 22 DEC 08:15Z` · 载荷 `300 PAX / 12.7T / CI 38`；
  - 底部紧凑操作行：`接单签派` + `SimBrief` + `▾ 详情`。
- **展开详情态（默认折叠）**：完整 24h 时刻表（报到/去程/过站/回程/FDP）、执勤模式与机号选择（含交接摘要）、走廊建议、宵禁/限制、`存入航线簿` / `带入历史航路` 复选框。
- **清理每卡重复说明书**：移除每卡重复的 FTL 休息长句蓝框（仅留精简 `推荐 DH→PIC` 徽章）；移除卡底 2 行未绑定 Airframe 长提示（改在展开态或 `SimBrief` 旁保留极简提示）。

### 3. 全站清理“开发期说明书废话”并升级专业航空用语
- 删减四大视图与各弹窗的长段副标题与解释性废话，统一简洁专业的中英双语航空运控微文案（`运行看板 / Ops Board`、`OCC 排班 / OCC Roster`、`机队 / Fleet`、`日志 / Logbook`、`接单签派 / Accept`、`SimBrief`、`存入航线簿 / Save Route`、`展开 / Expand`、`收起 / Collapse`、`确认落地 / Confirm Landing`、`拉取 OFP / Fetch OFP`、`航司生态 / Living Fleet`、`公司雷达 / Fleet Radar`、`复制态势 / Copy Context`、`导入派单 / Import JSON`）。

### 4. 校验、16 条 UX 铁律自检、文档同步与 Git 推送
- 全站脚本核验零 `LT UTC`、零 `<select>` 图标压字、零长废话残留；复测 `verify_p16.mjs`；`tsc -b && vite build` 零报错；`git grep --cached` 零凭据泄露；记录 16 条 UX 铁律自检至 `docs/03_execution_log.md`，更新 `docs/02_schedule.md` 与 `docs/prompts/HANDOFF.md`，提交并推送 `origin main`。
