# npx animaquill（local）

## 本机服务器

- 只监听本机回环地址，按 `Host` 分站点，站点名在 `*.localhost` 下。别的名字一律不答，否则别的网站能借 DNS 读到编辑器存的东西。
- 默认端口不要改：浏览器按来源（含端口）存项目和 key，换了端口用户的东西就“不见了”。
- 页面用 `@animaquill/web` 的 `webApp` 构建。命令行和服务器整个打进 `dist`，包没有依赖。
- 第三方许可清单有两份，一份跟着 `dist` 里的命令行，一份在网页里，都由 `web/src/licenses.ts` 写。
- 场景和声音接口的类型定义在 `types/`，随 npm 包发布。

## 命令行和 MCP（`src/mcp/`）

`mcp`、`check`、`describe`、`guide`。对 AI 工具只有 stdio，用官方 SDK v2 的 `serveStdio`（旧的 `initialize` 和 2026-07-28 都服务）。

**工具调用在浏览器里开着这个项目的编辑器里执行**，Node 里不直接改文件夹：`FolderProject` 只读，给 `check`、`describe`。

中转和对等进程：

- 第一个 `animaquill mcp` 当中转（`relay.ts`），在 `127.0.0.1:47300` 起的 10 个端口里抢第一个空的。
- 后来的当它的对等进程（`link.ts`），用 `~/.animaquill/mcp-key` 派生的 HMAC 互证，互证文本带协议和端口。消息用 zod 校验（`peer.ts`）。
- 中转退出后重新选，没答的调用用同一个 id 重发。只有真交给过页面的调用换中转后才带 `again`。

谁能连：

- 中转只收 `Host` 为本机、`Origin` 在名单里的页面。默认名单只有 `npx animaquill` 的编辑器和官方站点，**不是整个 `*.localhost`：场景站点也在那下面，跑的是不可信的代码**。
- 加名单用 `--allow-origin`，或 `animaquill mcp allow-origin`（写进 `~/.animaquill/mcp.json`）。
- Linux 上再查连接的用户（`uid.ts`）。

找不到页面时：

- 有连着的页面就让它们弹“在等”的通知；没有就用 `open-browser.ts` 开 `<最近连过的来源>/?open=<id>`，地址只能在 `Origin` 名单里。打开浏览器用 `execFile`（Windows 是 `rundll32`），测试用 `ANIMAQUILL_OPEN`。
- 最多等 20 秒回 `editor-opening`，2 分钟回 `editor-not-open`。

工具清单：

- 就是 `createToolset` 的（`mcpToolsOf`，测试比对浏览器的），`instructions` 是 `mcpInstructions()`。两边握手时比 `TOOLSET_VERSION` 和 `mcpListHash`。
- 插件市场清单是仓库根上的 `.claude-plugin/marketplace.json`，插件就是整个仓库，技能在 `skills/animaquill/`。格式按 Claude Code 的文档由测试核对。

编辑器那一侧见 `packages/ui/src/local-ai/bridge/CLAUDE.md`。
