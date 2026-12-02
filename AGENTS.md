# AGENTS.md — PhoneControl 项目上下文

本文件供 AI 编码助手与开发者快速了解项目架构、功能和当前实现状态。面向使用者的说明见 `README.md`。

## 一、项目定位

多设备 Android 群控桌面应用（当前版本 **0.3.0**），基于 **Tauri 2 + React 19 + TypeScript + Rust/Tokio**。核心能力：统一管理多个 ADB 服务器下的 Android 设备，实时预览画面，把点击/滑动/输入/命令广播到选中设备。

## 二、整体架构

```
┌─ 前端 React 19 (Vite) ─────────────────────────────────┐
│ App ── useDevices / useStreamEvents / useStream        │
│  ├─ Sidebar: ServerList / FpsSlider / DeviceList      │
│  ├─ DeviceGrid: DeviceThumb × N + DeviceFocusOverlay  │
│  └─ Toolbar: 文本 / Shell / 导航键 / MTP 切换          │
│ 状态: Zustand (设备/选择/禁用/流状态/分页/焦点)        │
└──────┬──────────────────────┬──────────────────────────┘
       │ ① Tauri Commands     │ ② Tauri Events     ③ 本地 WebSocket
       │ invoke(...)          │ listen(...)        ws://127.0.0.1:32199
┌──────▼──────────────────────▼──────────────────────▼────┐
│ Rust 后端 (src-tauri)                                    │
│  lib.rs: 18 个 command + 群控调度                        │
│  state.rs: 共享状态(servers/tokens/control sockets/信号量)│
│  adb/: device · server · commands · stream ·            │
│        scrcpy_client · scrcpy_control                    │
│  ws.rs: 按 serial 分频道的 H.264 帧总线                  │
│  config.rs: ~/.phone_control/servers.json 持久化        │
└──────┬───────────────────────────────────────────────────┘
       │ adb / scrcpy 子进程（本地或远程 ADB server）
```

三条通信通道职责分明：**控制指令走 Tauri Command**，**状态通知走 Tauri Event**（`devices-updated` / `stream-status` / `stream-error`），**高频视频帧走本地 WebSocket**（避免 IPC 的 JSON 序列化开销）。

## 三、核心功能

### 1. 服务器与设备管理

- 多 ADB 服务器（本地 + 远程 `-H/-P`），增删改、启停、配置持久化；启动及状态切换时自动刷新设备列表（前端在 0/800/2500ms 做三次补偿刷新）。
- 设备按 serial 或型号搜索、在线状态展示、禁用/启用、批量全选/取消、ID 复制（聚焦层）、scrcpy 独立窗口投屏。
- 后端每 300 秒轮询一次设备；详情通过**一次** `adb shell` 合并获取分辨率/型号/电量（`wm size` / `getprop` / `dumpsys battery`，以 `---DELIM---` 分隔），分批富化后渐进推送 `devices-updated`。

### 2. 投屏预览（重点）

- **scrcpy H.264 直传**：后端不解码、不转 JPEG，只把裸 NAL 打包成二进制帧（`version/serial/type/seq/pts/宽高/NAL`，v4 帧头），前端用 **WebCodecs VideoDecoder 硬件解码 → Canvas** 渲染。
- 每设备独立 WS 连接 + 每 serial 一个 decoder；`canvasRegistry` 让同一帧同时绘制到缩略图和聚焦层，打开聚焦无需重启流。
- 稳定性设计：SPS/PPS 缓存并在关键帧前补发（容忍晚订阅）、v4 `seq` 检测丢帧（丢 delta 等待关键帧，丢 key 重建 decoder）、指数退避重连、WS 队列满即丢帧保证实时性。
- 自适应布局：`ResizeObserver` 计算缩略图尺寸/列数；分页与「总览模式」一屏显示全部设备；当前页优先启动流、相邻页预热（缩略图 220px/2fps 低码率，聚焦设备 720p/高码率）；设备横竖屏变化时自动交换控制坐标。

### 3. 群控操作

- 点击、滑动（支持时长）、文本输入、按键（Home/Back/Recents/Power）、唤醒、ADB Shell 命令、USB 文件传输（MTP）模式切换。
- 两级坐标映射：前端 `getImageLayout` 扣除 `contain` 留白，后端 `commands::scale()` 按设备真实分辨率等比缩放并 clamp。
- 批量操作以 `spawn_blocking` 并发执行；12 个 ADB permit 信号量做节流，USB 切换等关键操作通过 `acquire_many_owned(12)` 形成「独占门」；切换 MTP 前后会自动停流/按设备数量分档恢复流。
- 全局 `groupInputBusy` 互斥，防止输入操作互相冲突。

## 四、关键模块索引

