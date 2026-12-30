# AnimaQuill

**让 AI 做视频，你随时能改。** 用 HTML、CSS、JavaScript 做动画场景，在时间轴上剪辑、打关键帧、配声音，在浏览器里直接导出 MP4。

**Let AI make the video. Change anything, any time.** A video editor that runs on your own computer: animated HTML scenes, a timeline with keyframes and audio, MP4 export, and an MCP server for Claude Code and Codex. The interface is in Chinese for now. [English README](https://github.com/animaquill/animaquill/blob/main/README.en.md)

这个包在你自己的电脑上启动编辑器：一条命令开一个只有这台电脑能访问的网页服务器。不用注册，没有后端。也可以不装，直接打开[网页版](https://app.animaquill.com)。

```bash
npx animaquill
```

需要 Node.js 22 或更新的版本，和 157 或更新的 Chrome 或 Edge。启动后会打开浏览器：

```
AnimaQuill 1.0.0 已启动：http://animaquill.localhost:7651/
请用 Chrome 或 Edge 打开。只有这台电脑能访问。按 Ctrl+C 停止。
```

如果打开的不是 Chrome 或 Edge，把这个地址复制到 Chrome 或 Edge 里打开。第一次用，看[使用说明](https://github.com/animaquill/animaquill/blob/main/docs/getting-started.md)。

打开就能做，项目先存在浏览器里，点标题栏的“存到文件夹”就成了电脑上的一个文件夹，也可以一开始就建在文件夹里。不能选文件夹的浏览器（比如 Firefox）只存在浏览器里，可以下载一份。没有账号，项目不上传；你发给 AI 的内容只发到你自己填的 AI 服务。

## 让 Claude Code / Codex 改项目

**Claude Code：** 运行这两条，工具和用法说明一起装好：

```bash
claude plugin marketplace add animaquill/animaquill
claude plugin install animaquill@animaquill
```

**Codex：**

```bash
codex mcp add animaquill -- npx -y animaquill@latest mcp
```

然后在项目文件夹里打开终端，输入 `claude` 或 `codex`，试一句：

> 看看这个 AnimaQuill 项目，把片头的标题改成从下往上淡入。

第一次要修改时，编辑器会在浏览器里自动打开，问要不要打开这个项目。点“打开并连接”（这个浏览器没打开过它时，点“选文件夹并连接…”），浏览器询问时选“允许”。以后会自己连上。之后 AI 的每次修改马上出现在编辑器里，可以整批撤销。编辑器没开时，AI 也能看项目、查问题和手册。

**别的 AI 工具：** MCP 服务器的命令是 `npx -y animaquill@latest mcp`，在项目文件夹里启动，或者加 `--project <项目文件夹>`。

**不装插件，只给 Claude Code 装工具：**

```bash
claude mcp add --scope user animaquill -- npx -y animaquill@latest mcp
```

### 连不上的时候

- **浏览器没有自动打开**（远程登录的电脑、WSL 等）：打开 AI 给出的网址，点“打开并连接”。
- **说没有找到 animaquill.json**：AI 工具不是在项目文件夹里启动的。到项目文件夹里重新启动它，或者给 `mcp` 加 `--project <项目文件夹>`。
- **编辑器的连接向导里显示“没找到它”**：先在工具里确认 animaquill 这个 MCP 服务器启动了（Claude Code 里输入 `/mcp`）。
- **Codex 说服务器启动超时**：它默认只等 10 秒，第一次下载可能来不及。先运行 `npm install -g animaquill`，再把命令里的 `npx -y animaquill@latest` 换成 `animaquill`。
- **提示版本不合**：网页比命令行新时，运行 `npm install -g animaquill@latest`（用 `npx -y animaquill@latest` 的不用），再重开 AI 工具；网页旧时刷新网页。
- **AI 看不到画面**：把编辑器的标签页切到前台，后台标签页里浏览器不绘制。
- **编辑器部署在自己的网站上**：先让 AI 工具认它，`npx -y animaquill@latest mcp allow-origin <网址>`；要自动打开它，给 `mcp` 加 `--editor <网址>`，或者设环境变量 `ANIMAQUILL_EDITOR`。

## 能做什么

- 文件夹项目：项目就是电脑上的一个文件夹，可以放进 Git
- 编辑、预览、导出视频和当前帧，代理文件
- HTML 场景、关键帧、效果和转场，混音器
- 浏览器里的 AI 助手：填你自己的 API key，key 只存在这个浏览器里。智谱、MiniMax、Z.ai、NVIDIA 不允许网页直接连接，经你电脑上的 `npx animaquill` 转发，它不保存 key 和内容
- 可以安装成网页应用（Chrome 或 Edge 地址栏里的“安装”）

## 选项

```
animaquill [--port <端口>] [--no-open]
animaquill mcp|check|describe|guide [--project <项目文件夹>]
```

- `--port <端口>`：默认 7651。浏览器把项目、设置和 AI 的 key 按地址（包括端口）分开存，换了端口就看不到原来端口下存在浏览器里的项目（文件夹项目还在文件夹里，重新打开即可）。平时不要改。
- `--no-open`：不自动打开浏览器。

端口被占用时服务器不会自动换一个，而是报错退出。

上网要经代理时，设好环境变量 `HTTPS_PROXY` 再启动，转发 AI 服务就走代理；不走代理的域名写进 `NO_PROXY`：

```bash
HTTPS_PROXY=http://127.0.0.1:7890 npx animaquill
```

## 命令行

在项目文件夹里，或者加 `--project <项目文件夹>`：

- `npx animaquill check`：检查项目，列出问题；有错误时退出码是 1，没有项目时是 2，适合放进脚本。`--json` 输出 JSON。
- `npx animaquill describe`：项目概要和每条时间轴。
- `npx animaquill guide [<主题>]`：手册，比如 `guide ops/clip.move`、`guide howto/keyframes`；`--query <词>` 按关键词找。

## 它是怎么工作的

编辑器、合成器和每个场景各在一个单独的地址上运行，彼此是不同的来源，项目里的代码碰不到编辑器存的项目和 key：

| 地址                                                   | 内容           |
| ------------------------------------------------------ | -------------- |
| `http://animaquill.localhost:7651`                     | 编辑器         |
| `http://animaquill-sandbox.localhost:7651`             | 合成器（沙箱） |
| `http://animaquill-scene-0.localhost:7651` … `scene-7` | 场景（沙箱）   |

Chrome 和 Edge 把 `*.localhost` 当成这台电脑，并当作安全的地址，不需要改 hosts 文件。服务器只监听本机回环地址（127.0.0.1 和 ::1），只回答这几个名字，别的网站借不到它。

同一个端口上不要运行别的网页服务器：AnimaQuill 没在运行时，在这个端口回答 `animaquill.localhost` 的程序能读到编辑器在浏览器里存的东西。这一点防不住。

### AI 工具怎么连过来

`animaquill mcp` 经 stdio 和启动它的 AI 工具通信，在本机地址 `127.0.0.1`（端口 47300 起）等编辑器连过来，自己不联网。修改、看画面和听声音在浏览器里开着这个项目的编辑器里执行；编辑器没开时，看项目的工具直接读文件夹。在别的文件夹里启动、也没写 `--project` 时，改的是编辑器里最近一次在前台的项目。

- 只有官网和 `npx animaquill` 的编辑器能连，别的网站要你用 `allow-origin` 加进来（记在 `~/.animaquill/mcp.json`）。
- `~/.animaquill/mcp-key` 是这台电脑上 `animaquill mcp` 的身份，编辑器靠它认出连过来的是你允许过的那个；只有你自己能读。
- 时间轴、片段和关键帧要经 AnimaQuill 的工具改，它们会检查格式和别人的改动。场景代码也可以用 AI 工具自己的文件工具改，编辑器会并入。新建的项目里有一份 `AGENTS.md`，Claude Code 和 Codex 打开文件夹时会读它。

### 转发 AI 服务

`npx animaquill` 只替编辑器页面转发，别的网站和场景里的代码用不了它；只连 https 的公网地址。它不跟随重定向，不记录、不保存 key 和内容。

## 从源码运行

```bash
git clone https://github.com/animaquill/animaquill.git
cd animaquill
pnpm install
pnpm start
```

`pnpm start` 先构建再启动，参数同上，比如 `pnpm start --port 7652`。

## 许可证

AGPL-3.0-only，源码在 [github.com/animaquill/animaquill](https://github.com/animaquill/animaquill)。你做出来的视频和项目归你，不受它约束。包里第三方代码的许可证在 `dist/THIRD_PARTY_LICENSES.txt`（命令行）和 `dist/site/THIRD_PARTY_LICENSES.txt`（网页）。

示例短片里的四首歌经授权收录，不在 AGPL 之内；用到别的地方，要另外找权利人要授权，见 [example-songs.txt](https://github.com/animaquill/animaquill/blob/main/LICENSES/example-songs.txt)。

## 名称和图标

“AnimaQuill”这个名称和图标是项目的商标。代码按 AGPL-3.0 许可证可以自由使用、修改和分发；二次发布修改后的版本时，请换掉名称和图标，不要让人误以为是官方版本。
