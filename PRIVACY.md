# Privacy

Motion Tools for After Effects runs its MCP server and After Effects bridge on the user's Mac. The runtime does not operate a publisher service, add analytics or require a publisher account. The plugin exchanges commands and results with the local Codex host over standard input/output and with After Effects through a user-local queue. Installing the marketplace from GitHub connects to GitHub.

Project names, paths, composition data and command results can appear in the Codex conversation when needed for a request. The Codex host handles conversations under the user's OpenAI settings and service terms. After Effects, the operating system and any other installed software have their own privacy practices.

AEP files and exported media remain at the locations selected by the user. The bridge keeps local request results, render state and diagnostic logs to support reconnection. To remove these records, finish active requests and renders, close the bridge, and review the plugin's data directory described in the [setup guide](plugins/after-effects-pro/skills/after-effects-pro/references/bridge.md). Review a report for sensitive project information before sharing it in the public [issue tracker](https://github.com/fuguozhoudlufei-bit/codex-after-effects-marketplace/issues).