| 路径 | 职责 |
|------|------|
| `src-tauri/src/lib.rs` | 入口 `run()`；18 个 `#[tauri::command]`（服务器管理 5、流 2、群控 6、scrcpy 控制 2、其他 4 等）；Ops: `tap_devices`/`swipe_devices` 先试 scrcpy 控制再 ADB 回退 |
| `src-tauri/src/state.rs` | `AppState`：`servers`、`stream_tokens`（租约 + CancellationToken）、`control_sockets`、`adb_semaphore`(12) |
| `src-tauri/src/config.rs` | `~/.phone_control/servers.json` 读写；ID 运行时生成，不持久化 |
| `src-tauri/src/ws.rs` | `WsHub` 按 serial 分发；`bind_ws_listener` 设 non-inheritable 防端口被子进程继承；v4 帧头打包 |
| `src-tauri/src/adb/device.rs` | `Device` 模型、`parse_adb_devices`、`server_args`（远程 `-H/-P`） |
| `src-tauri/src/adb/server.rs` | `poll_all_servers` 并行轮询 + 分批富化 + 事件推送 |
| `src-tauri/src/adb/commands.rs` | 所有同步 ADB shell 命令封装、坐标缩放、设备在线等待、MTP 切换 |
| `src-tauri/src/adb/stream.rs` | `start_stream_loop` 生命周期、`forward_h264_to_ws` 解包、退避重连 |
| `src-tauri/src/adb/scrcpy_client.rs` | scrcpy-server 引导、`adb forward tcp:0`、TCP 连接、日志泵 |
| `src-tauri/src/adb/scrcpy_control.rs` | scrcpy 32 字节 touch 协议（当前未启用） |
| `src/hooks/useStream.ts` | 帧解析、WebCodecs 解码、丢帧处理、WS 重连、rAF 渲染（约 600 行，最复杂） |
| `src/hooks/useAdbCommands.ts` | 封装所有 `invoke()`；横竖屏坐标交换；`client_id` 租约标识 |
| `src/components/DeviceGrid/DeviceFocusOverlay.tsx` | 单机点击/滑动/按键/唤醒/复制/禁用交互 |
| `src/store/index.ts` | Zustand 全量状态与 actions；`PAGE_SIZE = 200` |
| `src/utils/` | h264Utils（Annex B → AVC）、imageLayout（contain 坐标）、canvasRegistry |

## 五、开发命令

```bash
npm install
npm run tauri dev      # 开发模式
npm run tauri build    # 生产构建（产物在 src-tauri/target/release/bundle/）
npm test               # Vitest 前端测试
npm run build          # 仅构建前端
cd src-tauri && cargo test
```

测试栈：Vitest 4 + happy-dom + Testing Library；Rust 侧 `cargo test`。发布 workflow 会在打 tag 后上传 `.dmg`/`.msi`/`.exe` 到 GitHub Release。

## 六、修改代码时的注意事项

1. **文档与历史**：README 早期描述过「PNG 截屏 → JPEG → `<img>`」方案，已废弃；仓库中不存在 `screenshot.rs`。以本文件和实际源码为准。
2. **控制通道休眠**：`scrcpy_client.rs` 中 `control = None`，`control_sockets` 恒空；`scrcpy_control.rs` 的 touch 注入与 `scrcpy_tap`/`scrcpy_swipe` command 当前不生效。群控点击实际走 ADB 回退路径。若要重新启用 control socket，需同时检查 `stream.rs` 的 insert 时机与 `lib.rs` 的 fallback 逻辑。
3. **事件漂移**：前端监听 `stream-heartbeat`，但后端当前未 emit；`sessionId` 在前端 payload 类型中但未参与事件过滤（按 host/port 过滤）。
4. **遗留代码**：`DeviceCard.tsx`（旧版大卡片）、`useStream.ts` 的 `reconcile()`、`canvasRegistry.unregisterCanvas()`、`commands::verify_usb_file_transfer_after_tap` 均无调用方，修改时不要误以为是主路径。
5. **FPS 语义**：`fps` 滑块只影响后端流参数（聚焦流 `max_fps`、少量设备恢复流），rAF 渲染本身未限频。
6. **IPC 类型一致性**：前后端共享类型定义在 `src/types/index.ts` 与 Rust 结构体中，字段改名需两侧同步；后端 `u32` 校验要求前端传整数（历史 bug：浮点 `sourceWidth/sourceHeight` 导致坐标失效）。
7. **WebSocket 端口固定 32199**：Rust 端在启动早期 bind 并设为不可继承；前端 `WS_URL` 硬编码同端口。修改需两侧同步。
8. **配置覆盖写非原子**：`save_servers()` 直接 `fs::write`，无文件锁/备份；如需增强可靠性可考虑原子替换。

## 七、一句话概括

从「ADB 截图轮询」演进到「scrcpy H.264 直传 + WebCodecs 解码」的高并发 Android 群控台：Rust 负责设备轮询、流生命周期与 ADB 调度，React 负责自适应网格交互与解码渲染，二者通过 Commands/Events/本地 WebSocket 三通道连接。
