# P04_supabase_sync_and_pwa — Phase 2（Supabase 免费云端同步 + iOS PWA 完整封装 + 部署就绪）

请先按顺序阅读 `AGENT.md`、`docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/04_review_and_decisions.md` 和 `docs/prompts/HANDOFF.md`。

## 1. 环境变量配置（仅写入本地 `app/.env.local`）
- 在 `app/.env.local` 中写入本地开发配置（确认 `.env.local` 已被 `.gitignore` 忽略，绝不提交进 Git）：
  ```env
  VITE_SUPABASE_URL=<YOUR_SUPABASE_URL>
  VITE_SUPABASE_ANON_KEY=<YOUR_SUPABASE_PUBLISHABLE_KEY>
  ```
- 同步更新 `app/.env.example`，仅保留占位符注释（同时注明代码兼容读取 `VITE_SUPABASE_ANON_KEY` 或 `VITE_SUPABASE_PUBLISHABLE_KEY`）。
- 确保当环境变量缺失时，应用自动降级为「纯本地游客模式」，不报错、不白屏。

## 2. 接入 Supabase 认证与云端快照同步（双模并存）
- 在 `app/` 中安装 `@supabase/supabase-js`。
- 仅使用 Supabase 免费档 Auth（邮箱+密码注册/登录/退出）与表 `public.efb_snapshots`（字段：`user_id`, `schema_version`, `payload`, `updated_at`）。
- 在 `app/src/services/supabaseClient.ts` 与 `storageService.ts` 中实现完整双模同步逻辑：
  - **游客本地模式（默认）**：未登录时无需任何操作，照常读写 `localStorage`。
  - **云端账号模式（已登录）**：
    - 顶栏右侧增加「云端同步 / Cloud Sync」入口按钮（状态指示点：本地离线 / 同步中 / 已同步 / 同步异常）。
    - 点击打开账号与同步弹窗（`SyncModal.tsx`）：支持邮箱+密码登录 / 注册 / 退出，显示当前登录邮箱与最近一次云端同步时间（UTC），并提供手动「立即上传覆盖云端」与「从云端拉取覆盖本地」按钮。
    - **首次登录安全防丢机制**：如果本地已有执飞任务/历史日志且云端已有快照，弹出清晰选择——「用云端数据覆盖本地」 / 「用本地数据覆盖云端」 / 「先导出本地 JSON 备份」，严禁静默覆盖丢数据。
    - 登录后的常规修改采用防抖自动推送（数据变更后约 1.5s–2s 自动 upsert 到 `efb_snapshots`）；切回标签页/恢复联网时检查云端是否有更新的 `updated_at` 并提示/拉取。
    - 对表不存在、网络超时、密钥无效或邮箱未验证等错误提供清晰可读的中/英文提示。

## 3. 完整 iOS PWA 体验升级（生成真实 PNG 图标）
- 生成真实 PNG 图标集到 `app/public/`：`apple-touch-icon.png`（180x180）、`icon-192.png`（192x192）、`icon-512.png`（512x512）。
- 完善 `app/index.html` 的 iOS PWA meta 标签与 `app/public/manifest.json`。
- 引入极简离线 Service Worker（`app/public/sw.js`），缓存静态外壳资源，不缓存 Supabase REST/Auth 动态请求。

## 4. 部署就绪与开源文档准备
- 在 `app/vercel.json` 中补充单页应用（SPA）路由 fallback 配置。
- 将 `public.efb_snapshots` 建表 SQL（含 `updated_at` 触发器与 4 条 RLS 策略）沉淀到 `docs/supabase_schema.sql`。
- 所有新增文案完整接入 `zh-CN.ts` 与 `en.ts`。

## 5. 校验、安全检查与 Git 提交
- 执行 `git grep` 安全检索，确认无真实密钥或项目 URL 出现在被 Git 跟踪的文件中。
- 运行 `tsc -b && vite build` 确保零报错，复测 `.fpl` / `.pln` 解析器与本地降级模式。
- 更新 `docs/02_schedule.md`、`docs/03_execution_log.md`、`docs/prompts/HANDOFF.md`。
- 完成规范 Git 提交：`feat: add Supabase cloud sync dual-mode and iOS PWA packaging`。
