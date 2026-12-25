---
name: theme-switcher
description: Antigravity 六套主题切换与维护（配合官方原生中文），支持谷歌、星云、浮世绘、Muse、GPT、Gemini、圣诞与跨年套件开关及恢复默认。
---

# Theme Switcher (零常驻一键主题切换)

当用户提到需要切换、开启、修复主题，或者官方客户端升级导致主题与持久化挂载掉落时，统一通过 `patch_asar_stable.py` 完成持久化修复（支持升级后自动归档新版本基线）与在线切换，执行完即退，绝不留存后台守护进程。

## 执行指令

- 检查当前客户端注入状态：
  ```powershell
  python "$HOME/.gemini/antigravity/custom_theme/injector/patch_asar_stable.py" --check
  ```
- 修复/重注持久化（需在 `Antigravity.exe` 未运行或重启窗口时生效，支持新版本自动更新基线）：
  ```powershell
  python "$HOME/.gemini/antigravity/custom_theme/injector/patch_asar_stable.py" --ensure
  ```
- 强制重打同版本补丁：
  ```powershell
  python "$HOME/.gemini/antigravity/custom_theme/injector/patch_asar_stable.py" --apply
  ```
- 彻底恢复当前版本官方原版：
  ```powershell
  python "$HOME/.gemini/antigravity/custom_theme/injector/patch_asar_stable.py" --restore
  ```
- 在顶栏的主题转盘切换谷歌、星云、浮世绘、Muse、GPT 和 Gemini。重播开场或关闭开场也在这里。
- 在客户端中可调用 `window.__AGY_THEME__.set(id)`，可选值为 google、nebula、kanagawa、muse、dragon、gemini 和 off。

## v3.0 实现位置
- 生效资产：`~/.gemini/antigravity/custom_theme/app/theme.css`（六主题 token、背景艺术层、组件 token 化）与 `renderer.js`（`DIAL_THEMES`、`LEGACY_THEME_MAP`、`syncChatModeAttr` 空/对话态、桌宠可选桥接）。
- 主进程桥接：`~/.gemini/antigravity/custom_theme/injector/custom-theme-main.js`（内置独立桌宠插件 `~/.gemini/config/plugins/hakimi-pet/plugin-host.js` 自动发现与 `pet_bridge.json` 监听，未安装桌宠时完全静默零负担）。
