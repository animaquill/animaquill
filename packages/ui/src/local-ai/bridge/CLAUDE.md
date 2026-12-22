# 编辑器连电脑上的 AI 工具

`animaquill mcp` 的中转在 `packages/local/src/mcp/`，那边的规则见 `packages/local/CLAUDE.md`。工具调用在这里执行。

- 编辑器经 WebSocket 连中转，用 P-256 签名认中转，记住允许过的。只在三种情况下连：引导页点了“连接”、权限已给并且允许过、开了自动连接。
- 每个浏览器每个项目用一把 Web Lock 选一个窗口接调用。
- 调用在 `BridgeExecutor` 里用 `createToolset` 和同一个 `ProjectStore` 执行，来源是 `ai:mcp-<会话>-<页面这次启动>-<批>`，所以能整批撤销。
- 调用带项目，页面核对后才执行。
- 按调用 id 去重，只存写类的结果文字。中转换人后重发的写调用带 `again`，页面没有记录就不执行：宁可不做，也不做两遍。
- 文件夹项目按 `animaquill.json` 的 id 加探测文件认窗口：`.animaquill/mcp/probe-<会话>.json`，经 `diskWriter` 写。只看 id 不够，复制出来的文件夹 id 一样。
