# AnimaQuill

AI 时代的视频编辑器：AI 为主、人工为辅，手动编辑能力同样齐全。用于制作 CSS 动画、2D 动画和 3D 动画，同时支持音频编辑和视频剪辑。

An AI-first video editor for CSS, 2D and 3D animation.

这个仓库是编辑器的全部代码和公开的项目格式。在自己的电脑上用一条命令启动，不需要账号。它不内置 AI 服务：浏览器里的 AI 助手填你自己的 key 就能用，Claude Code、Codex 这类电脑上的 AI 工具经 MCP 接进来。

## 当前状态

开发中，版本是 0.x，可以用 `npx animaquill` 试用。1.0 之前项目格式还会改，改掉的旧字段读到时直接丢弃，重要的项目请自己留备份（比如放进 Git）。

## 在自己的电脑上使用

一条命令在这台电脑上启动编辑器，用 Chrome 或 Edge 打开：

```bash
npx animaquill
```

文件夹项目、编辑、预览、导出、场景和转场、用自己 key 的浏览器 AI 助手都能用，不用登录。见 [packages/local](packages/local/README.md)。

## 部署一份自己的

编辑器是一组静态文件，没有后端。[packages/web/Dockerfile](packages/web/Dockerfile) 用你自己的网址构建它，用 Caddy 提供，用法写在文件开头。

## 开发

需要 Node.js 26 和 pnpm。

```bash
pnpm install
pnpm dev     # 在浏览器里运行编辑器（开发页）
pnpm start   # 构建并启动本机网页服务器，和 npx animaquill 一样
pnpm check   # 类型检查、lint、格式和单元测试
pnpm e2e     # 浏览器测试
```

## 项目格式

项目就是一个普通文件夹，可以放进 Git，也可以直接用工具读写。见[项目格式说明](docs/project-format.md)。

## 参与贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

[GNU Affero General Public License v3.0](LICENSE)

部分代码改编自 [pi-web](https://github.com/agegr/pi-web)（MIT），文件开头写明出处，许可全文见 [LICENSES/pi-web.txt](LICENSES/pi-web.txt)。

## 名称和图标

“AnimaQuill”这个名称和图标是项目的商标。代码按 AGPL-3.0 许可证可以自由使用、修改和分发；二次发布修改后的版本时，请换掉名称和图标，不要让人误以为是官方版本。
