# P09 机长代入式全流程自查报告（Pilot Walkthrough Audit）

- **走查日期**：2026-12-18
- **走查视角**：模拟飞行玩家（Windows 1440px 桌面端 + iPhone 390px 竖屏 PWA）
- **走查主链路**：`签派 → 起飞 → 巡航改 ETA / 修正 ATD / 换机 / 校准 Sim Clock → 落地 → 过站 → 返程 → 查看日志`

---

## 一、主界面（签派与巡航闭环）本次自查已直接修补项

1. **推出起飞后 `ETA` 自动随实际 `ATD` 平移**：修复 `handleDepartOutbound` / `handleDepartInbound` 推出晚点时未按原计划飞行时长顺延 `etaUtc` 的断层，确保起飞瞬间进度条从 `0%` 平滑起算。
2. **顶栏机场时钟搜索弹窗统一接入 `Sim Clock`**：修复 `HeaderBar.tsx` 机场下拉搜索列表仍按现实系统时间显示 LT、与顶栏 `SIM UTC` 脱节的问题。
3. **巡航态文本编辑自动持久化与防截断**：`routeString` / `remarks` / `airac` 失焦即通过 `onUpdateActiveLeg` 写入本地与防抖云同步；航路 `<textarea>` 扩容至 `rows={3}` + `leading-relaxed` 避免第 3 行半截裁切。
4. **移动端 390px Toast 与日期输入框防遮挡**：Toast 提示位置调整为 `bottom-20 md:bottom-5`，避免在 iPhone 竖屏被底部导航栏遮挡；区块 B 的 `ATA` 及 `ATD` 输入框在窄屏下撑满 `w-full sm:w-auto` 且保持 `16px` 防止 iOS 自动放大。
5. **数学自洽性核验**：统一 `DispatchView` Hero 进度条与 `GlobalRouteMap` 飞机位置的进度计算公式（`(activeClockMs - atdMs) / (etaMs - atdMs)`），对超时/晚点（`SimNow > ETA`）与 `ETA ≤ ATD` 均做防负数、防 `NaN` 与明确红字提示。

---

## 二、次级页面（Routes / Fleet / Logbook）真实摩擦点记录（供后续决策，本轮未改动）

1. **`RoutesView` 目的站实时时钟未接入 `Sim Clock`**（`RoutesView.tsx`）：当前用 `new Date().toISOString()` 计算各目的站当地时刻，在 `SIM` 模拟时钟模式下与顶栏时间存在割裂。
2. **`RoutesView` 新增自定义航线后航班号前缀硬编码复位为 `CX`**（`RoutesView.tsx`）：切换至 ANA / Lufthansa 等非国泰预设后，新增完一条航线再次打开表单，前后缀会被重置为 `CX` 而非当前 `profile.callsignPrefix`。
3. **`FleetView` 机型工时统计卡片仅拆分 `A35K` / `A359`**（`FleetView.tsx`）：当机长混编 B77W / B789 / A388 或切换其他航司预设包时，汇总工时卡片无法按实际机队主力机型动态统计。
4. **`FleetView` 移动端 390px 筛选区偏长**：筛选条（停场态 + 机型 + 排序 + 搜索）在窄屏下占去较高首屏高度，需多滑半屏才能看到飞机卡片。
5. **`LogbookView` 仍有少量硬编码中文且搜索框字号低于 16px**（`LogbookView.tsx`）：筛选栏 `AIRAC 版本:`、搜索框 placeholder 与空态文案在 `EN` 模式下仍显示中文；搜索框 `text-xs` 在 iPhone Safari 聚焦时会触发自动放大。
6. **`LogbookView` 手动补录默认时间戳未跟随 `Sim Clock`**（`LogbookView.tsx`）：补录弹窗初始 `ATD/ATA` 仍按现实时间 `nowRoundedUtcIso` 倒推，在离线模拟时间模式下需额外手动改日期。
