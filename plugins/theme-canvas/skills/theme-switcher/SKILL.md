---
name: theme-switcher
description: Antigravity 界面主题与全量汉化切换技能（支持谷歌本系、星云紫、浮世绘·神奈川、包豪斯、赛博朋克·边缘行者五套亮暗双模皮肤与恢复原生），一次性执行，0 后台常驻。触发词：/theme、开主题、换主题、切主题、切星云、切神奈川、切包豪斯、切谷歌、切边缘行者、切赛博、关主题、主题掉了。
---

# Theme Switcher (零常驻一键主题与汉化切换)

当用户提到需要切换、开启、修复主题，或者官方客户端升级导致主题与持久化挂载掉落时，统一通过 `patch_asar_stable.py` 完成持久化修复（支持升级后自动归档新版本基线）与在线切换，执行完即退，绝不留存后台守护进程。

## 执行指令

- 检查当前客户端注入状态：
  ```powershell
  & 'C:\Users\ASUS\AppData\Local\Python\pythoncore-3.15-64\python.exe' 'C:\Users\ASUS\Documents\Codex\2026-11-12\claude-theme-bundle\patch_asar_stable.py' --check
  ```
- 修复/重注持久化（需在 `Antigravity.exe` 未运行或重启窗口时生效，支持新版本自动更新基线）：
  ```powershell
  & 'C:\Users\ASUS\AppData\Local\Python\pythoncore-3.15-64\python.exe' 'C:\Users\ASUS\Documents\Codex\2026-11-12\claude-theme-bundle\patch_asar_stable.py' --ensure
  ```
- 强制重打同版本补丁：
  ```powershell
  & 'C:\Users\ASUS\AppData\Local\Python\pythoncore-3.15-64\python.exe' 'C:\Users\ASUS\Documents\Codex\2026-11-12\claude-theme-bundle\patch_asar_stable.py' --apply
  ```
- 彻底恢复当前版本官方原版：
  ```powershell
  & 'C:\Users\ASUS\AppData\Local\Python\pythoncore-3.15-64\python.exe' 'C:\Users\ASUS\Documents\Codex\2026-11-12\claude-theme-bundle\patch_asar_stable.py' --restore
  ```
- 在线即时切换当前窗口主题（`google` 谷歌本系 / `nebula` 星云紫 / `kanagawa` 神奈川 / `bauhaus` 包豪斯 / `edgerunners` 赛博朋克·边缘行者 / `off`，均支持深浅双模；也可直接点顶栏主题按钮）：
  通过 `window.__AGY_THEME__.set('edgerunners')` 等调用。旧值 `claude` / `everforest` 会自动迁移到 `kanagawa`。

## v3.0 实现位置
- 生效资产：`~/.gemini/antigravity/custom_theme/app/theme.css`（五主题 token、背景艺术层、组件 token 化）与 `renderer.js`（`DIAL_THEMES`、`LEGACY_THEME_MAP`、`syncChatModeAttr` 空/对话态、桌宠可选桥接）。
- 主进程桥接：`~/.gemini/antigravity/custom_theme/injector/custom-theme-main.js`（内置独立桌宠插件 `~/.gemini/config/plugins/hakimi-pet/plugin-host.js` 自动发现与 `pet_bridge.json` 监听，未安装桌宠时完全静默零负担）。
