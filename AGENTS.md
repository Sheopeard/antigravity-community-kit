# AGENTS.md · Antigravity Community Kit 代码地图（给本地 Agent）

> 用途：新开对话的 Agent 先读这一份，就知道改哪儿、别乱读什么。
> 对应版本：v3.6.0。安装 SOP 看 `AGENT_INSTALL.md`，架构/踩坑原理看 `docs/ARCHITECTURE_AND_PITFALLS.md`，用户说明看 `README.md`。本文件只做代码地图，不重复那三份。
> 铁律：**不要整读 `theme/dist/renderer.js`（2.6MB / 8923 行，含 base64 内嵌图）**。按下面行号区间 + grep 锚点定位，只读目标段。

---

## 1. 一分钟总览：这包怎么工作

```
install.py ──部署──► ~/.gemini/antigravity/custom_theme/
                        ├─ app/renderer.js + theme.css + outfits/   (前端注入资产)
                        ├─ injector/                                 (主进程注入脚本)
                        └─ updater.py (= install.py 自拷贝, --repatch 重注)
             ──部署──► ~/.gemini/config/plugins/{gemini-pulse,theme-canvas,hakimi-pet}
             ──补丁──► Antigravity app.asar (只换 dist/utils.js + 塞 dist/custom-theme-main.js)

运行时: app.asar 里的 custom-theme-main.js (主进程)
          └─ dom-ready 时把 theme.css (User Origin) + renderer.js 注入页面
               └─ renderer.js 画主题/菜单/圆环/桌宠舞台, 并连本地 pulse sidecar (127.0.0.1 随机端口)
                    └─ gemini-pulse sidecar (Node) 查宿主 LS RPC 配额/上下文, SSE 推给前端
```

- 主题切换是 O(1)：所有皮肤都在 `theme.css` 里，切换只改根节点 `data-agy-theme` 属性（`applyThemeMode`）。
- 偏好双写：localStorage + 经 pulse 的 `/api/kit-prefs` 落盘（冷启动随机端口时靠落盘恢复）。
- 桌宠是独立 Electron 窗口（hakimi-pet 插件），前端只负责拖出/拖回的桥接。

## 2. 目录地图

| 路径 | 是什么 | 改它的时机 |
|---|---|---|
| `theme/dist/renderer.js` | 前端全部逻辑（见 §3 分段，末尾内嵌 `christmas.js`） | 菜单/拨盘/圆环/模型选择器/Clawd/注释胶囊/圣诞互动引擎 |
| `theme/dist/theme.css` | 全部皮肤样式（见 §4 分段，末尾内嵌 `christmas.css`） | 配色/背景画/组件外观/圣诞与跨年样式 |
| `theme/dist/christmas.js` + `christmas.css` | 圣诞与跨年独立源码模块（幂等嵌入 `renderer.js` / `theme.css` 标记区块） | 节日灯串/薄雪坡/5 态圣诞哈基米/GPU 飘雪/跨年倒计时 |
| `theme/outfits/christmas/*.webp` | 圣诞套件 7 张无白边透明 RGBA WebP（5 态哈基米 + 树 + 雪人） | 更换圣诞角色与摆件贴图 |
| `theme/outfits/<theme>/muse-*.webp` | Muse 舞台 7 姿势图（kanagawa/bauhaus/nebula/claude 各 7 张）+ `dynamic/` 4 张动态 | 换姿势图（文件名别改） |
| `injector/custom-theme-main.js` | 主进程注入器：dom-ready 注入、端口探测、桌宠桥、右键菜单主进程侧 | 注入失效/端口/桌宠拉起问题 |
| `injector/patch_asar_stable.py` | app.asar 字节级补丁器（--check/--ensure/--restore 等） | 官方升级后重注、注入校验 |
| `injector/launch_antigravity.pyw` | 无窗启动器（快捷方式指向它，启动前确保补丁） | 启动链问题 |
| `install.py` | 安装/自更新/重注（自拷贝为 custom_theme/updater.py） | 安装流程、插件启用、快捷方式改写 |
| `uninstall.py` / `rollback_kit.py` | 卸载还原 / 分步回滚（asar→插件→资产） | 还原逻辑 |
| `toggle_pet.py` + `toggle_pet.bat` | 桌宠开关/状态/演示台 | 桌宠管理 |
| `install_windows.bat` / `install_theme_only.bat` / `uninstall_windows.bat` | 双击入口（标题含版本号！） | 入口参数 |
| `plugins/gemini-pulse/` | 配额/上下文 sidecar（见 §5） | 配额数据、抽屉 UI、本地文件打开 API |
| `plugins/hakimi-pet/` | 四态 3D 桌宠（见 §6） | 桌宠行为/模型/音效 |
| `plugins/theme-canvas/` | 只有 plugin.json + theme-switcher 技能（SKILL.md） | 触发词/切换流程说明 |
| `version.json` | 版本元数据（更新校验的远程比对源之一） | 发版必改 |
| `RELEASE-NOTES-*.md` | 各版说明 | 发版新增 |
| `docs/ARCHITECTURE_AND_PITFALLS.md` | 注入时机/asar 补丁/CSS 优先级/性能实测 | 改注入或 CSS 前必读 |

