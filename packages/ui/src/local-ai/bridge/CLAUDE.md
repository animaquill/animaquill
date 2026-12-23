# 编辑器连电脑上的 AI 工具

`animaquill mcp` 的中转在 `packages/local/src/mcp/`，那边的规则见 `packages/local/CLAUDE.md`。工具调用在这里执行。

- 编辑器经 WebSocket 连中转，用 P-256 签名认中转，记住允许过的。只在这些情况下连：引导页点了“连接”，`?open=` 的询问里点了“打开并连接”，“自动连接”开着，或者这个设置没动过而权限已给并且允许过。第一次连上时设置没动过就打开它；关了的从不自己连；点过“断开”也不自己连（`localAi.paused`），再点“连接”才恢复。页面本身就在这台电脑上（`npx animaquill`）时浏览器不会询问，不看权限。
- 先看 hello 里的协议号（`otherVersionIn`）：版本不合的中转别的内容一概不读，状态是 `outdated`，说哪边旧，继续找，更新后自己连上。
- 状态栏和引导页显示的“在改、在等”来自 `ToolPresence`（`../presence.ts`）和 `BridgeExecutor` 的 `busy`，不另外猜；AI 工具自己终端里的许可询问编辑器看不到。
- 每个浏览器每个项目用一把 Web Lock 选一个窗口接调用。
- 调用在 `BridgeExecutor` 里用 `createToolset` 和同一个 `ProjectStore` 执行，来源是 `ai:mcp-<会话>-<页面这次启动>-<批>`，所以能整批撤销。
- 调用带项目，页面核对后才执行。
- 按调用 id 去重，只存写类的结果文字。中转换人后重发的写调用带 `again`，页面没有记录就不执行：宁可不做，也不做两遍。
- 文件夹项目按 `animaquill.json` 的 id 加探测文件认窗口：`.animaquill/mcp/probe-<会话>.json`，经 `diskWriter` 写。只看 id 不够，复制出来的文件夹 id 一样。
