# 05 — 未来可选：联机版 SimConnect 实时桥接设计备忘（Future Memo）

> **状态**：仅架构备忘，**当前阶段不实现**（遵守 `DEC-005` 脱机 Sim Clock 优先原则）。

---

## 1. 适用场景（何时才值得启动开发）
仅当飞友希望在 **不手动点校准** 的情况下，由宿舍/桌面 Windows PC 自动向手机端实时推送以下遥测状态时，才需要启用本方案：
- 模拟器自动暂停 / 倍速变化 / 跳时间（Time Preview）同步；
- 实时经纬度坐标、高度（ALT）、地速（GS）、剩余燃油（FOB）在手机端实时查看；
- 自动检测 `ON BLOCK` / `TOUCHDOWN` 并自动记录 `ATD` / `ATA`。

---

## 2. 最小可行架构（Zero-Cost Architecture）
```text
[Windows PC: MSFS 2020/2024]
       │  (SimConnect SDK / FSUIPC7)
       ▼
[轻量本地桥接器: Python / Node CLI (~150 行)]
       │  (使用用户个人 Supabase 账号登录获取 JWT，仅在变化/每 30s 推送)
       ▼
[Supabase PostgreSQL: public.sim_telemetry (按 user_id RLS 隔离)]
       │  (Supabase Realtime 或手机端切回前台按需拉取)
       ▼
[MyEFB Web PWA (iPhone / iPad / Mac)]
```

---

## 3. Supabase 免费额度控制策略
Supabase 免费档每月包含 500 MB 数据库与 2 GB 出口带宽、50 万次 Edge/REST 请求，需严格节流：
1. **低频节流**：地面滑行/巡航每 **30–60 秒** upsert 一行覆盖式快照（`onConflict: 'user_id'`），单机单次 15 小时航班仅产生约 `1,000` 次写入，远低于免费额度。
2. **仅存单行最新态**：不存高频轨迹点表，只存 1 行 `live_telemetry` JSON（`lat, lon, alt, gs, fob, sim_utc, sim_paused, sim_rate, phase`），数据库占用恒定 `< 1 KB/人`。
3. **心跳休眠**：检测到 SimConnect 断开或 `sim_paused` 持续 > 5 分钟时自动停止轮询写入。
