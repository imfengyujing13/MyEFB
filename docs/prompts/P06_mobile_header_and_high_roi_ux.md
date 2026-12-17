# P06_mobile_header_and_high_roi_ux — 移动端顶栏修复与高 ROI 飞友体验优化

请先按顺序阅读 `AGENT.md`、`docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/feedback/ux_audit_v2.md` 和 `docs/prompts/HANDOFF.md`。

## 本次任务目标

1. **修复 iPhone 窄屏顶栏层叠截断（`HeaderBar.tsx`，高优先级）**
   - `< 768px` 下改为清爽的两行布局（保留 `env(safe-area-inset-top)`）：第 1 行放精简图标 + `MyEFB` + `shrink-0` 基地航司徽章 + 同步圆点 + 菜单按钮；第 2 行放全宽 `tabular-nums` 双时钟条；桌面端保持单行不变。

2. **移动端首屏精简、语言统一与地图图例防挤**
   - 移动端底部 Tab 栏严格读取当前 i18n 语言包（`zh-CN` 显示 `签派 / 航线 / 机队 / 日志`，`en` 显示 `Dispatch / Routes / Fleet / Logbook`）。
   - 主视图标题瘦身，避免移动端中英文长标题折行占高度。
   - `GlobalRouteMap.tsx` 在 `< 640px` 窄屏下将图例与缩放按钮拆开避免拥挤，并用 `localStorage` 记忆地图折叠状态（未保存过偏好时 `< 768px` 默认折叠）。

3. **机队卡片一键跳转该机历史日志（ROI #1）**
   - `LogbookView` 支持按 `registration` 过滤并展示可清除标签；`FleetView` 卡片新增「查看执飞日志」按钮直达 `LogbookView`。

4. **已归档飞行日志支持编辑（ROI #2）**
   - 每条日志卡片增加「编辑」按钮，弹出编辑弹窗修改 `Route String`、`RouteTag`、`ALTN`、AIRAC 与备注（保留起降时间与工时不变），保存后触发防抖云同步。

5. **签派弹窗快速复用（ROI #5）**
   - 新增「复用上次同航线航路」按钮（从 `logs` 自动带入最近一次航路、`AIRAC` 与 `ALTN`），并在单程模式下新增「交换去/回程」按钮。

6. **Vite 构建代码分割（ROI #7）**
   - 在 `app/vite.config.ts` 中配置 `manualChunks`，拆分 `globalAirports.json` 与地图依赖。

7. **校验、文档同步与 Git 推送**
   - 执行 `git grep` 安全检查、复测 `.fpl`/`.pln` 解析、`tsc -b && vite build` 检查 chunk 拆分结果。
   - 更新 `docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/prompts/HANDOFF.md`。
   - 提交 `feat: fix mobile header overlap and ship P06 high-ROI UX improvements` 并 `git push`。
