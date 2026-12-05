# Hakimi Pet 独立透明桌宠窗与状态机原型（B 段）

本目录是 Antigravity Community Kit（MIT 许可）下的**独立 Windows/Electron 透明小角色窗最小原型**，用于在不依赖最终美术素材、开屏动画或真实 Antigravity 插件安装的前提下，验证状态机、跨窗拖出手势、透明穿透、本地 IPC 握手与宿主退出回收。

> 本原型完全原创，仅使用 Node.js 内置模块与官方 Electron 标准 API（`BrowserWindow`、`screen`、`ipcMain`），未复制或安装任何第三方 AGPL 桌宠代码。

## 目录结构

- `main.js`：Electron 主进程入口（同时支持内置模拟宿主 Harness 模式与外部 `--pipe/--token/--host-pid` Sidecar 模式，强制单实例、最多一个桌宠窗口）
- `preload-pet.js` / `preload-host.js`：开启 `contextIsolation` 与 `sandbox` 的安全预加载桥接
- `src/manifest.js`：RGBA PNG 关键帧清单契约（严格按 `lift`、`settle`、`cloud`、`idle`、`think`、`type`、`done` 顺序，兼容 `return`/`desk`/`cover`/`nose_fan`/`blep` 扩展序列）、后领锚点、腰下短过渡云罩与身前工作云桌层序定义
- `src/assets.js`：真实素材目录（`--assets <path>`）与 `manifest.json`（v1 sequences）、可选 `animations/*.webp`、`audio/*.wav` 加载器，强制路径边界约束并支持缺失安全降级
- `src/quota-hover.js`：桌宠悬停 350ms 两行额度显示（5 小时剩余百分比 `window5h.remainingPct` 与当日本地日期 `trend7d.days` 累计 Token，绝不拿周额度冒充，零使用保留 `0`，内置 TTL 防反复读取缓存）
- `src/click-reaction.js`：短按无拖动且非忙态的点按反应调度（`cover` / `nose_fan`(+自然连播 `blep`) / `blep` 轮换、冷却防叠加、归位/拖拽/忙态自动取消）
- `src/actions.js`：原生右键菜单（及 `ContextMenu`/`Shift+F10` 键盘触发）5 项命令分发（受限宿主合约「新建 Antigravity 对话」、Windows App ID `com.google.gemini.windows`「打开 Gemini」、能力门控「Gemini Live」、「返回对话框」、「喵呜」）
- `src/protocol.js`：宿主/桌宠双向协议校验（Electron 屏幕 DIP 坐标、序号 `seq`、过期 `ts`/`expiresAt`、手势 `gestureId`、受限宿主命令 `pet:command` / `host:command-ack`、取消与关停消息）
- `src/state-machine.js`：核心 6 阶段状态机（`dock` / `press` / `air` / `settle` / `desktop` / `return`）与 4 工作态（`idle` / `think` / `type` / `done`）
- `src/hit-through.js`：透明点击穿透控制器（`setIgnoreMouseEvents(true, { forward: true })`）与单实例窗口管理器
- `src/ipc-transport.js`：纯本地 IPC 通道（Windows 命名管道 `\\.\pipe\hakimi-pet-proto-*`，拒绝 TCP/网络地址，带 `sessionToken` 握手校验）
- `src/host-lifecycle.js`：宿主退出回收守护（显式 `host:shutdown`、管道断连 `ipc-disconnect`、宿主 PID 存活探活 `host-pid-exit` 三重回收）
- `src/pet-runtime.js`：主进程窗口/屏幕/穿透/状态机编排层
- `renderer/pet.html` & `renderer/pet-renderer.js`：紧凑型透明小角色窗口（几何占位可逐帧替换为 RGBA PNG）
- `renderer/host.html` & `renderer/host-renderer.js`：独立模拟宿主面板（停靠区拖出、状态切换、取消/过期包/关停回收演练）
- `tests/`：Node 内置 `node:test` 自动化单元测试

## 协议与视觉契约

1. **宿主消息格式（Electron 屏幕 DIP 坐标）**：
   ```json
   {
     "phase": "dock | press | air | settle | desktop | return",
     "state": "idle | think | type | done",
     "pointer": { "x": 520, "y": 340 },
     "dockRect": { "x": 100, "y": 100, "width": 120, "height": 120 },
     "seq": 12,
     "ts": 1764600000000,
     "gestureId": "host-g-1",
     "cancel": false
   }
   ```
2. **过期与取消保护**：
   - 同来源 `seq <= lastSeq`、超出 `expiresAt`、`ts` 超过有效期，或拖拽中 `gestureId` 不匹配的消息一律安全丢弃。
   - 拖出途中取消或失焦回到停靠态（`dock`）；从桌面拖起途中取消回到原坐位（`desktop`）；桌面稳定坐姿下失焦保持坐着且交回点击穿透。
