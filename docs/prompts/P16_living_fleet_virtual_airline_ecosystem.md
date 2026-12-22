# P16 — Living Fleet 虚拟航司生态（确定性 AI 机队轮转 + 机身历程档案 + 公司实时雷达 + OCC 交接调度）

## 背景与核心定位
在 P15 完成外站 OCC、单源位置引擎与局部 2D 航线地图后，用户希望提升机队中心的长期沉浸感与虚拟航司运转氛围，让 81 架国泰全主力机库（及其他 13 家内置航司机队）在玩家下线或执飞其他注册号期间，能够由 AI 机组按真实机型与节拍自动轮转执飞，同时严格遵守：
- **零云端膨胀**：AI 航班为纯前端确定性实时推演，绝不写入 `Logbook` 或 Supabase `payload`，仅在 `PilotProfile` 新增轻量开关 `livingFleetEnabled?: boolean`（默认 `true`）。
- **用户最高权威与 SSOT 不可污染**：玩家活跃任务永远锁定为 `USER_ACTIVE`；玩家纯血 `PIC` 累计工时与单机工时保持 `Logbook` 唯一真相源（SSOT），与机身全生命周期估算值双轨清晰分离。
- **100% 免费离线、零新增重型 npm 依赖、不改 Supabase 表结构、严格 24 小时制、零个人化硬编码、兼容旧版快照无损迁移、适配 1440px 桌面端与 390px iPhone 竖屏**。

---

## 本次 6 项核心开发任务

### 1. 确定性「Living Fleet 虚拟航司轮转引擎」（新建 `app/src/utils/livingFleetEngine.ts`）
- **确定性伪随机与跨端一致**：使用 FNV-1a + Mulberry32，以 `registration + cycleIndex` 为种子，任意两台设备在相同 `SimNow` 推演出的全机队位置、AI 航班号、进度与 AI 机组姓名 100% 一致。
- **用户最高权威与时间线连续性（防穿帮）**：
  1. 处于用户任何活跃任务（`SCHEDULED / OUTBOUND / TURNAROUND / INBOUND`）的飞机强制为 `'USER_ACTIVE'`，AI 绝不干涉。
  2. 以该飞机在 `Logbook` 中最近一条 `ataUtc <= simNowMs` 的真实记录作为时间锚点：
     - 落地后 `2.5 小时` 内处于真实清舱整备冷却期，保持在用户落地机场为 `'IDLE_READY'`，前序记录明确显示为用户刚完成的航班；
     - 若用户将该机停在外站（`arrivalIcao !== homeBaseIcao`）且超过冷却期，AI 接手的第一腿必须从该外站执飞返港，绝不瞬间瞬移回基地；
     - 推演出的历史 AI 航段严禁与用户该机的真实 `Logbook` 起降区间重叠。
- **按机型分化的运行节拍与航网池**：
  - `A21N`（短途 1.5–4.5h，过站 1–1.5h）、`A333`（中短途 2–7.5h，过站 1.5–2h）、`A359 / A35K / B77W`（中远程/洲际 4–15h，外站过站 2.5–4h）、`B748F`（全货机干线与工业枢纽，严格使用 `TIER4_CARGO` 货机号段 `CX0xx`）。
  - 优先抽取同航司 `Routes` 库航线，或动态调用 `flightNumberGuard.ts` 四级安全配号器，确保 0 命中现实黑名单、严格奇数出港/偶数回港。
  - 国际化通用 AI 机组姓名池（无个人化硬编码）。
- **四态互斥实时快照 + 机身全生命周期统计**：
  - 导出 `computeLivingFleetSnapshot(fleet, tasks, logs, routes, profile, simNowMs, customAirports?)`，返回每架飞机的 `AircraftLiveSnapshot`：
    - `liveState`: `'USER_ACTIVE' | 'AI_IN_FLIGHT' | 'AI_TURNAROUND' | 'IDLE_READY'`（四态互斥，总数严格等于 `fleet.length`）
    - `currentAirportIcao`、`activeAiFlight?`、`turnaroundInfo?`、`lastHandover`、`airframeLifetime`（双轨估算指标）、`recentTimeline`（近 6–8 腿人机混合交接时间线）。

