# Antigravity 社区主题与效率增强包（v3.6.1）

面向 Windows Antigravity 的六套社区主题、圣诞与跨年特别套件及 Pulse 效率工具。[查看正式版更新说明](RELEASE-NOTES-3.6.1.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows-0078D4.svg)](#方式二windows-双击一键运行)
[![Release](https://img.shields.io/badge/Release-v3.6.1-1a73e8.svg)](https://github.com/Sheopeard/antigravity-community-kit/releases)

> 💬 **社区交流与反馈 QQ 群**：**`1137980225`**（欢迎进群聊日常用法、提交主题反馈与脑洞建议！）

> 本 Fork 基于上游 v3.3.1，保留 Windows 应用内代理和 AI-Proxy-Sync，并加入输入框的 Gemini 与 Claude／GPT 双窗口额度环。控制中心与 AI-Proxy-Sync 的一键更新从本 Fork 下载带 SHA-256 的发布包。首次迁移请解压 Fork 版本并运行安装脚本。详见 [PROXY_SYNC.md](PROXY_SYNC.md)。

---

## 最快安装方式（二选一）

升级前请保存工作、完全退出 Antigravity，并备份个人插件配置和主题偏好。

### 方式一：直接交给 AI Agent 一键配置（推荐，适合不折腾命令行）

把本压缩包解压到任意英文路径后，直接在 **Antigravity / Codex / Claude Code** 等助手里发送下面这句话即可：

```text
请阅读我解压目录里的 AGENT_INSTALL.md，按里面的步骤帮我自动检查环境、安装 Antigravity Community Kit v3.6.1（默认带上 3D 桌宠；如果我不需要桌宠再跳过），并完成自检验证。
```

> Agent 会自动读取根目录的 [AGENT_INSTALL.md](AGENT_INSTALL.md)，处理好主题注入、插件启用、桌宠开关与 `app.asar` 重注提示。

### 方式二：Windows 双击一键运行

1. **先完全退出正在运行的 Antigravity**（避免 `app.asar` 被占用）。
2. 解压本压缩包到任意**不含中文/特殊符号的目录**，按需要直接双击根目录脚本：

| 脚本文件名 | 作用 | 说明 |
| --- | --- | --- |
| `install_windows.bat` | **一键完整安装** | 安装 6 套主题 + 效率插件 + 四态 3D 桌宠，并自动注入 `app.asar` |
| `install_theme_only.bat` | **仅安装主题（不装桌宠）** | 等同于 `python install.py --no-pet` |
| `toggle_pet.bat` | **桌宠一键开关 / 演示** | 安装后随时启用/停用 3D 桌宠、查状态，或打开独立测试台 |
| `uninstall_windows.bat` | **一键无损卸载还原** | 校验 SHA-256 还原官方原始 `app.asar`，并清理插件与配置 |

3. 重新打开 Antigravity 即可看到全部效果（装完如需单独开关桌宠，随时双击 `toggle_pet.bat`）。

---

## Antigravity Community Kit v3.6.1（圣诞哈基米动静双态补全与修复）

Windows 正式版。安装前请保存工作并完全退出 Antigravity。

- **补齐圣诞版「动态基米」全 5 态动画与「静态换装」完整 7 帧**：
  - 新增 5 套透明动画 WebP（`hakimi-dyn-idle / think / type / done / tree.webp`），待机/思考/打字采用 48 帧流畅呼吸摇摆、圣诞帽毛球惯性延迟跟动与 Live2D 手部高频敲键盘工艺，完成与挂树星采用逐对精准 RIFE 补帧。
  - 静态换装补全圣诞打盹（`hakimi-sleepy.webp`）与思考/打字双帧交替（`hakimi-think2.webp` / `hakimi-type2.webp`）。
  - 彻底清除头发缝隙封闭白洞与眨眼残影，修复深底异常。
- **渲染器源头接管圣诞换装，杜绝闪回蓝衣与漏装**：`renderer.js` 初始化、静态换装、动态基米及控制中心实时预览均直接读取圣诞皮肤，消除切换状态/切页瞬间闪回原版装扮的问题。
- **彻底移除圣诞套件刺耳合成音效**：删除所有 Web Audio 合成叮当/和弦音效，保持纯视觉安静交互。

## 历史版本

### v3.6.0（圣诞与跨年特别版）

Windows 正式版。安装前请保存工作并完全退出 Antigravity。

- **撤除内置汉化，无缝配合官方原生中文**：移除了 `localization_dict.json` 与前端增量翻译扫描，避免与 Antigravity 官方原生中文界面互相覆盖或产生文本闪烁。
- **修复中英双语模型选择器与运行态按钮异常**：修复官方原生中文界面下分类模型选择器思考档位滑条失效的问题；剔除模型菜单中的冗余升级横幅；修复对话进行中输入框左下角模型选择按钮被误染成实心深蓝白字药丸的样式 Bug。
- **全六主题圣诞与跨年特别套件**：
  - **顶栏双层墨线彩灯串**：零模糊光晕，采用双层描边绕环绳体、尖头水滴彩灯、弯月白高光与 6 瓣矢量星芒，悬停触发定向微摆与轻柔铃音。
  - **对话栏薄雪坡与扁平几何微场景**：14px 双层冷影薄雪坡稳居哈基米之下绝不遮挡小人，搭配稀疏暗墨线扁平礼盒、拐杖糖、冬青与雪花微件。
  - **全 5 态原画风圣诞哈基米**：覆盖待机、托腮思考、敲电脑、完成欢呼与站框触发小圣诞树挂星完整动画（移除旧悬空小帽），配套克制 GPU 微动效。
  - **100% GPU 合成层无卡顿飘雪与可抓小物件**：零主线程 Canvas rAF，对话流式输出时依然满帧丝滑；边缘随机刷出 7 种扁平暗墨圣诞小物，点击捕获触发祝福提示。
  - **离线艺术字跨年倒计时与零点烟花祝福**：内置离线 `Damion` + `Fugaz One` 字体，编辑级海报卡片与等宽防跳秒倒计时格，支持控制中心「功能模块」一键开关。

### v3.5.0 更新内容

- 谷歌、星云和浮世绘重绘首页与会话背景。新增 Muse、GPT 龙娘、Gemini 三套角色主题。原包豪斯、Claude 和赛博朋克退出转盘，旧版用户可从顶栏重新选择。
- 六套主题都有启动动画。在「外观与主题」可关闭或重播，输入、点击或滚动可跳过。系统开启减少动态效果时自动跳过。
- 开场等待首屏稳定，人物分层移动，减少全屏裁切。浮世绘合并绘制浪花。拖动档位时仅跨档刷新文字。
- 重绘档位面板、侧栏选中状态和上下文悬浮面板，恢复输入框流光，调整设置面板文字对比度。

### v3.3.1 热修内容

- **修复关闭窗口退不出后台的死锁 Bug**：修复 Windows 默认未开启 Antigravity「在后台运行（托盘）」时，内置 3D 桌宠隐藏窗口拦截进程退出的问题；已开启托盘后台常驻或多窗口场景不受影响。

## v3.3.0 核心更新内容

- **窗口外壳全主题适配 + 左侧栏重塑**：消除 Antigravity 2.37+ 顶栏与四周边框冷灰断层，6 套主题亮暗双模全画框联动；重塑左侧栏分隔线与「轻浮卡片 + 慢呼吸短胶囊」选中态（补齐 Claude 选中样式）；全站按钮与对话区融入克制阻尼浮点微交互。
- **6 主题专属光标互动光影**：Claude 暖尘苏醒、赛博朋克全息光幕+双环光圈、谷歌棱镜色散、星云紫星轨连星、神奈川克制水墨涟漪、包豪斯三原色磁针微格，并修复切主题后光影丢失。
- **星云紫昼夜同构高清重绘 & 包豪斯 1923 纯矢量**：星云紫换装原生 `1536 × 1024` 昼夜双版星象馆全景，恢复亮色 `multiply`/暗色 `lighten` 彻底不遮文字；包豪斯重绘为纯矢量构成版式。
- **Pulse「历史」日历热力图**：原 `7日` 页升级为 `历史`，新增 `每天 / 每周 / 累计总量` 三视图 Token 消耗日历卡片。
- **多段注释胶囊串位修复**：修复光标非末尾或引文含引号/长段时正文偏移进批注区的 Bug。

## v3.2.0 核心更新内容

- **Claude 主题回归**：暖纸陶土配色、Claude娘背景画（主页/对话双图）、陶土流光输入框边框、粒子唤醒光点。
- **Clawd 桌宠**：像素小螃蟹住在输入框上方，会眨眼、挥手、睡觉，生成时有思考状态。
- 赛博朋克主题去掉鸡肋的配色切换按钮。

## v3.0.0 核心更新内容

### 1. 五套亮暗双模主题大翻新（4 套重绘 + 1 套新增）
- **谷歌本系（`google`）**、**星云紫（`nebula`）**、**浮世绘·神奈川（`kanagawa`）**、**包豪斯（`bauhaus`）** 四套主题重点重绘：独立背景画布层（空白页完整展示、对话中柔和淡退不抢视线）、重绘顶栏与专属徽章按钮、毛玻璃输入框与引用胶囊。
- **全新主题《赛博朋克：边缘行者》（`edgerunners`）**：赛博高对比视觉与可切换子配色。
- 旧版 `everforest` 偏好会自动平滑迁移到 `kanagawa`。

### 2. 内置可选：哈基米四态 3D 骨骼桌宠（`plugins/hakimi-pet/`）
- 彻底砍掉旧版近 200 MB 的 WebP 帧图包，换成 **Three.js + GLB 四态实时骨骼模型**，整套插件缩水至 **~5.5 MB**，因此已直接合并进 3.0 一体包。
- 支持 `idle`（站立待机）、`think`（星芒云桌记笔记）、`type`（星芒云桌电脑打字）、`lift`（鼠标拎起物理摆动）与星芒云坐站过渡；从输入框左侧小人直接拖出，拖回输入框即刻停帧休眠。
- **完全可选**：安装时可用 `install_theme_only.bat` / `--no-pet` 跳过，安装后也可随时通过 `toggle_pet.bat` 一键停用/重新启用。

### 3. 保留并打磨全部核心效率功能
- **多段注释胶囊**：划选多段文字分别写批注，在输入框上方胶囊核对后发送，自动折叠不刷屏。
- **图片预览关闭按钮避让**：右上角「×」与 Windows 窗口按钮错开，告别误关客户端。
- **512K 上下文圆环 + Gemini Pulse 配额看板**、**分类模型选择器**、**交付文件右键直达本地目录**、**全量简体中文界面**。

---

## 命令行快速参考（进阶）

```powershell
# 预览安装步骤（不改任何文件）
python install.py --dry-run

# 完整安装（6 套主题 + 3D 桌宠 + 插件）
python install.py

# 仅安装主题，跳过 3D 桌宠
python install.py --no-pet

# 桌宠管理（查看状态 / 启用 / 停用 / 打开独立演示台）
python toggle_pet.py --status
python toggle_pet.py --enable
python toggle_pet.py --disable
python toggle_pet.py --demo

# 一键无损卸载并恢复官方原版
python uninstall.py
```

---

## 目录结构

```text
antigravity-community-kit-v3.6.1/
├── README.md                  # 本说明文档
├── AGENT_INSTALL.md           # 写给 AI Agent 的一键自动配置指南
├── AGENTS.md                  # 给本地 Agent 的代码地图（改哪儿、别乱读什么）
├── version.json               # 版本信息（供更新检查）
├── LICENSE                    # MIT 开源许可证
├── RELEASE-NOTES-3.6.1.md     # v3.6.1 圣诞双态动效补全与修复日志
├── RELEASE-NOTES-3.6.0.md     # v3.6.0 圣诞与跨年特别版更新日志
├── RELEASE-NOTES-3.5.0.md     # v3.5.0 更新日志
├── RELEASE-NOTES-3.3.0.md     # v3.3.0 更新日志
├── RELEASE-NOTES-3.2.0.md     # v3.2.0 更新日志
├── RELEASE-NOTES-3.1.1.md     # v3.1.1 更新日志
├── RELEASE-NOTES-3.0.md       # v3.0.0 更新日志
├── install_windows.bat        # Windows 双击一键完整安装
├── install_theme_only.bat     # Windows 双击仅安装主题（不含桌宠）
├── toggle_pet.bat             # Windows 双击桌宠开关与独立演示台菜单
├── uninstall_windows.bat      # Windows 双击一键无损卸载还原
├── install.py                 # 主安装 / 更新脚本（支持 --no-pet / --repatch）
├── toggle_pet.py              # 桌宠状态检查与启用/停用脚本
├── uninstall.py               # 无损还原官方 app.asar 与插件清理脚本
├── rollback_kit.py            # 一键回滚到官方原始状态（默认预览，--yes 执行）
├── docs/                      # 架构与踩坑文档（ARCHITECTURE_AND_PITFALLS.md）与展示图
├── injector/                  # app.asar 锚点注入器与启动防丢快捷方式脚本
├── theme/                     # 预编译主题 CSS/JS、圣诞与跨年套件及角色服饰资源（配合官方原生中文）
└── plugins/
    ├── gemini-pulse/          # 512K 上下文与官方配额监控插件
    ├── theme-canvas/          # 主题切换 Skill 插件
    └── hakimi-pet/            # 四态 3D 骨骼桌宠插件（内置可选，含 start-hakimi-pet.bat）
```

---

## 常见问题

1. **安装时提示 `app.asar` 被占用怎么办？**
   - 说明 Antigravity 还没完全退出（托盘里可能还挂着）。彻底退出软件后重新运行 `install_windows.bat`，或直接执行：
     ```powershell
     python "%USERPROFILE%\.gemini\antigravity\custom_theme\updater.py" --repatch
     ```
2. **装完桌宠没出来或还是旧样式？**
   - 修改 `hakimi-pet` 后必须**完全退出并重启 Antigravity**（只按 `Ctrl + R` 不会重载主进程插件），然后从输入框左侧小人按住往桌面拖出即可。
3. **官方更新 Antigravity 后主题掉了怎么办？**
   - 默认使用官方快捷方式。希望官方客户端更新后在打开快捷方式时自动重注，可用 `python install.py --protect-shortcuts` 启用启动脚本。也可运行上面的 `--repatch` 命令恢复。

---

## 安全与免责声明

- 本项目仅作社区交流与界面/插件开发参考，**不修改或绕过任何官方权限校验、配额限制、账号鉴权或安全策略**。
- 所有本地服务仅绑定 `127.0.0.1` 回环地址，零遥测上报，源码完全透明。
