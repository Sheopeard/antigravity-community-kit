# 哈基米四态桌宠 · Antigravity 内置可选插件（v3.0.0）

哈基米桌面宠物已作为 **Antigravity 社区主题包 v3.0.0** 的**内置可选插件**随包附带，采用全新 **Three.js + GLB 四态实时骨骼渲染**（零 WebP 帧图包，整套插件仅约 5.5 MB）：

- **四态实时骨骼动作**：`idle`（站立待机）、`think`（星芒云桌记笔记）、`type`（星芒云桌电脑打字）、`lift`（鼠标拎起物理摆动）。
- **星芒云遮挡坐站切换**：站立与坐姿工作切换时，星芒云平滑遮挡过渡；记笔记 ↔ 电脑工作互切时云桌留在原位，道具与手势同帧切换。
- **随主题包一键自动配置**：安装 v3.0.0 时会自动部署到 `~/.gemini/config/plugins/hakimi-pet/` 并在 `config.json` 启用；归位到对话框后渲染循环完全休眠，零资源浪费。

---

## 一、快速安装与开关方式

1. **随 3.0 主题包自动安装（推荐）**：
   - 在主题包根目录双击 `install_windows.bat`，或运行 `python install.py`，即可一并装好主题与桌宠。
   - 若安装时不想带桌宠，双击 `install_theme_only.bat` 或运行 `python install.py --no-pet`。
2. **安装后随时开关**：
   - 在主题包根目录双击 `toggle_pet.bat`（或命令行运行 `python toggle_pet.py`），可一键启用 / 停用桌宠、查看运行状态，或打开独立演示台。
   - 停用桌宠不会影响五套主题与任何效率增强功能。
3. **手动放置目录（进阶）**：
   ```text
   %USERPROFILE%\.gemini\config\plugins\hakimi-pet\
   ```
   确保目录内包含 `plugin.json`、`plugin-host.js`、`assets/model/Hakimi.glb` 与 `prototype/`，并在 `~/.gemini/config/config.json` 的 `plugins` 中启用 `"hakimi-pet": { "enabled": true }`，完全退出并重启 Antigravity 即可生效。

---

## 二、常用交互速查

| 操作 | 效果 |
| --- | --- |
| 对话框哈基米 · **左键按住拖出** | 把哈基米拎到桌面，联动工作四态 |
| 桌面哈基米 · **左键短按** | 害羞闭眼 / 摇头 / 吐舌小表情 + 少女语音 |
| 桌面哈基米 · **左键拖动** | 拎起摆动移动；拖回对话框附近自动吸附归位 |
| 桌面哈基米 · **鼠标悬停 0.35 秒** | 弹出淡紫云朵气泡，显示 Gemini Pulse 剩余额度与今日用量 |
| 桌面哈基米 · **右键菜单** | 新建对话 / 打开 Gemini / 双工实时语音 / 返回对话框 / 喵呜 / 语音播报开关 / 桌宠大小（75%–150%） |

---

## 三、独立演示台 / 快捷测试（可选）

如果想不重启 Antigravity 直接测试四态与拖动效果，可双击当前目录的 `start-hakimi-pet.bat`，或在终端运行：

```powershell
# 带演示控制面板模式（推荐测试用）
python start-hakimi-pet.py --demo

# 独立桥接模式
python start-hakimi-pet.py
```
