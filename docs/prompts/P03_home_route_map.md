# P03_home_route_map — 打造首页「全球航线统计地图（Flight Map Overview）」

请先按顺序阅读 `AGENT.md`、`docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/04_review_and_decisions.md` 和 `docs/prompts/HANDOFF.md`。

## 本次任务目标

1. **纯前端零付费开源地图引擎（严禁引入任何需要 API Key 或付费的地图服务）**
   - 在 `app/` 中安装纯前端开源矢量地图依赖（`d3-geo` + `topojson-client` + `world-atlas` 及对应 `@types/*`），确保离线 100% 可用、打包体积轻量。
   - **视觉风格**：海洋使用深海蓝（`#0C2340` / `#0F2942`），陆地使用清晰的绿色（`#1E5631` / `#236B3D` 搭配细微海岸线描边），不渲染无关的街道/商业建筑细节。
   - **缩放与平移**：支持鼠标滚轮缩放、拖拽平移、触摸平移及角落 `+` / `-` / `Reset 全球视角` 快捷按钮。

2. **首页布局融合与数据可视化**
   - 将地图集成在主界面首页（`DispatchView` 顶部可折叠/展开的全宽看板区域），并附带精简统计条：已点亮机场数、已飞航线数、总飞行里程（NM）与总小时数。
   - **数据来源与图层切换**：默认展示「过往已执飞航线（来自 Logbook）」+「当前执飞中/过站中航线（虚线/琥珀色高亮）」，并提供开关「叠加显示未飞航线库蓝图（半透明细虚线）」。
   - **大圆弧线绘制**：基于 `globalAirports.json` 经纬度使用真实球面大圆插值绘制航线，正确处理跨国际日期变更线（太平洋航线如 `VHHH–KSEA` / `CYUL`）不断裂。
   - 执飞次数越多的航线线条略粗、高亮，悬停显示精简 Tooltip。

3. **三大精准点击与跳转联动**
   - **点击某条航线**：切换至「历史飞行日志（Logbook）」并自动按起降机场对过滤；若为未执飞蓝图航线则跳转「航线库」并过滤定位。
   - **点击任意机场圆点**：弹出「机场态势卡」，显示 ICAO/IATA、城市名、当地实时时间、起飞/降落次数，并提供一键跳转按钮（「查看起飞自该机场的记录」、「查看降落于该机场的记录」、「在航线库中查看该机场航线」）。
   - 在 `LogbookView` 和 `RoutesView` 顶部展示当前激活的筛选条件标签，支持一键清除筛选。

4. **双语适配、校验与 Git 提交**
   - 完整接入 `zh-CN.ts` 与 `en.ts` 双语词典。
   - 运行 `tsc -b && vite build` 确保零报错，复测 `.fpl`/`.pln` 解析。
   - 更新 `docs/02_schedule.md`、`docs/03_execution_log.md` 与 `docs/prompts/HANDOFF.md`。
   - 完成规范 Git 提交：`feat: add interactive zero-cost global route map with click-to-filter navigation`。
