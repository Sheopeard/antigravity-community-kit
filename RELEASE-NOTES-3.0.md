# Antigravity Community Kit v3.0.0（正式一体包）

## v3.0.0 核心更新
1. **五套亮暗双模主题（4 套重绘 + 1 套新增）**
   - **谷歌本系（`google`）**、**星云紫（`nebula`）**、**浮世绘·神奈川（`kanagawa`）**、**包豪斯（`bauhaus`）** 四套重点重绘：独立背景画布自动淡退、顶栏与专属徽章重绘、毛玻璃输入框。
   - **新增《赛博朋克：边缘行者》（`edgerunners`）**：赛博高对比主视觉与可切换子配色。
   - 旧版 `claude` / `everforest` 偏好会自动迁移至 `kanagawa`。
2. **内置可选：哈基米四态 3D 骨骼桌宠（`plugins/hakimi-pet/`）**
   - 彻底告别近 200 MB 的旧版 WebP 帧图，采用 **Three.js + GLB 四态实时骨骼模型**（整套插件仅 ~5.5 MB），直接合入约 9.1 MB 一体包。
   - 支持 `idle`（站立待机）、`think`（星芒云桌记笔记）、`type`（星芒云桌敲电脑）、`lift`（鼠标拎起物理晃动）与星芒云坐站遮挡过渡；拖回输入框即刻停帧休眠。
   - 内置可选：可用 `install_theme_only.bat` / `--no-pet` 跳过，安装后随时用 `toggle_pet.bat` 开关。
3. **效率与体验功能完整保留**
   - 多段注释胶囊、图片预览关闭按钮防误触、512K 上下文圆环 + Gemini Pulse、分类模型选择器、交付文件右键直达本地文件夹、全量简体中文。
4. **AI Agent 托管与小白双击双支持**
   - 新增 `AGENT_INSTALL.md`（直接丢给 Antigravity / Codex 一键自动装好）。
   - 新增 `install_windows.bat`、`install_theme_only.bat`、`toggle_pet.bat`、`uninstall_windows.bat`。
