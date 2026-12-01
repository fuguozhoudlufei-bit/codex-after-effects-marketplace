# AE 桥接、渲染与故障恢复

本插件的 MCP 配置键为 `after_effects_pro`。在 Codex 本地聊天中选用本插件注册的工具。不同客户端可能将插件名加在工具名前。默认队列与渲染任务记录位于当前用户的 `~/Library/Application Support/after-effects-pro/bridge`。安装程序保留原有的手工 AE 配置。

## 连接和工程

先调用 `list-installations` 和 `bridge-status`。记录 AE 版本、桥接实例、工程路径、请求 ID 及未决请求数。新安装首次启动前状态可能为 disconnected。核对这台 Mac 上的 AE 和正在处理的工程后，调用 `launch-bridge`。旧手工桥接和本插件各有独立身份与队列；如果旧桥有活动工程或任务，先沿用原连接完成任务并保存工程，正常退出再重开 AE，随后使用本插件连接。只由一个桥向同一 AE 会话提交修改。

AE 需要打开“设置 → 脚本和表达式 → 允许脚本写入文件和访问网络”。macOS 若提示自动化，仅处理针对 After Effects 的请求。保持其他应用、全盘访问和脚本警告设置原状。连接后用 `inspect-project` 核对工程路径、dirty 状态、项目清单与队列，再按 `compId` 用 `inspect-composition` 查看目标图层及关键帧数量。开始修改前再次确认路径和目标 ID，避免用户切换工程后改错文件。

## 创作、导入和保存

- 使用 `create-composition`、`create-text-layer`、`create-shape-layer` 建立可编辑构图；使用 `set-transform-keyframe` 更新指定图层、时刻和变换属性，`apply-gaussian-blur` 添加原生高斯模糊。依当前工具清单的输入 schema 提供数据。
- `import-footage` 接受本机素材绝对路径及可选的 `compId`。核实素材来源、画幅与解释，交付前复开工程核对链接。
- `save-project` 接受新的绝对 `.aep` 文件路径。为任务先准备独立的本地目录，再新建版本。用工程检查读回实际路径、合成、图层和目标关键帧；中途停止时先盘点已经生效的改动。

## 渲染和恢复

在任务工程里调用 `list-render-templates` 枚举本机模板；该操作会临时添加并移除一个渲染队列项，可能使工程进入待保存状态。已保存的工程可用 `render-project` 提供工程路径、唯一合成名、模板和全新的影片路径。保留作业 ID，在同一连接内用 `get-render` 跟踪至终态。渲染当前合成可用 `render-composition`，以 `get-request` 查询返回的请求 ID，检查既有渲染队列选择是否恢复。

遇到 pending、running 或超时，保存原 ID 并查询原请求。若渲染作业 indeterminate，核对原生渲染进程、日志、暂存文件和成品。禁止自动重放不确定的修改或渲染、清空队列或强制关闭 AE。桥接 stale 时先检查弹窗、渲染和未决请求；确认空闲且可安全重连后才使用 `launch-bridge`。重连后复核版本、活动工程和原作业状态。

## 核对真实影片

技能目录中包含[视频检查器](../scripts/inspect_video.py)。需要本机 Python 3、FFmpeg 和 ffprobe。将下面两个参数替换成实际影片绝对路径和一个全新的证据目录，从本技能目录执行：

```sh
python3 scripts/inspect_video.py "/path/to/final.mp4" "/path/to/new-review"
```

对 `inspection.json` 中的规格、SHA-256、解码帧数及 `decoder_errors` 进行核对。`frames.html` 包含全片每帧的预览，宽为 960 像素。`contact-sheet.jpg` 每秒取四帧，最多覆盖开头六秒。完整播放成片，查看异常及相邻帧；细线、字体边缘和色彩回到原分辨率复核。记录观察时刻、可复现的问题、改动及重渲染后的结果。检查器保留自动检测数据，视觉验收由实际观看完成。