### 2. 机队中心升级（`FleetView.tsx` + `App.tsx` + `storageService.ts`）
- 顶部提供 **`虚拟航司生态（AI 轮转）`** / **`Living Fleet (AI Ops)`** 开关，持久化在 `profile.livingFleetEnabled` 并触发防抖云同步。
- 顶部机长总工时与机型分布卡严格保持 100% 用户纯血 PIC SSOT，并附简洁标注（`仅计入本人主驾工时`）。
- 开启时显示四态互斥统计条（`我的活跃 X · AI 执飞中 Y · AI 过站 Z · 待命可派 W`，支持点击快速筛选）；关闭时回归简洁静态停场视图。
- 筛选标签升级为 `全部 / 我的活跃 / AI 执飞中 / AI 过站中 / 待命可派`；排序新增 **`最近交接（最新优先）`** 与 **`机身总龄（高到低）`**。
- 卡片双轨展示：AI 执飞中显示航段进度条与 24h ETA；否则显示停场机场与前序 1 行交接摘要；工时行并排展示 `我的: XXh XXm · 机身总龄: XX,XXXh`；底部操作按钮含 `机身历程`、`日志`、`指派执飞 / 接管执飞`（接管 AI 任务时给轻量确认弹窗，绝不阻塞用户）。

### 3. 全新「机身双轨历程档案」弹窗（新建 `app/src/components/AircraftDetailModal.tsx`）
- 4 个清晰分区：
  1. 机身铭牌 + 实时状态徽章 + 左右双轨指标卡（`我的纯血执飞` vs `机身全生命周期`）+ 行内查看/编辑 SimBrief Saved Airframe ID。
  2. 局部 2D 实时态势地图（复用 `localMapProjection.ts`，零新增依赖）：执飞中绘制已飞/待飞段与飞机朝向图标；停场/过站高亮停靠机场并显示 Sim Clock 24h 当地时间与下一程预告。
  3. 垂直人机混合交接时间线（近 6–8 腿），清晰区分 `⭐ 我执飞`（PIC 翡翠绿 / DH 紫蓝）与 `🤖 AI 机组`，严格 24h `ATD → ATA (UTC)`。
  4. 底部 CTA：`查看我的该机日志` + `立即指派 / 接管此机`。

### 4. 首页全球地图新增可选「公司实时雷达」图层（`GlobalRouteMap.tsx` + `DispatchView.tsx` + `App.tsx`）
- 工具栏新增开关 **`公司实时雷达 / Company Radar`**（默认关闭，`localStorage` 持久化；当 `livingFleetEnabled` 关闭时隐藏/禁用）。
- 低噪点渲染：仅渲染同航司 `AI_IN_FLIGHT` 飞机为柔和（55%–65% 不透明度）方向机头小图标，不铺满屏连线。
- 悬停/点击单架 AI 飞机：仅高亮该机单条柔和虚线航迹，弹出精简雷达标牌（机号、机型、航班号、起降、进度%、FL、AI 机组）并提供 **`查看机身档案`** 直通 `AircraftDetailModal`。

### 5. OCC 智能排班与 Living Fleet 交接联动（`occScheduler.ts` + `OccDispatchModal.tsx`）
- 开启 Living Fleet 时，OCC 自动读取实时机队快照：优先从符合资质与机型的 **`IDLE_READY`** 飞机中选机（尤其优先停靠在出发机场或刚完成 AI 交机的可用机）；若该机型全数在飞，则选取最快抵港/过站的一架并标注「可一键接管」（永不死锁）。
- 方案卡选机下拉旁展示 1 行交接说明，下拉选项内附带实时状态标签（`待命` / `AI 执飞中` / `AI 过站`）；AI 态势复制文本补充 1 行公司机队待命概览。

### 6. 双语、全量自动化验证、15 条 UX 铁律自检与文档交付
- 完整补齐 `zh-CN.ts` 与 `en.ts` 双语词典。
- 编写并执行 6 项核心自动化校验脚本 `verify_p16.mjs`，覆盖确定性/零污染、四态互斥（总数=81）、防穿帮时间线连续性（1h 冷却 vs 18h 外站 AI 返港 & 零重叠）、81 架全机队零黑名单冲突与 `B748F` 货运合规、实时雷达坐标与 ±180° 投影安全、OCC 交接与既定回归验证。
- `tsc -b && vite build` 零报错、`git grep --cached` 安全扫描零泄露、对照 `docs/06_ux_design_principles.md` 全部 15 条铁律自检并记录在 `docs/03_execution_log.md`，更新 `docs/02_schedule.md` 与 `docs/prompts/HANDOFF.md`，规范提交并推送至 `origin main`。
