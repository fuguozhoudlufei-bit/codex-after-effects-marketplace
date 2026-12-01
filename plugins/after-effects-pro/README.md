# After Effects Pro for Codex

在 Codex 的本地聊天里用自然语言操作这台 Mac 上的 Adobe After Effects。可以创建可编辑的 AEP、导入素材、调整图层和关键帧、启动原生渲染，并根据实际画面另存修订版。项目提供本地 MCP 服务和创作技能。

## 安装

准备好支持插件市场的 Codex、Node.js 22 或更新版本，以及已安装并可启动的 macOS 版 After Effects。插件在“应用程序”中识别 AE 2024 及更新版本的标准安装目录，真实工程和视频试验使用 AE 26.0。运行时随包提供 MCP 依赖。需要导出整片逐帧检查资料时，再准备 Python 3、FFmpeg 和 ffprobe。

在要使用插件的 Mac 上运行：

```sh
codex plugin marketplace add fuguozhoudlufei-bit/codex-after-effects-marketplace --ref v1.0.0
codex plugin add after-effects-pro@motion-tools
```

若已下载并解压完整市场，进入含 `.agents/plugins/marketplace.json` 的市场根目录，将第一条命令改为 `codex plugin marketplace add "$PWD"`。已经添加过 `motion-tools` 市场的用户可从第二条开始。安装后打开 Codex 的本地新聊天。

## 第一次连接

打开 After Effects，先保存正在编辑的工程。在 **After Effects → 设置 → 脚本和表达式** 中启用“允许脚本写入文件和访问网络”。首次启动桥接时，macOS 可能弹出自动化提示，只需要处理针对 After Effects 的请求。插件通过标准输入输出和本机私有文件队列联通 AE。创作接口只接受预先定义的操作和参数，涵盖合成、文字、形状、变换关键帧、原生高斯模糊、素材导入与渲染。

在 Codex 输入框输入 `$after-effects-pro`，从候选中选中此插件的技能，然后输入：

> 找到我安装的 AE，连接桥接，读出 AE 版本、当前工程名和合成名。只做连接检查。

有多个 AE 版本时可指定年份。如果已在使用手工配置的 AE MCP，先在原连接内完成任务并保存工程，正常退出后重开 AE，再通过插件连接。插件保留原配置，切换时只使用一组桥接工具。工程和队列恢复步骤见[桥接参考](skills/after-effects-pro/references/bridge.md)。

## 做片和修改

把素材附到聊天中，或给出本机素材目录。在新聊天里显式选择 `$after-effects-pro`，也可以直接描述需要原生 AE 制作的任务，让 Codex 根据任务选择技能。

> 用这个 Logo 做一个 6 秒的 AE 品牌片头。横屏 1920×1080，30 fps，最后停留两秒。把可编辑 AEP 和 MP4 存到一个新目录。

> 将片头的字标下移 20 像素，保持其他关键帧，另存 v002。重新渲染并对比 4 秒时的前后画面。

交付工程需保留引用素材。本地证据检查器可提取每一帧的预览图并检查文件稳定性；画面与节奏按实际播放和连续帧复核。[视频检查说明](skills/after-effects-pro/references/bridge.md#核对真实影片)

## English quick start

After Effects Pro connects **local Codex chats on macOS** to an installed copy of Adobe After Effects. Install the marketplace and plugin with the two commands above, then start a new local chat. Type `$after-effects-pro`, select the plugin skill, and describe your shot, timing and deliverables. Try “Connect to After Effects and read the current project name”, then “Animate my logo in a new six-second composition and export a versioned AEP and MP4.” Save and finish work on any existing bridge before switching to the plugin.
