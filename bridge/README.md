# MyEFB MSFS SimConnect 轻桥接（Phase 1）

纯轻量化、零重型依赖的 MSFS 2020/2024 遥测桥接器：
- **自动防抖捕获**：`OUT / OFF / TOC / S/C（阶梯爬升）/ TOD / ON（含接地率 fpm）/ IN`、`BLK / FLT` 时长与游戏内 `Sim Time`；
- **异常实时告警**：模拟器暂停（`PAUSED`）、坠机（`CRASHED`）与断连疑似 CTD（`DISCONNECTED`）立即推送；
- **双模输出**：本地 `http://127.0.0.1:18765/telemetry`（带 CORS）+ 可选免费 Supabase RLS 通道（巡航 45s 低频覆盖写入，阶段跳变与告警即时推送）。

---

## 一、在 MacBook 上免安装联调与回放

核心状态机与回放器 100% 仅依赖 Python 标准库（Python 3.9+），在 MacBook 上零额外安装即可运行：

```bash
cd bridge

# 1. 运行标准库单元测试（验证 OOOI/TOC/S/C/TOD、防抖、跨零点与异常告警）
python3 -m unittest discover -s tests -v

# 2. 启动 120x 加速 VHHH -> HECA 模拟回放（浏览器开启 MyEFB「本地调试」模式即可实时联动）
python3 -m msfs_bridge.main --mode mock --speed 120 --port 18765 --loop

# 3. 或直接导出回放 JSON，在 MyEFB 设置 -> MSFS 轻桥接中「导入模拟回放 JSON」一键体验
python3 -m msfs_bridge.main --mode mock --export ./vhhh_heca_replay.json
# 坠机/CTD 告警回放包：
python3 -m msfs_bridge.main --mode mock --crash --export ./vhhh_heca_crash.json
```

---

## 二、拷贝到宿舍 Windows PC 的 3 步运行法

1. **安装 Python 3.10+ 与 SimConnect 依赖**：
   ```powershell
   cd bridge
   pip install -r requirements.txt
   ```
2. **准备本地配置（不入 Git）**：
   - 复制 `config.example.toml` 为 `config.local.toml`（已被 `.gitignore` 忽略）。
   - 如只需本机浏览器读取，保持 `[supabase] enabled = false` 即可；
   - 如需手机/iPad 远程查看，先在 Supabase SQL Editor 执行一次 `bridge/supabase_telemetry_optional.sql`，再在 `config.local.toml` 填入你的 `url`、`anon_key`（**严禁使用 `service_role`**）及 MyEFB 登录邮箱与密码。
3. **启动 MSFS 并运行桥接器**：
   ```powershell
   python -m msfs_bridge.main --mode simconnect --config .\config.local.toml
   ```
   随后在 MyEFB（PC 或手机 PWA）打开「航司与设置 → MSFS 轻桥接」，打开总开关并选择对应模式即可。

---

## 三、可选：PyInstaller 打包为免环境 Windows 单文件 `.exe`

在 Windows 电脑上执行：

```powershell
pip install pyinstaller SimConnect
pyinstaller --onefile --name MyEFB-Bridge --paths . msfs_bridge\main.py
```

生成的 `dist\MyEFB-Bridge.exe` 可直接放在桌面与 `config.local.toml` 同目录运行：

```powershell
.\MyEFB-Bridge.exe --mode simconnect --config .\config.local.toml
```
