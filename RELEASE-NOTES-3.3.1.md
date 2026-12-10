# Antigravity Community Kit v3.3.1 更新日志

## 核心修复：关闭窗口后无托盘且退不出后台的死锁问题
修复了 Windows 默认未开启 Antigravity「在后台运行（Run in background）」时，启用内置 3D 桌宠（`hakimi-pet`）后关闭主窗口无法彻底退出的问题：

- **根因**：Antigravity 在 Windows 上默认关闭「在后台运行」（因此系统托盘本就不显示图标，预期关闭所有主窗口后直接退出进程）。此前内置 3D 桌宠启动后会创建一个隐藏的独立 Electron 窗口，并在关闭主窗口时保持存活，导致 Electron 永远不会触发 `window-all-closed` → `app.quit()`，进程滞留后台且无托盘入口可退出。
- **修复**：在主进程注入器（`injector/custom-theme-main.js`）与桌宠宿主（`plugins/hakimi-pet/plugin-host.js`）加入双保险检测——当最后一个非桌宠宿主窗口关闭时，实时读取 Antigravity 的 `app_storage.json` 中 `runInBackground` 配置：
  - **未开启后台运行（Windows 默认）**：立即同步销毁桌宠隐藏窗口并释放本地桥，确保官方退出流程完整收尾、零残留僵尸进程；
  - **已开启后台运行（有托盘常驻）**或**仍有其他宿主窗口打开**：保持桌宠正常运行，完全不影响托盘常驻与右键 `Quit` 退出。
- **升级提示**：本次改动涉及主进程与桌宠宿主，升级安装后请**完全退出并重启 Antigravity** 生效（只按 `Ctrl + R` 不会重载主进程插件）。

> 其余特性沿用 `v3.3.0`（全主题外壳与侧栏重塑、6 主题光标互动光影、星云紫昼夜 3:2 高清全景、包豪斯 1923 纯矢量与 Gemini Pulse 历史日历热力图）。
