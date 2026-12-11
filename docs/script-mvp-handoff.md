# 脚本功能开发进度（MVP 交接）

> 更新时间：2026-12-09（本地开发记录）  
> 目的：记录脚本功能 MVP 的当前实现状态，便于下次继续开发。

## 1. 背景与结论

- 目标：支持“用户编写脚本 → 上传到应用 → 执行 → 显示执行步骤”的批量控制能力。
- 方案结论：**脚本应内置在软件中执行（或通过软件受控接口执行）**，不建议外部脚本直接控制 ADB。
- 原因（结合本项目）：
  - 设备选择/在线状态/分辨率/服务器信息由应用维护。
  - 现有群控已有 ADB 并发信号量（`adb_semaphore`，12 permits）、坐标换算、设备状态处理。
  - 外部直连 ADB 会绕开应用状态与调度，容易与投屏/MTP/恢复流等流程冲突。

## 2. MVP 已完成内容

### 2.1 后端（Rust/Tauri）

- 新增脚本模块：`src-tauri/src/scripts/`
  - `model.rs`：脚本数据结构、校验、运行快照结构
  - `storage.rs`：脚本本地存储（`~/.phone_control/scripts/*.json`）的读取/保存/删除/列表
  - `runner.rs`：脚本执行器（按步骤顺序执行、取消、事件推送）
  - `mod.rs`：模块导出
- `src-tauri/src/state.rs`
  - `AppState` 新增 `script_runs`（运行中的取消句柄）
- `src-tauri/src/lib.rs`
  - 注册脚本命令并接入执行流程
  - 新增命令：
    - `list_scripts_cmd`
    - `save_script_cmd`
    - `delete_script_cmd`
    - `import_script_cmd`（接收脚本 JSON 文本内容并保存）
    - `run_script_with_targets`（接收脚本 + 目标设备快照并启动运行）
    - `cancel_script_cmd`
  - 执行时通过 Tauri event 推送：`script-run-updated`

### 2.2 前端（React/TS）

- 类型定义：`src/types/index.ts`
  - 新增脚本定义、步骤、运行快照等类型（MVP）
- 状态管理：`src/store/index.ts`
  - 新增 `scripts` / `activeRun` / `scriptPanelOpen`
- Hooks：
  - `src/hooks/useScripts.ts`：脚本 CRUD/导入/执行/取消调用封装
  - `src/hooks/useScriptEvents.ts`：监听 `script-run-updated` 更新运行状态
- UI：
  - `src/components/Toolbar/ScriptPanel.tsx`：脚本面板（MVP）
  - `src/components/Toolbar/ScriptPanel.module.css`：样式
  - `src/components/Toolbar/Toolbar.tsx`：新增“脚本”按钮，打开面板
  - `src/App.tsx`：挂载 `useScriptEvents()`

### 2.3 MVP 支持的脚本能力

- 动作（action）：
  - `wake`
  - `sleep`（`ms`）
  - `tap`（`coord`）
  - `swipe`（`coord`, `coord2`, `durationMs`）
  - `text`（`text`）
  - `keyevent`（`key`: `home|back|recents|power`）
- 目标：
  - UI 执行时按**当前选中且在线设备**解析目标（含分辨率/服务器信息）传给后端
  - schema 中保留 `target.mode = selected_devices | explicit_serials`（`explicit_serials` 仅预留，MVP 未做完整解析流程）
- 执行特性：
  - 按步骤顺序执行
  - 步骤内逐设备执行（复用现有 ADB 命令路径，受信号量限制）
  - 支持 `onError: stop | continue`
  - 支持取消（取消后后续步骤标记为 cancelled）
  - 实时显示步骤状态与每设备结果（可展开）

## 3. 脚本 JSON 示例（MVP）

