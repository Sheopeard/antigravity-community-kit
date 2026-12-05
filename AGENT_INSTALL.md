# AGENT_INSTALL.md · AI Agent 一键配置 SOP（v3.0.0）

> 本文件专为 **Antigravity / Codex / Claude Code** 等 AI Agent 编写。当用户让你帮忙安装、配置、排查或开关本包时，请严格按以下步骤执行。

---

## 1. 安全与环境边界

- 所有脚本均在本机运行且零网络遥测；**不要读取、打印或上传用户的 API Key、Token、Cookie 或个人隐私文件**。
- 优先使用本目录自带的 `install.py`、`toggle_pet.py`、`uninstall.py`，不要手写替代拷贝逻辑。
- Windows 下注意目标安装路径：`%USERPROFILE%\.gemini\antigravity\custom_theme\` 与 `%USERPROFILE%\.gemini\config\plugins\`。

---

## 2. 标准安装流程（区分宿主是否正在运行）

### 情况 A：用户未明确要求跳过桌宠（默认完整安装）

1. 先做一次空跑确认路径与环境：
   ```powershell
   python install.py --dry-run
   ```
2. 尝试完整安装：
   ```powershell
   python install.py
   ```
3. **如果报错提示 `app.asar` 被占用**（常见于用户正在 Antigravity 对话里让你帮他装）：
   - 先运行无锁部署，把主题资产、主进程注入脚本与插件全部就位：
     ```powershell
     python install.py --skip-asar
     ```
   - 接着征得用户同意后执行自动闭环重注（会自动关闭 Antigravity、补注 `app.asar` 并重新拉起），**或者**让用户手动完全退出 Antigravity 后运行下面命令：
     ```powershell
     python "%USERPROFILE%\.gemini\antigravity\custom_theme\updater.py" --repatch
     ```

### 情况 B：用户明确说「只要主题，不要桌宠」

```powershell
python install.py --no-pet
```
（若 `app.asar` 被占用，同样先 `--no-pet --skip-asar`，再提示或执行 `--repatch`。）

---

## 3. 桌宠单独管理（安装后开关 / 独立测试）

本目录已提供零依赖管理脚本 `toggle_pet.py`，可直接调用：

- **查看桌宠状态**（是否安装、是否在 `config.json` 启用、桥接进程是否在线）：
  ```powershell
  python toggle_pet.py --status
  ```
- **仅停用桌宠**（保留全部 5 套主题与效率功能）：
  ```powershell
  python toggle_pet.py --disable
  ```
- **重新启用桌宠**（如缺失会自动从本包 `plugins/hakimi-pet` 复制并在 `config.json` 启用）：
  ```powershell
  python toggle_pet.py --enable
  ```
- **独立拉起四态 3D 桌宠演示台**（不重启 Antigravity 也能预览测试；首次若本机未装 Electron 会自动尝试安装，或使用环境变量 `HAKIMI_ELECTRON_EXE` 指定）：
  ```powershell
  python toggle_pet.py --demo
  ```

> **重要提醒**：在 Antigravity 内部启用/停用或更新 `hakimi-pet` 后，必须**完全退出并重启 Antigravity** 才能重载主进程 `plugin-host.js`（仅按 `Ctrl + R` 只刷新前端，不重载桌宠）。

---

## 4. 安装后快速核验清单

执行完安装后，依次跑以下只读检查确认一切就绪（全部通过再向用户交付）：

1. 检查 `app.asar` 注入状态：
   ```powershell
   python "%USERPROFILE%\.gemini\antigravity\custom_theme\injector\patch_asar_stable.py" --check
   ```
   确认输出包含 `attach hook v2: True` 与 `theme main blob: True`。
2. 检查核心文件是否存在：
   - `%USERPROFILE%\.gemini\antigravity\custom_theme\app\renderer.js`
   - `%USERPROFILE%\.gemini\antigravity\custom_theme\app\theme.css`
   - `%USERPROFILE%\.gemini\config\plugins\hakimi-pet\assets\model\Hakimi.glb`（若启用了桌宠）
3. 检查桌宠状态：
   ```powershell
   python toggle_pet.py --status
   ```
4. 检查完毕后，用简明中文告诉用户：已装好哪几项、是否需要重启 Antigravity 生效、以及如何从输入框左侧把 3D 小哈基米拖出桌面。