## 3. renderer.js 分段（锚点为准）

| 行号 | 段 | 内容与关键锚点 |
|---|---|---|
| 1–463 | 头部：常量/偏好/更新校验/主题注册表 | `KIT_VERSION`(9行,发版必改)、`KIT_REPO`、`KIT_PREFS_DEFAULTS`(93,功能开关默认值)、`checkKitUpdate`/`compareSemver`(141–~230,12h 静默查 GitHub)、`DIAL_THEMES`(300,6 套主题 id/标签/色点)、`LEGACY_THEME_MAP`、`TITLEBAR_COLORS`(340)、`applyThemeMode`(426)、偏好落盘 `persistKitStateToDisk`/`hydrateKitStateFromDisk` |
| 464–587 | （已撤除内置汉化） | v3.6.0 起已撤除前端内置汉化与 `localization_dict.json`，直接配合 Antigravity 官方原生中文界面使用 |
| 588–2614 | Part 2 内嵌样式串 | 大段模板字符串 CSS（组件样式，与 theme.css 分工：这里是 JS 注入的控件样式）。**别整读**，grep 类名定位 |
| 2615–3464 | Part 3 Muse 舞台 | `isBusy/detectWorkActivity`(忙碌判定)、`applyPoseFrame`(姿势帧)、`say/placeSayBubble`(气泡)、`layoutMuseStage`(避让布局)、`mountMuseHakimi` |
| 3465–4235 | Part 4 上下文圆环+Pulse 抽屉 | `ensurePulseSideDrawer`、`syncHostConversation`(会话 id 识别)、`renderCodexPopoverContent`(圆环弹层)、`connectTelemetryStream`(SSE)、`normalizeTelemetryPort` |
| 4236–5001 | Part 4.2 主题拨盘+控制中心菜单 | `ensureThemeDialPop`(旋转拨盘)、`renderControlCenterUpdateTab`(更新与关于页)、`mountCodexRingAndTopTheme`(顶栏挂载)、`ensureControlCenterHotkey` |
| 5002–6225 | Part 4.3 模型选择器 | 分类模型菜单+Effort 滑杆；`parseNativeModelMenu`、`applyOptimisticSelection`、原生菜单 stealth 隐藏(`markStealth`) |
| 6226–6462 | Part 4.5 本地文件右键菜单 | `detectFileContextTarget`、`callLocalOpenApi`(调 pulse /api/local-open)、Artifact 卡片解析 |
| `6463–7250` 附近 | Part 5 Observer+艺术层+Clawd | `AGY_V22_ART_LAYER_START/END` 内含 6 主题统一互动光影引擎（`ensureThemeInteractiveFx` / `#agy-theme-fx`）、星云紫昼夜高清双图、包豪斯 1923 纯矢量与 Clawd 像素蟹状态机（`clawdSetState/clawdPlay`）；`ensureArtLayer/layoutArtLayer`、`ensureObserver` |
| 7251–7493 | Part 9 桌宠桥 | `bindMusePetDrag`(拖出/拖回)、`postPetBridge/connectPetBridge`(与 hakimi-pet 窗口通信) |
| 7494–8923 | 多段注释胶囊 | `bindCodexQuote`、`renderCodexQuoteCard`、`flushCodexQuotesAndSubmit`(拼 prompt 提交)、Lexical 输入框适配 `findLexicalComposerEditor` |

导航技巧：`grep -n "Part " renderer.js` 看分段；`grep -n "function 名字"` 定位函数；长行（>400 字符）多为 base64 图片，跳过别读。

## 4. theme.css 分段（~3940 行）

