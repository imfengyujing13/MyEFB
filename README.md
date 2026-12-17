# MyEFB — 个人模拟飞行签派与执飞日志系统（国泰航空主题）

- **定位**：跨平台个人电子飞行包（PWA），适配 Windows / macOS 桌面端与 iOS（iPhone / iPad 主屏幕应用）。
- **核心场景**：MSFS2020 / MSFS2024 执飞管理（主飞 iniBuilds A350-900 / A350-1000，兼容 B787 / B748）。
- **技术栈**：HTML5 / TypeScript / React (Vite) / Tailwind CSS + Supabase（免费云端数据库与邮箱验证同步）。

## 角色分工
| 角色 | 担当 | 职责 |
| :--- | :--- | :--- |
| **决策者** | 用户（机长） | 业务需求拍板、提供 SimBrief 样本、真机/模拟器实测验收 |
| **军师** | Gemini | 架构设计、航线与机队数据治理、编写阶段 Prompt、复盘与验收标准制定 |
| **执行者** | Antigravity (MacBook) | 代码撰写、UI 实现、数据库对接、本地调试与日志维护 |

## 工程目录结构
```text
MyEFB/
├── AGENT.md                  # [执行者铁律] Antigravity 每次开工必读
├── README.md                 # [项目总览] MacBook 环境初始化、启动命令与架构说明
├── .gitignore                # [Git 过滤] 排除 node_modules、本地密钥 .env、大型样本文件
├── docs/                     # [军师与项目大脑] 所有规范、数据字典、进度与复盘
│   ├── 00_background_and_scope.md   # 项目背景、第一性原理拆解与四大核心模块定义
│   ├── 01_data_catalog.md           # 初始业务数据：国泰 A350 全机队注册号 + 33组定制往返航线库
│   ├── 02_schedule.md               # 分阶段开发排期（Phase 0 ~ Phase 3）
│   ├── 03_execution_log.md          # 执行日志（Antigravity 每次改完代码必须同步追加）
│   ├── 04_review_and_decisions.md   # 架构决策与变更记录（重大改动必须经机长拍板记入此处）
│   ├── checklists/                  # 阶段验收检查单（每完成一个 Phase 进行功能核验）
│   ├── feedback/                    # 使用体验反馈与 Bug 池
│   └── prompts/                     # 军师下发给 Antigravity 的阶段性开发指令
│       ├── HANDOFF.md               # 阶段交接摘要
│       └── P00_bootstrap.md         # 第一条启动指令（脚手架与基础数据库搭建）
├── samples/                  # [样本区] 存放 SimBrief 导出文件供解析测试（已配置不入 Git）
└── app/                      # [代码主目录] 前端 PWA 应用（React/Vite + Tailwind + Supabase）
```

## MacBook 首次部署（环境就绪后执行一次）
1. 确保本机已安装 `Node.js` (v20+) 与 `Git`。
2. 解压本压缩包至工作目录（例如 `~/Projects/MyEFB`），在终端进入 `MyEFB` 根目录，配置 Git 身份：
   ```bash
   git init
   git config user.name "Captain"
   git config user.email "your_email@example.com"
   ```
3. 使用 **Antigravity** 打开 `MyEFB` 文件夹，在对话框中发送指令：
   `请阅读 AGENT.md 并严格按照 docs/prompts/P00_bootstrap.md 执行 Phase 0 初始化任务。`
