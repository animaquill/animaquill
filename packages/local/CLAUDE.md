# npx animaquill（local）

## 本机服务器

- 只监听本机回环地址，按 `Host` 分站点，站点名在 `*.localhost` 下。别的名字一律不答，否则别的网站能借 DNS 读到编辑器存的东西。
- 默认端口不要改：浏览器按来源（含端口）存项目和 key，换了端口用户的东西就“不见了”。
- 页面用 `@animaquill/web` 的 `webApp` 构建。命令行和服务器整个打进 `dist`，包只依赖 `@animaquill/fonts`：字体大又不常变，单独一个包，更新编辑器时不重新下载。npm 上还没有那一版时，发布把字体打进 `dist/fonts`、去掉这条依赖（`scripts/bundle-fonts.ts`），所以找字体只走 `src/fonts-folder.ts`。
- 第三方许可清单有两份，一份跟着 `dist` 里的命令行，一份在网页里，都由 `web/src/licenses.ts` 写。
- 场景和声音接口的类型定义在 `types/`，随 npm 包发布。`kit.d.ts` 是 `scene-kit/src/kit/kit.d.ts` 的副本，由那边的 `guide` 脚本写。

## AI 服务的转发（`src/ai-relay/`）

浏览器里的 AI 助手连不允许网页直连的服务时经它走，约定在 `host/src/ai-relay.ts`。页面有 `animaquill-ai-relay` 的 meta 才有转发（官网静态版没有），服务标了 `route: "relay"` 才走，一个服务怎么连只由 `@animaquill/agent` 的 `reachOf` 回答。

它拿着用户的 key 往外发请求，边界**一条都不能放宽**，每条在 `relay.test.ts` 有测试：

- 只在编辑器的主机名下有这个路径。`Origin`、`Sec-Fetch-Site: same-origin` 和自定义头要同时对，不回应 CORS 预检。
- 只转 https、443、域名。解析出的每个地址都要是公网的，连接就用查过的那个地址，否则域名能在检查之后改指内网。唯一的例外：内置服务的域名可以指到 `198.18.0.0/15`，那是 Clash 这类代理软件编出来的地址，域名是固定的，证书照样核对。
- 默认只放内置服务的域名，用户自填的要带“选了经本机转发”的头。
- 不跟重定向；请求头和应答头都是白名单；限大小、并发和时间；不记、不存 key 和内容。
- 代理只认 `HTTPS_PROXY`、`NO_PROXY`。

## 命令行和 MCP（`src/mcp/`）

`mcp`、`check`、`describe`、`guide`。对 AI 工具只有 stdio，用官方 SDK v2 的 `serveStdio`（旧的 `initialize` 和 2026-07-28 都服务）。

测试分两份：不用起进程的在 `mcp.test.ts`（工具清单的快照在这里），真起 `animaquill` 进程的在 `process.test.ts`，先把命令行打成一份再起，几条同时跑。

**工具调用在浏览器里开着这个项目的编辑器里执行**，Node 里不直接改文件夹：`FolderProject` 只读，给 `check`、`describe`。

不用编辑器就能答的：

- `aq_guide` 在 `animaquill mcp` 里直接回答，永远不等编辑器。
- 文件夹项目没有编辑器开着时，只读的工具（`reader.ts` 的 `FOLDER_TOOLS`）用磁盘上的文件回答，不等也不开浏览器。第一行写明这是磁盘上的内容、在哪个网址打开；读不了的文件列出位置，不当成空的；磁盘上的“读过”不带到编辑器里。

中转和对等进程：

- 第一个 `animaquill mcp` 当中转（`relay.ts`），在 `127.0.0.1:47300` 起的 10 个端口里抢第一个空的。
- 后来的当它的对等进程（`link.ts`），用 `~/.animaquill/mcp-key` 派生的 HMAC 互证，互证文本带协议和端口。消息用 zod 校验（`peer.ts`）。
- 中转退出后重新选，没答的调用用同一个 id 重发。只有真交给过页面的调用换中转后才带 `again`。

谁能连：

- 中转只收 `Host` 为本机、`Origin` 在名单里的页面。默认名单只有 `npx animaquill` 的编辑器和官方站点，**不是整个 `*.localhost`：场景站点也在那下面，跑的是不可信的代码**。
- 加名单用 `animaquill mcp allow-origin`（写进 `~/.animaquill/mcp.json`）。
- Linux 上再查连接的用户（`uid.ts`）。

找不到页面时：

- 有连着的页面就让它们弹“在等”的通知；没有就用 `open-browser.ts` 开 `<编辑器>/?open=<id>&name=<名字>`。编辑器由 `editor-site.ts` 选（正开着的 `npx animaquill`、`--editor` 或 `ANIMAQUILL_EDITOR`、最近连过的、官网），只能是 `Origin` 名单里的。打开浏览器用 `execFile`（Windows 是 `rundll32`），测试用 `ANIMAQUILL_OPEN`。
- 一次调用一共最多等 20 秒（AI 工具最短 30 秒就超时，**不要改长**）；已知给得更久的多等，第一次选文件夹、点两次“允许”也来得及：Claude Code 95 秒（两分钟才转后台），Codex 和 Claude 的别的应用 50 秒（Codex 默认 60 秒），见 `relay.ts` 的 `openWaitOf`。等不到回 `editor-opening`，2 分钟回 `editor-not-open`，都带网址和要用户做的事；浏览器打不开时马上回，说清没打开，不说“正在打开”。
- 没找到项目文件夹时跟着编辑器里在前台的项目，一个都没开就打开编辑器首页。清单读不了的结果不缓存，改好后下次调用就恢复。
- 桥协议不同的页面收到带版本的 `hello` 后被关掉，调用回 `version-mismatch`，说清哪边旧、怎么更新。只在没有版本相符的页面连着时才说。

工具清单：

- 就是 `createToolset` 的（`mcpToolsOf`，测试比对浏览器的），`instructions` 是 `mcpInstructions()`。两边握手时比 `TOOLSET_VERSION` 和 `mcpListHash`。
- 插件市场清单是仓库根上的 `.claude-plugin/marketplace.json`，插件就是整个仓库，技能在 `skills/animaquill/`。格式按 Claude Code 的文档由测试核对。

编辑器那一侧见 `packages/ui/src/local-ai/bridge/CLAUDE.md`。