| 行号 | 段 |
|---|---|
| 29–523 | §1 主题令牌：1.1 google / 1.2 nebula / 1.3 kanagawa / 1.4 bauhaus / 1.6 claude / 1.7 off（改配色先改这里的变量） |
| 524–923 | §2 宿主令牌绑定 + §3 共享骨架（侧栏/顶栏/输入框/弹层） |
| 924–1044 | §4 结构护栏（图片预览关闭钮避让等）+ §5 控制中心 minimal/eco 模式 |
| 1045–1367 | §6 艺术层 `#agy-art-layer`（各主题背景画：6.1 google/6.2 nebula/6.3 kanagawa/6.4 bauhaus/6.5 claude） |
| 1368–1817 | §7 顶栏与主题按钮 + §8 新组件语义令牌 |
| 1818–2502 | EDGERUNNERS 皮肤整段（`EDGERUNNERS-SKIN v1 START/END` 包裹，独立维护） |
| 2504–2631 | §5.x 输入框渐变描边环（各主题色+流动动画） |
| 2632–2984 | CLAUDE 深层：陶土流光边框、按钮手感、Clawd 栖息样式与状态动画（`data-state=idle/thinking/done`） |
| 2987–3945 | `AGY_SHELL_SIDEBAR_CONTENT_POLISH v1`：全主题 `.agy-inset-shell` 外壳接管、左侧栏重塑与呼吸胶囊选中态、阻尼微交互、对话区润色、星云紫 v4.2 昼夜双图（`multiply`/`lighten`）与包豪斯 1923 样式 |

CSS 铁律：所有皮肤规则必须限定 `html[data-agy-theme="..."]` 作用域（User Origin `!important` 串味坑，见 ARCHITECTURE §3）。

## 5. gemini-pulse 插件

- `plugin.json` / `sidecars/pulse/sidecar.json`：插件与 sidecar 声明（node server.mjs，常驻重启，`has_web_ui:false`）。
- `sidecars/pulse/server.mjs`(460行)：HTTP 服务。路由：`/api/events`(SSE)、`/api/metrics`、`/api/settings`、`/api/kit-prefs`(偏好落盘)、`/api/local-open`(右键打开文件/目录，含 brain/ Artifact 解析 `resolveArtifactInBrain`)。启动后把实际端口写端口文件供主进程/前端发现（`publishPort`)。
- `sidecars/pulse/telemetry.mjs`(1021行)：查宿主 LS RPC（配额 `loadQuota`、静态元数据 1h 缓存 `ensureStaticMeta`、上下文构成、会话标题查 DB）。性能约束见 ARCHITECTURE §6：12s 轮询只打 1.9KB 的 RetrieveUserQuotaSummary，别把大接口加回高频轮询。
- `sidecars/pulse/ui.html`(104KB)：右侧抽屉 UI（iframe 加载），改抽屉外观/图表去这里。
- `pulse-depletion.js` + `.test.mjs`：配额耗尽预测及测试。

## 6. hakimi-pet 桌宠

- `plugin.json`：`autoMount:true, main:plugin-host.js`，version 跟主包走（发版同步）。
- `plugin-host.js`(428行)：主进程侧，创建桌宠窗口、IPC、桥信息 `getBridgeInfo`、原生右键菜单。**改它必须完全重启 Antigravity 生效**（Ctrl+R 只刷前端）。
- `prototype/`：Electron 桌宠本体。`main.js`(窗口/生命周期)、`preload-host.js`/`preload-pet.js`(桥)、`renderer/pet-renderer.js`+`pet.html`(桌宠渲染)、`renderer/host-renderer.js`+`host.html`(宿主侧)、`renderer/hakimi-3d-bundle.js`(Three.js 打包产物，别手改)。
- `prototype/src/` 模块：`pet-runtime.js`(运行时总装)、`state-machine.js`(四态 idle/think/type/lift)、`actions.js`、`click-reaction.js`(点击反应)、`hit-through.js`(点击穿透)、`quota-hover.js`(配额悬停)、`host-bridge.js`/`ipc-transport.js`/`protocol.js`(通信)、`manifest.js`/`assets.js`(资产加载)、`host-lifecycle.js`。
- `assets/`：`model/Hakimi.glb`(3D 模型)、`audio/*.wav`(叫声)、`manifest.json`(状态/音频映射)。
- `start-hakimi-pet.py/.bat`：独立演示台启动（找/装 Electron）。

## 7. 「改 X 去哪个文件」速查