3. **媒体替换顺序（RGBA PNG）**：
   - 清单固定顺序：`lift` -> `settle` -> `cloud` -> `idle` -> `think` -> `type` -> `done`。
   - 拎起（`lift`）锚定到后领（`collarAnchor`），帽/发/服装相对角色原点锁定对齐；松手坐下（`settle`）时收腿坐定且 `cloud` 仅在腰部下方短过渡出现；进入 `desktop` 后工作云桌始终位于小人身前。
   - 在 `manifest.entries[key].frames` 填入 RGBA PNG 路径即可逐帧替换占位图形。

## 运行自动化检查（纯 Node，不依赖 GUI）

在仓库根目录执行（Node v24 的 `node --test` 需传入具体测试路径或 glob 通配符）：

```powershell
node --test "plugins/hakimi-pet/prototype/tests/*.test.js"
```

或在 `plugins/hakimi-pet/prototype` 目录执行：

```powershell
npm test
```

语法检查与差异检查：

```powershell
node --check plugins/hakimi-pet/prototype/main.js
node --check plugins/hakimi-pet/prototype/preload-pet.js
node --check plugins/hakimi-pet/prototype/preload-host.js
node --check plugins/hakimi-pet/prototype/src/manifest.js
node --check plugins/hakimi-pet/prototype/src/protocol.js
node --check plugins/hakimi-pet/prototype/src/state-machine.js
node --check plugins/hakimi-pet/prototype/src/hit-through.js
node --check plugins/hakimi-pet/prototype/src/ipc-transport.js
node --check plugins/hakimi-pet/prototype/src/host-lifecycle.js
node --check plugins/hakimi-pet/prototype/src/pet-runtime.js
node --check plugins/hakimi-pet/prototype/renderer/pet-renderer.js
node --check plugins/hakimi-pet/prototype/renderer/host-renderer.js
git diff --check
```

## 启动真实渲染窗口人工复核

本原型仓库不附带 `node_modules`。在已安装官方 `electron`（如在本目录临时 `npm install --no-save electron` 或使用本机独立 Electron 可执行文件）后，在 `plugins/hakimi-pet/prototype` 目录运行：

```powershell
npx electron . --assets "C:/Users/ASUS/Documents/Codex/2026-12-01/new-chat-2/outputs/哈基米桌宠素材-v1"
```

也可指定外部宿主本地命名管道与可选只读本地 Pulse 接口以 Sidecar 模式运行：

```powershell
npx electron . --pipe \\.\pipe\hakimi-pet-proto-demo --token <hex-token> --host-pid <pid> --assets <assets-dir> --pulse-url http://127.0.0.1:<port>/api/metrics
```

人工复核清单：
1. 在模拟宿主窗口停靠区按住小人并直接拖出宿主窗口边界，确认同一次手势跨窗跟手且后领红十字准星对齐鼠标。
2. 在桌面空白处松手，确认出现腰下短过渡云罩后落定为桌面坐姿，且工作云桌位于小人身前。
3. 将鼠标移至透明小窗空白边缘点击底层窗口（如记事本/浏览器），确认透明点击穿透将点击交回底层应用；移回角色本体可再次拎起拖动。
4. 拖动回到宿主停靠区附近出现蓝色吸附框，松手后自动吸回停靠区并隐藏透明小窗。
5. 拖拽途中按 `Escape` 或点 `Send Cancel` 验证恢复语义；点击 `Close Host (Reclaim Pet)` 或直接关闭宿主窗口，确认透明小窗与进程被完全回收。

## 与真实 Antigravity 宿主的接入点说明（尚未实机联调）

Antigravity 现有渲染层并无官方稳定的主进程窗口/桌宠插件钩子，未来联调预计需要两处宿主侧适配：
- **停靠区 DIP 坐标与手势起点**：目前 `theme/renderer.template.js` 内的 `#hakimi-muse-stage` 仅在渲染进程 DOM 内运行；获取准确 Windows 屏幕 DIP `dockRect`（扣除标题栏/边框并兼容非 100% 缩放）需结合主进程 `BrowserWindow.getContentBounds()` 或在渲染侧换算后同步。
- **独立桌宠进程拉起与会话状态桥接**：宿主需在主进程侧创建本地命名管道（`LocalIpcServer`），将 `idle/think/type/done` 状态变化及宿主 `pid` 传给独立桌宠进程；在未获得稳定主进程钩子前，上述联调、跨高 DPI 多屏缩放下的精确坐标对齐、以及真实桌面分层窗口（`alwaysOnTop` + `setIgnoreMouseEvents`）表现均属于**待实机验收项**。
