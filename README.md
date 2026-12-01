# Motion Tools for After Effects

Create editable text and shape layers in Adobe After Effects from a local Codex chat on macOS. Animate keyframes, inspect your composition, save a new AEP version and render a movie.

## Install in Codex

With Codex CLI, After Effects and Node.js 22 or later installed, add the versioned marketplace and install the plugin.

```sh
codex plugin marketplace add fuguozhoudlufei-bit/codex-after-effects-marketplace --ref v1.0.0
codex plugin add after-effects-pro@motion-tools
```

Open a new local chat, type `$after-effects-pro`, select the plugin's skill and ask it to discover your After Effects installation. For file-based installation, download the marketplace archive from [Releases](https://github.com/fuguozhoudlufei-bit/codex-after-effects-marketplace/releases), extract it, then pass the extracted catalog directory to `codex plugin marketplace add`.

## 中文用法

安装后在 Codex 本机聊天里输入 `$after-effects-pro`，选择插件技能。例如：「在空工程里做一个三秒片头，文字写 MOTION，给我可编辑 AEP 和预览视频。」首次连接时按 AE 和 macOS 的提示开启必要的脚本与自动化权限。开始前先保存正在编辑的工程。

[设置与创作示例](plugins/after-effects-pro/README.md) · [发布版本与演示](https://github.com/fuguozhoudlufei-bit/codex-after-effects-marketplace/releases) · [Support](https://github.com/fuguozhoudlufei-bit/codex-after-effects-marketplace/issues) · [Privacy](PRIVACY.md) · [License and terms](TERMS.md)

This is an independently maintained community marketplace. Adobe and After Effects are trademarks of Adobe.
