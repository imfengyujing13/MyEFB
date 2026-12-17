# P05_ux_polish_and_mobile — Bug 修复、桌面/iOS 交互打磨与飞友视角 UX 自查

请先按顺序阅读 `AGENT.md`、`docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/04_review_and_decisions.md` 和 `docs/prompts/HANDOFF.md`。

## 本次任务目标

1. **修复首页全球地图滚轮/触摸与页面滚动冲突（高优先级 Bug）**
   - 在 `app/src/components/GlobalRouteMap.tsx` 中使用原生 `{ passive: false }` 的 `wheel` 事件监听器：默认处于「网页滚动优先 / Ctrl+⌘ 缩放」模式，提供显眼的「锁定/解锁地图缩放」切换按钮；解锁后滚轮只缩放地图不带动网页滑动，触屏端设置 `touch-action: none`。

2. **执飞卡片与航路可读性打磨（`DispatchView` / `LogbookView`）**
   - 航路字符串按 token 做 `inline-block whitespace-nowrap` 排版，防止航路编号（如 `Y577`）被异常断行。
   - 执飞卡片底部「当次实际执飞航路字符串」和「执飞备注」升级为 2–3 行 `<textarea>`。
   - 航段卡片补充轻量级「一键复制航路」与「一键复制航班号」按钮。
   - `TURNAROUND` 与 `OUTBOUND` 卡片显示实时倒计时（含柔和的“已超期 Xh Xm”提醒）及安全的「回退上一步 / 撤销误操作」按钮（带轻量二次确认）。

3. **iPhone / iPad 窄屏专项体验优化**
   - `< 768px` 窄屏下将四大主视图切换为固定底部的 Tab 栏（预留 `env(safe-area-inset-bottom)`）。
   - 窄屏精简顶栏（仅显示精简 Logo、双时钟、同步状态圆点与「菜单 / 设置」抽屉），预留 `env(safe-area-inset-top)`。
   - 移动端 `<input>` / `<textarea>` / `<select>` 实际字号 `>= 16px`（`text-base sm:text-xs` / `sm:text-sm`）防止 iOS Safari 自动放大。

4. **补齐开源建表 SQL 权限语句**
   - 在 `docs/supabase_schema.sql` 末尾追加 `authenticated` 角色最小权限授权语句。

5. **飞友视角 UX 自查报告**
   - 以业余长途模拟飞行玩家视角审视全流程，将体验亮点、摩擦点与按 ROI 排序的最多 8 条建议写入 `docs/feedback/ux_audit_v2.md`。

6. **校验、文档同步与 Git 提交**
   - 执行安全检索、`tsc -b && vite build`、复测 `.fpl`/`.pln` 解析器。
   - 更新 `docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/prompts/HANDOFF.md`。
   - 完成规范 Git 提交：`fix: resolve map scroll conflict, polish route cards and add iOS mobile layout`。
