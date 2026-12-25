<div align="center">

<img src="packages/web/public/icon.svg" width="72" alt="">

# AnimaQuill

**让 AI 做视频，你随时接手。**

说一句话，AI 在时间轴上做出动画。每个片段、每个关键帧、每行代码，都能自己接着改。

**[打开网页版](https://app.animaquill.com)** · [使用说明](docs/getting-started.md) · [更新记录](CHANGELOG.md) · [English](README.en.md)

[![npm](https://img.shields.io/npm/v/animaquill)](https://www.npmjs.com/package/animaquill) [![CI](https://github.com/animaquill/animaquill/actions/workflows/ci.yml/badge.svg)](https://github.com/animaquill/animaquill/actions/workflows/ci.yml) [![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

<img src="docs/images/hero.webp" width="100%" alt="在聊天栏说一句话，AI 在时间轴上做出动画，再手动调整">

</div>

## 三十秒用起来

不用装，不用注册。用电脑上的 Chrome 或 Edge 打开 **[app.animaquill.com](https://app.animaquill.com)**，写一句你想做的视频，或者先打开一个示例看看。

想在自己电脑上跑，装好 [Node.js](https://nodejs.org) 22 或更新的版本，运行：

```bash
npx animaquill
```

第一次用，跟着[使用说明](docs/getting-started.md)从一句话做到导出第一个 MP4。

## 为什么不一样

- **AI 改的是工程，不是吐一段成片。** 它做出来的片段、关键帧和场景代码都在时间轴上，你可以接着改，也可以撤掉其中一处或者整整一轮，自己改的不受影响。
- **画面就是网页。** 场景是真的 HTML、CSS、SVG 和 JavaScript，AI 本来就很会写，文字和图形在任何分辨率下都清晰。
- **手动剪辑是完整的。** 多轨时间轴，波纹、滚动、滑移修剪，变速和倒放，关键帧曲线和弹簧，转场和效果，标题和字幕，录音和混音器。
- **用你自己的 AI。** 内置的助手填你自己的 API key，DeepSeek、通义千问、Kimi、OpenAI、Anthropic 等二十多家都行；电脑上有 Claude Code、Codex，也可以让它们直接改开着的项目，用它们自己的订阅。
- **东西都在你手里。** 项目能存成你电脑上的一个文件夹，纯文本加素材，能放进 Git，[格式公开](docs/project-format.md)。没有账号，没有后端，素材不上传。只有用 AI 时，对话和它要看的内容会发给你选的 AI 服务商。

<table>
  <tr>
    <td width="33%"><img src="docs/images/timeline.webp" alt="时间轴、关键帧和混音器"></td>
    <td width="33%"><img src="docs/images/ai-chat.webp" alt="AI 助手和它改了什么"></td>
    <td width="33%"><img src="docs/images/scene-code.webp" alt="场景的代码和预览并排"></td>
  </tr>
  <tr>
    <td align="center">时间轴和关键帧</td>
    <td align="center">AI 改了什么，一眼看清</td>
    <td align="center">画面就是 HTML</td>
  </tr>
</table>

开始页有五个示例：四部手绘的动画短片，和一部讲天空为什么是蓝的。打开就能拆着看、接着改：手绘的四部里，人能拖、表情能换，手机上、黑板上的字都能改。《天空为什么是蓝的》的第一版，是在 AnimaQuill 里把要求一次说给 AI，由它做出来的。

## 接上 Claude Code 或 Codex

```bash
# Claude Code：工具和用法说明一起装好
claude plugin marketplace add animaquill/animaquill
claude plugin install animaquill@animaquill

# Codex
codex mcp add animaquill -- npx -y animaquill@latest mcp
```

然后在编辑器里打开项目，点菜单“帮助 › 连接电脑上的 AI 工具”。Claude 桌面版、Cursor、VS Code 等别的工具和细节，见[说明](packages/local/README.md#让-claude-code--codex-改项目)。

## 浏览器

| 浏览器                            | 能做什么                                                            |
| --------------------------------- | ------------------------------------------------------------------- |
| 电脑上的 Chrome、Edge，157 或更新 | 全部功能                                                            |
| 更早的 Chrome、Edge               | 能剪辑，但看不到 HTML 场景的画面，带场景的画面不能导出            |
| Firefox                           | 能剪辑，HTML 场景同上；项目只能存在浏览器里，连不上电脑上的 AI 工具 |
| 手机、平板                        | 不支持                                                              |

## 文档

- [使用说明](docs/getting-started.md)：从一句话到导出第一个视频
- [本机版、命令行和 MCP](packages/local/README.md)
- [项目格式](docs/project-format.md)、[场景能用的接口](docs/scene-runtime.md)、[模型适配包](docs/model-packs.md)

## 部署一份自己的

编辑器是一组静态文件，没有后端。[packages/web/Dockerfile](packages/web/Dockerfile) 用你自己的网址构建它，用 Caddy 提供，用法写在文件开头。改过代码再给别人用时，用构建参数 `AQ_SOURCE_URL` 写明你的源码在哪，这是 AGPL 的要求。

## 从源码运行

需要 Node.js 26 和 pnpm 12。

```bash
git clone https://github.com/animaquill/animaquill.git
cd animaquill
pnpm install
pnpm dev     # http://localhost:5173
```

更多见[参与贡献](CONTRIBUTING.md)。遇到问题、有想法，开 [Issue](https://github.com/animaquill/animaquill/issues/new/choose)；安全问题请[私下报告](SECURITY.md)。

## 许可证

代码按 [AGPL-3.0](LICENSE)。**你做出来的视频和项目归你**，不受它约束。

用到的第三方代码和它们的许可证随每个版本一起发布，在站点的 `/THIRD_PARTY_LICENSES.txt`；部分代码改编自 [pi-web](https://github.com/agegr/pi-web)（MIT），全文见 [LICENSES](LICENSES)。

示例短片里的四首歌经授权收录，不在 AGPL 之内；用到别的地方，要另外找权利人要授权，见 [example-songs.txt](LICENSES/example-songs.txt)。

“AnimaQuill”这个名称和图标是项目的商标。分发修改过的版本时请换掉，不要让人误以为是官方版本。
