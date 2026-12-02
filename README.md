![Phone Control](https://github.com/0pen1/PhoneControl/blob/main/docs/img/%E6%88%AA%E5%B1%8F2026-03-20%2014.17.22.png)

# Phone Control

多设备 Android 群控桌面应用。支持实时投屏预览、批量操作、scrcpy 投屏，可同时管理本地或远程 ADB 服务器下的大量设备。基于 **Tauri 2 + React 19 + TypeScript + Rust/Tokio** 构建。

## 功能

- **多 ADB 服务器管理** — 本地/远程服务器，增删改与启停，配置持久化到 `~/.phone_control/servers.json`
- **设备自动发现** — 启动及服务器状态切换时自动刷新，运行中每 300 秒轮询；型号、电量、分辨率分批富化后渐进展示
- **实时投屏预览** — scrcpy H.264 直传，前端 WebCodecs 硬件解码 + Canvas 渲染；低延迟、低 CPU 占用
- **缩略图网格 + 聚焦大屏** — 自适应布局，点击缩略图打开聚焦窗口，可直接点击/滑动操控
- **全屏总览模式** — 一键把所有设备缩放显示在一页内
- **流式预热与分页** — 当前页优先启动视频流，相邻页后台预热；每页数量可调（默认 200）
- **批量控制** — 点击、滑动（可调时长）、文本输入、按键事件广播到所有选中设备，自动按设备分辨率与横竖屏缩放坐标
- **单设备直接交互** — 未选中的设备也可直接操控，支持「单设备 / 群控」模式切换
- **ADB Shell** — 对选中设备执行命令，逐设备显示输出，支持命令历史
- **USB 文件传输（MTP）切换** — 批量切换 USB 模式，切换前后自动停流/恢复流
- **设备管理** — 选中/禁用设备、按 serial 或型号实时筛选、设备 ID 一键复制、一键唤醒、启动 scrcpy 独立投屏
- **断线自愈** — 流状态实时展示，WebSocket 断线指数退避重连、设备掉线快速重试
- **深色主题** — 现代化深色 UI，侧边栏可折叠

## 技术栈

| 层级 | 技术 |
|------|------|
| 后端 | Rust、Tauri 2.x、Tokio、tokio-tungstenite |
| 前端 | React 19、TypeScript、Zustand、Vite 7 |
| 通信 | Tauri Commands（控制）+ Tauri Events（状态）+ 本地 WebSocket（视频帧） |
| 视频 | scrcpy-server → 裸 H.264 NAL → WebCodecs `VideoDecoder` → Canvas |
| 样式 | CSS Modules + Custom Properties |
| 测试 | Vitest + happy-dom + Testing Library / cargo test |

## 项目结构

```
phone-control/
├── src-tauri/
│   └── src/
│       ├── lib.rs               # Tauri 入口、18 个 command、群控调度
│       ├── state.rs             # AppState（服务器/流租约/控制句柄/ADB 信号量）
│       ├── config.rs            # servers.json 配置持久化
│       ├── ws.rs                # 本地 WebSocket 视频帧总线（127.0.0.1:32199）
│       └── adb/
│           ├── device.rs        # 设备模型、adb 输出解析、远程 server 参数
│           ├── server.rs        # 设备轮询与 devices-updated 事件
│           ├── commands.rs      # tap/swipe/text/keyevent/shell/MTP 等 ADB 命令
│           ├── stream.rs        # scrcpy 视频流生命周期、H.264 解包、流状态事件
│           ├── scrcpy_client.rs # scrcpy-server 引导、adb forward、TCP 连接
│           └── scrcpy_control.rs# scrcpy touch 控制协议编码（当前未启用，见下）
├── src/
│   ├── App.tsx                  # 布局与启动逻辑
│   ├── store/index.ts           # Zustand 全局状态
│   ├── types/index.ts           # 前后端共享类型定义
│   ├── hooks/
│   │   ├── useDevices.ts        # 监听设备列表事件
│   │   ├── useStreamEvents.ts   # 监听流状态/错误事件
│   │   ├── useStream.ts         # WebSocket 订阅 + WebCodecs 解码 + Canvas 渲染
│   │   └── useAdbCommands.ts    # 封装所有 Tauri command 调用
│   ├── components/
│   │   ├── Sidebar/             # 服务器列表、FPS 滑块、设备列表
│   │   ├── DeviceGrid/          # 缩略图网格、分页/总览、聚焦遮罩
│   │   └── Toolbar/             # 文本/Shell 模式、导航键、MTP 切换
│   └── utils/                   # H.264 工具、contain 布局坐标映射、Canvas 注册表
├── docs/                        # 项目介绍
├── package.json
└── vite.config.ts
```

## 环境要求

### 运行时依赖（使用本应用前必须安装）

本应用**不打包** adb 和 scrcpy，运行时直接调用系统中的外部程序：

- **[ADB](https://developer.android.com/tools/adb)** — 必须在 PATH 中可用。官方 Windows 版 scrcpy 压缩包一般附带 `adb.exe`，通过 `brew` / `apt` 安装 scrcpy 通常也会把 adb 作为依赖装上；但最终以命令行能执行 `adb version` 为准。
- **[scrcpy](https://github.com/Genymobile/scrcpy)** — 必须在 PATH 中可用，用于探测版本（`scrcpy --version`，输出如 `scrcpy 3.2`）和启动独立投屏窗口。应用会根据主版本号决定视频流协议（v3/v4）的解析方式。
- **scrcpy-server** — 应用自身会把它推送到设备 `/data/local/tmp/scrcpy-server.jar` 并直接拉起（而不是单纯调用 scrcpy GUI），因此需要能定位到 scrcpy 安装目录中的 `scrcpy-server` 文件。

安装后请先验证：

```bash
adb version
scrcpy --version
```

**配置 `SCRCPY_SERVER_PATH`（Windows 必须，macOS 通常可自动找到）**

后端按以下顺序查找 `scrcpy-server`：

1. 环境变量 `SCRCPY_SERVER_PATH`
2. `/usr/local/opt/scrcpy/share/scrcpy/scrcpy-server`
3. `/opt/homebrew/opt/scrcpy/share/scrcpy/scrcpy-server`

Windows 没有内置默认路径，必须手动设置，指向 scrcpy 解压目录里的 `scrcpy-server` 文件（以实际文件名为准，可能没有 `.jar` 后缀）：

```powershell
# 当前 PowerShell 会话临时生效
$env:SCRCPY_SERVER_PATH = "C:\path\to\scrcpy\scrcpy-server"

# 永久生效（用户级环境变量）
[Environment]::SetEnvironmentVariable("SCRCPY_SERVER_PATH", "C:\path\to\scrcpy\scrcpy-server", "User")
```

也可以通过「系统属性 → 环境变量 → 用户变量 → 新建」添加。设置后需**重启应用**（从终端启动的开发模式需重启终端）。

若未正确设置，视频流会一直重连失败，日志中出现：

```
scrcpy-server path not found (set SCRCPY_SERVER_PATH)
```

使用 Homebrew 安装 scrcpy 的 macOS 用户一般无需设置；其他非标准安装方式同样可通过该环境变量指定路径。

### 开发构建依赖

- [Node.js](https://nodejs.org/) >= 18
- [Rust](https://www.rust-lang.org/tools/install) >= 1.70

## 快速开始

```bash
npm install
npm run tauri dev      # 开发模式
npm run tauri build    # 生产构建
```

其他命令：

```bash
npm test               # 前端单元测试（Vitest）
npm run build          # 仅构建前端
cargo test             # 在 src-tauri 目录下运行 Rust 测试
```

构建产物位于 `src-tauri/target/release/bundle/`（macOS `.app`/`.dmg`、Windows `.msi`/`.exe`）。

## 使用说明

### 添加 ADB 服务器

1. 左侧 "ADB Servers" 输入 host 与 port（默认 `127.0.0.1:5037`），点击 `+` 添加
2. 点击状态圆点启用/禁用服务器，删除用 `×`
3. 本地默认服务器使用 adb 默认连接，远程服务器自动附带 `-H/-P` 参数

### 设备列表（左侧）

- 启动/服务器切换/手动点击 `↻` 均可刷新；按 serial 或型号筛选
- 点击整行选中/取消选中（仅在线设备）；`All` / `None` 批量选择
- 点击状态圆点禁用/启用设备；`▶` 启动 scrcpy 独立投屏窗口

### 设备网格（右侧）

- 点击缩略图打开聚焦大屏；右上角 `+`/`✓` 控制是否加入群控组
- 聚焦窗口内点击/滑动直接控制设备，顶部可切换「单设备 / 群控（All N）」模式
- 底部 `Per page` 调整每页数量，`◀ ▶` 翻页，`⊟/⊞` 切换总览模式
- 聚焦窗口支持 Escape 关闭、导航键、唤醒、复制 ID、禁用设备

### 批量操作（底部工具栏）

1. 用 `All` 选中目标设备，或使用聚焦窗口的群控模式
2. 发送文本、导航键、Shell 命令，或在聚焦窗口点击/滑动
3. MTP 按钮用于批量切换 USB 文件传输模式（会短暂中断并自动恢复投屏）

## 架构说明

### 三通道通信

| 通道 | 用途 | 实现 |
|------|------|------|
| Tauri Commands | 控制指令（开始/停止流、点击、滑动、文本、按键、Shell、MTP、服务器管理） | `invoke()` → `#[tauri::command]` |
| Tauri Events | 状态推送：`devices-updated`、`stream-status`、`stream-error` | `AppHandle::emit()` → `listen()` |
| 本地 WebSocket | 高频 H.264 视频帧，仅监听 `127.0.0.1:32199` | Rust 帧总线 → 前端每设备一个连接 |

视频帧不经过 Tauri IPC，避免高频 JSON 序列化；控制指令不经过 WebSocket，保持简单鉴权边界。

### 设备发现

后端每个服务器并行执行 `adb devices`（`spawn_blocking`，5s 超时），解析后立即推送占位设备列表；随后按 4 台一批在单次 shell 调用里合并执行 `wm size` / `getprop ro.product.model` / `dumpsys battery`，按 `(serial, host, port)` 匹配替换并再次推送。前端 `useDevices` 被动接收并写入 Zustand。

### 视频流链路（核心）

```
invoke('start_stream', { serial, server_host, server_port, options, client_id })
  → stream.rs::start_stream_loop（每设备一个 tokio 任务）
      → stream_tokens 复用同参数流 / client_id 租约计数 / CancellationToken 取消
      → scrcpy_client.rs：推送 scrcpy-server.jar → adb shell app_process 启动
        → adb forward tcp:0（动态端口，避免冲突）→ TCP 连接视频流
      → forward_h264_to_ws：解析 dummy byte / codec meta / frame meta（pts + 包长）
        → ws.rs::pack_h264_frame → 按 serial 广播
  → 前端 useStream.ts：parseV3Frame(v4) → WebCodecs VideoDecoder
      → rAF 循环把解码帧绘制到该 serial 注册的所有 Canvas
```

稳定性设计：

- 同一 `serial + host + port` 复用单个 scrcpy 会话，多窗口通过 `client_id` 租约计数，最后一个释放后才停流
- 缓存 SPS/PPS 并在关键帧前补发，容忍晚订阅；v4 `seq` 检测丢帧（丢 delta 等关键帧，丢 key 重建 decoder）
- 连接失败按场景退避：普通失败指数退避、USB 模式切换引起的 `device not found` 使用快速重试窗口
- WebSocket 每连接 16 帧队列，满则丢帧而非堆积，保证实时性
- Socket 设置为不可继承，防止 adb/scrcpy 子进程占用 32199 端口

### 群控输入链路

坐标经过两级转换：前端 `getImageLayout` 扣除 `object-fit: contain` 留白并按当前横竖屏方向交换宽高，后端 `commands::scale()` 按设备真实分辨率等比缩放并 clamp 到边界。批量操作通过 12 个 ADB permit 的信号量节流；MTP 切换等操作使用 `acquire_many_owned(12)` 形成独占门，避免 ADB 重枚举冲突。

### 配置

服务器配置保存在 `~/.phone_control/servers.json`：

```json
{
  "servers": [
    { "host": "127.0.0.1", "port": 5037, "enabled": true }
  ]
}
```

只持久化 host/port/enabled，服务器 ID 为运行时 UUID。写入发生在释放内存锁之后，避免 IO 阻塞命令。

## 当前实现说明

- 早期版本的「PNG 截屏 → JPEG 压缩 → `<img>` 展示」方案已移除，画面统一走 scrcpy H.264 流 + WebCodecs。
- 为提高视频稳定性，scrcpy 的第二个 control socket 当前不建立（`control = None`），因此 `scrcpy_control.rs` 的 touch 注入代码与 `scrcpy_tap` / `scrcpy_swipe` command 目前不生效；点击/滑动统一走 ADB `input tap/swipe` 路径。
- `fps` 滑块控制的是聚焦流的 `max_fps`（及少量设备时恢复流的帧率），渲染循环本身未限频。
- 仓库中保留有旧版大卡片组件 `DeviceCard.tsx` 与独立的 `reconcile()` 工具，当前页面未使用。

## License

MIT