| 想改 | 去 |
|---|---|
| 某主题配色 | theme.css §1 对应主题令牌 → 必要时 renderer.js `DIAL_THEMES`/`TITLEBAR_COLORS` 色点同步 |
| 背景画/艺术层 | theme.css §6（edgerunners 在其专段内）；claude 粒子在 renderer.js `ensureClaudeParticles` |
| 菜单/控制中心选项 | renderer.js Part 4.2 + `KIT_PREFS_DEFAULTS`(加开关先加默认值) |
| 更新校验行为 | renderer.js `checkKitUpdate`/`hasKitUpdateAvailable` + `KIT_VERSION` |
| 界面文案 | v3.6.0 已撤除内置汉化，直接配合官方原生中文界面 |
| Muse 姿势/气泡/避让 | renderer.js Part 3；换图换 theme/outfits/ 同名文件 |
| Clawd 行为/动画 | renderer.js grep `clawd`（6463–6884 区）+ theme.css 2632 起 |
| 上下文圆环/弹层 | renderer.js Part 4；数据来自 pulse telemetry.mjs |
| Pulse 抽屉 UI | plugins/gemini-pulse/sidecars/pulse/ui.html |
| 配额计算/轮询 | telemetry.mjs（先读 ARCHITECTURE §6 性能约束） |
| 模型选择器 | renderer.js Part 4.3 |
| 文件右键菜单 | renderer.js Part 4.5 + server.mjs `/api/local-open` + custom-theme-main.js 菜单段 |
| 多段注释胶囊 | renderer.js 7494 起 |
| 桌宠动作/状态 | plugins/hakimi-pet/prototype/src/state-machine.js + pet-runtime.js |
| 注入掉了/官方升级后失效 | injector/patch_asar_stable.py `--check` 先诊断；原理 ARCHITECTURE §1–2 |
| 安装/卸载/快捷方式 | install.py / uninstall.py / rollback_kit.py |

## 8. 发版清单（版本号散落在很多处，漏一处就误报更新）

2026-12-09 教训：热替换扫了 README/bat 的旧版本号，漏了 renderer.js 的 `KIT_VERSION`，菜单误报更新。发版逐项改：

1. `version.json`：version/tag/title
2. `theme/dist/renderer.js` 第 9 行 `KIT_VERSION`
3. `README.md`：标题、徽章、安装提示语、更新内容章节
4. `AGENT_INSTALL.md`：标题版本号、提示语
5. 三个 bat 标题：`install_windows.bat`、`install_theme_only.bat`、`toggle_pet.bat`（及 uninstall_windows.bat 如含版本）
6. `plugins/hakimi-pet/plugin.json` version
7. 新增 `RELEASE-NOTES-<版本>.md`
8. 全包 grep 旧版本号（如 `grep -rn "3\.2\.0" --include="*.md" --include="*.bat" --include="*.json" .` + renderer.js 单查），历史章节里的旧版号可保留、其余清零

打包：发布 zip = 本目录全部文件（顶层文件夹名 `antigravity-community-kit-v<版本>/`）。算 SHA-256 写进 GitHub Release 说明；热替换附件后必须同步更新说明里的哈希，并下载回验包内 `KIT_VERSION` 与哈希一致。注意：等长版本号替换不改变文件大小，**大小相同 ≠ 内容相同**，验证要看内容/哈希。

## 9. 本机安装与测试（用户电脑 y217）

- 已装位置：`%USERPROFILE%\.gemini\antigravity\custom_theme\app\renderer.js` / `theme.css`；插件在 `%USERPROFILE%\.gemini\config\plugins\`。
- 改前端（renderer.js/theme.css）：覆盖已装文件后 Antigravity 里 `Ctrl+R` 生效。改 `plugin-host.js`/主进程注入：必须完全退出重启。
- 改完先在本地源码目录改，再同步到已装位置测试；确认后再打包发版。别只改已装副本（下次安装会被覆盖且源码丢失）——2026-12-10 本机 KIT_VERSION 就是先改已装副本救急的。
- 注入状态检查：`python "%USERPROFILE%\.gemini\antigravity\custom_theme\injector\patch_asar_stable.py" --check`（应含 attach hook / theme main blob 为 True）。
- app.asar 被占用（Antigravity 运行中）：先 `install.py --skip-asar` 部署资产，再退出后 `updater.py --repatch`（详见 AGENT_INSTALL.md）。

## 10. 坑速记（细节看 docs/ARCHITECTURE_AND_PITFALLS.md）

- 绝不用 `@electron/asar pack` 整包重打 app.asar（丢 unpacked 标记必崩）；只走 patch_asar_stable.py 字节级替换。
- 注入挂载点必须在 `win.loadURL` 之前，否则 dom-ready 已过、皮肤随机失效。
- CSS 皮肤规则不加 `data-agy-theme` 作用域会串味（User Origin !important）。
- MutationObserver 必须跳过自有控件节点，否则无限重绘卡顿。
- 侧栏容器禁止 transform/backdrop-filter（下拉菜单被裁切）。
- pulse 高频轮询只许打小接口；大接口（GetUserStatus/GetAvailableModels）走 1h 缓存。
- 桌宠开关后要完全重启 Antigravity，Ctrl+R 不重载 plugin-host。
