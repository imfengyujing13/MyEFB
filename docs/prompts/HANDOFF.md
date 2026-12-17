# HANDOFF — 阶段交接摘要

- **当前阶段**：Phase 2（Supabase 免费云端同步 + iOS PWA 完整封装 + 部署就绪）已完成，待机长本地实测同步并部署上线
- **已完成（Phase 0 ~ Phase 2）**：
  - **Supabase 双模云端同步**：`supabaseClient.ts` + `cloudSyncService.ts` + `SyncModal.tsx` 实现游客本地模式自动降级（无环境变量零报错）与云端邮箱+密码注册/登录同步，含首次登录冲突防丢弹窗、1.8s 防抖自动推送、切回标签页检查更新及中英可读错误提示；建表 SQL 沉淀于 `docs/supabase_schema.sql`。
  - **iOS PWA 与 Vercel 部署就绪**：`app/public/` 已生成 `apple-touch-icon.png` (180x180)、`icon-192.png`、`icon-512.png`，配置 `manifest.json`、离线外壳 `sw.js`（跳过 Supabase 动态请求）及 `app/vercel.json`。
  - **V2.0 全球化与零付费开源地图**：5,201 座全球商业机场数据库、Haversine 大圆距离、顶栏全球机场本地时钟、14 家全球航司预设包 + 自定义模式、可扩展 `zh-CN`/`en` i18n、首页 `d3-geo` 全球航线统计地图及 `.fpl`/`.pln` 纯前端解析器。
- **待执行（上线与 Phase 3 可选增强）**：
  1. 机长在 `http://localhost:5173/` 实测注册/登录及无痕窗口跨端拉取同步。
  2. 推送 GitHub 并在 Vercel（Root Directory: `app`，配置 `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`）免费部署，iPhone/iPad Safari 打开后“添加到主屏幕”。
  3. Phase 3 可选扩展：SimBrief OFP PDF 增强解析等。
