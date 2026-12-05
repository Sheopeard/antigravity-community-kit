# Windows 应用内代理与双端同步说明（Fork 增强版）

本仓库基于上游 [yuhaojie217/antigravity-community-kit](https://github.com/yuhaojie217/antigravity-community-kit) `v3.0.0`，额外整合了 **Antigravity Windows 应用内代理补丁** 与 **独立双端代理同步脚本 `AI-Proxy-Sync.bat`**，实现双击官方 `Antigravity.exe` 快捷方式直接启动**汉化 + 主题 + 配额看板 + Clash/HTTP 代理**，无需任何常驻启动器、包装脚本或修改 Windows 全局环境变量。

## 新增内容概览

1. **应用内代理核心模块 (`injector/custom-proxy-main.js`)**
   - 在 `dist/main.js` 创建任何窗口之前，为 Electron `session.defaultSession` 配置代理规则与环回旁路（`localhost`、`127.0.0.1`、`::1` 直连），同时完整保留官方独立 `<webview>` 的 BeyondCorp PAC 配置。
   - 在 `dist/languageServer.js` 合并登录 shell 环境之后、启动原生 Windows `language_server.exe` 之前，清理大小写冲突变量并写入规范大写的 `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY`。
   - 独立可编辑外部配置存放于 `%USERPROFILE%\.gemini\antigravity\proxy-config.json`（位于 `custom_theme/` 之外，社区更新与默认卸载均不会覆盖）。
   - 日志全程脱敏，不输出代理凭据或授权令牌。

2. **合并式无损 `app.asar` 补丁器 (`injector/patch_asar_stable.py`, `install.py`, `uninstall.py`)**
   - 将汉化、主题与代理合并为单次无损 `app.asar` 安装，保留全部 `unpacked` 外置条目、官方同版本基线归档与 V8 Pickle / SHA-256 校验。
   - 不兼容版本或基线校验失败时在替换前立即中止并给出具体原因；检测到 `Antigravity.exe` 运行中时不强杀会话。

3. **独立工具脚本**
   - **`AI-Proxy-Sync.bat`**：独立单文件极简命令行菜单工具（也可单独下载放桌面使用），支持：
     - 实时查看 Windows 系统代理、Antigravity 配置/补丁、ChatGPT/Codex (`~/.codex/.env`) 及运行中进程 PEB 实际生效代理；
     - 一键将当前 Windows 系统代理或手动输入的新代理同步写入 Antigravity 与 ChatGPT/Codex（自动留 `.bak` 备份、原子写入、保留注释与其他环境变量、禁止将明文账密写入 `.codex/.env`）；
     - 经代理测试 TCP 端口与 Google OAuth / OpenAI / ChatGPT 端点连通性（不触发交互登录）；
     - 官方更新覆盖 `app.asar` 后一键重打补丁 / 一键无损恢复官方原版；
     - 一键校验更新 Community Kit（调用 Fork 的 `updater.py --update`，安装带额度环及代理模块的 Fork 发布包）。
   - **`Install-AntigravityCommunityProxy.ps1`**：安装 / 更新后重装 / `-Check` 只读检查 / `-DryRun` 演练入口。
   - **`Restore-AntigravityOfficial.ps1`**：无损恢复同版本官方 `app.asar`。
   - **`Verify-AntigravityProxy.ps1`**：只读验收与诊断（核对快捷方式、PEB 代理环境变量、OAuth 连通性、`gemini-pulse`、`main.log` 与 Clash `/connections` 路由）。

## 快速使用

```powershell
# 1. 先正常退出 Antigravity
# 2. 安装社区汉化 + 主题 + 配额看板 + 应用内代理补丁（默认写入 http://127.0.0.1:17890）
.\Install-AntigravityCommunityProxy.ps1

# 如需指定端口（例如 7892）：
.\Install-AntigravityCommunityProxy.ps1 -ProxyUrl "http://127.0.0.1:7892"
```

日常管理可直接双击 **`AI-Proxy-Sync.bat`**（或命令行运行 `AI-Proxy-Sync.bat --status` / `AI-Proxy-Sync.bat --test`）。

## 跟进社区套件上游

已安装旧版的用户可在 [Fork Releases](https://github.com/Sheopeard/antigravity-community-kit/releases) 下载新版安装包，退出 Antigravity 后重新安装一次。之后可在控制中心或 `AI-Proxy-Sync.bat` 菜单 [7] 检查并安装 Fork 发布包。

GitHub Actions 每两小时检查上游最新正式版。合并成功后，先用打包文件验证额度环、Gemini Pulse、安装器及模拟 `app.asar` 的注入与恢复。通过检查的提交会自动进入 `main` 并发布为 Fork Release。核对 GitHub 资产的 SHA-256 后，才更新客户端读取的 `fork-version.json`。

遇到合并冲突、发布流程本身的变动或测试失败时，工作流会创建 `upstream-release/<版本>` 待审查分支，并在运行摘要中提供比较链接。客户端继续使用上一版发布包。可在 Actions 手动选择 `dry_run` 演练当前版本或待合并的上游版本。

## 官方客户端更新后

直接通过 Antigravity 内置更新渠道更新即可；更新覆盖 `app.asar` 后，正常退出 Antigravity，再次运行 `.\Install-AntigravityCommunityProxy.ps1`（或在 `AI-Proxy-Sync.bat` 菜单选 `[5]`）即可重新应用补丁，原有代理配置、登录态与项目会话均保持不变。