```json
{
  "schemaVersion": 1,
  "id": "",
  "name": "示例：唤醒并点击",
  "description": "MVP 示例",
  "target": { "mode": "selected_devices" },
  "options": { "onError": "stop", "stepTimeoutMs": 30000 },
  "steps": [
    { "id": "s1", "name": "唤醒", "action": "wake" },
    { "id": "s2", "name": "等待", "action": "sleep", "ms": 500 },
    {
      "id": "s3",
      "name": "点击中下方",
      "action": "tap",
      "coord": { "space": "percent", "x": 50, "y": 80 }
    },
    { "id": "s4", "name": "返回", "action": "keyevent", "key": "back" }
  ]
}
```

坐标说明：
- `coord.space = "percent"`：`x/y` 为 0-100，后端按设备分辨率换算
- `coord.space = "px"`：需要 `sourceWidth/sourceHeight`，后端按设备分辨率映射

## 4. 本次验证结果

已通过：
- `npm test -- --run`（前端单元测试）
- `npm run build`（前端构建）
- `cargo test`（`src-tauri`，Rust 单元测试）

说明：Rust 测试中包含新增脚本校验测试（`scripts::model_tests`）。

## 5. 已知限制 / 待办（下次继续）

### 5.1 功能层面
- [ ] 脚本编辑器目前是 JSON 文本模式（无表单化步骤编辑器）
- [ ] `explicit_serials` 目标模式未做完整 UI/解析流程（目前实际执行走“当前选中在线设备”）
- [ ] 未做“全局同一时间只允许一个脚本运行”的锁（防止重复执行）
- [ ] 未做脚本运行历史持久化（当前仅展示最近一次运行快照）
- [ ] 未支持脚本步骤：`adb_shell` / `set_usb_transfer`（设计上建议后续复用现有命令）
- [ ] 未支持步骤重试、变量模板、条件分支

### 5.2 可靠性/体验
- [ ] 取消是协作式取消：若当前步骤正阻塞在某个设备命令中，可能要等该命令返回后才进入取消状态
- [ ] 执行面板目前嵌在 Toolbar 区域，后续可考虑独立抽屉/页面与更好的日志查看
- [ ] 导入目前是前端读取文件文本后传给后端保存（未做 Tauri 文件对话框直选路径）
- [ ] 脚本保存使用临时文件+重命名（比直接覆盖更安全），但仍可继续完善错误提示/备份策略

### 5.3 代码/结构
- [ ] `run_script_with_targets` 中为复用 runner 组装了 `Arc<AppState>`，后续可重构 runner 签名，避免手工克隆状态字段
- [ ] 前端脚本面板暂未拆分子组件（编辑器/列表/运行日志）
- [ ] 可补充更多测试（runner 行为、命令层集成测试、前端面板交互测试）

## 6. 下次开发建议（推荐顺序）

1. 增加“脚本运行互斥锁”（前后端都拦截重复运行）
2. 完善 `explicit_serials`（或改成显式设备选择器）并在 UI 展示目标设备数
3. 增加 `adb_shell` / `set_usb_transfer` 步骤类型（复用现有逻辑与停流/恢复流策略）
4. 增加运行历史（内存/本地文件）与失败步骤快速定位
5. 做表单化步骤编辑器（JSON 模式保留为高级模式）

## 7. 相关文件（本次主要改动）

- `src-tauri/src/lib.rs`
- `src-tauri/src/state.rs`
- `src-tauri/src/scripts/mod.rs`
- `src-tauri/src/scripts/model.rs`
- `src-tauri/src/scripts/storage.rs`
- `src-tauri/src/scripts/runner.rs`
- `src-tauri/src/scripts/model_tests.rs`
- `src/types/index.ts`
- `src/store/index.ts`
- `src/hooks/useScripts.ts`
- `src/hooks/useScriptEvents.ts`
- `src/components/Toolbar/ScriptPanel.tsx`
- `src/components/Toolbar/ScriptPanel.module.css`
- `src/components/Toolbar/Toolbar.tsx`
- `src/components/Toolbar/Toolbar.module.css`
- `src/App.tsx`
- `src/utils/scriptSchema.test.ts`
