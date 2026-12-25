<div align="center">

<img src="packages/web/public/icon.svg" width="72" alt="">

# AnimaQuill

**Let AI make the video. Take over any time.**

Say what you want, and AI builds the animation on a timeline. Every clip, keyframe and line of code stays yours to edit.

**[Open the web app](https://app.animaquill.com)** · [Changelog](CHANGELOG.md) (Chinese) · [中文](README.md)

[![npm](https://img.shields.io/npm/v/animaquill)](https://www.npmjs.com/package/animaquill) [![CI](https://github.com/animaquill/animaquill/actions/workflows/ci.yml/badge.svg)](https://github.com/animaquill/animaquill/actions/workflows/ci.yml) [![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

<img src="docs/images/hero.webp" width="100%" alt="Ask in chat, AI builds the animation on the timeline, then adjust it by hand">

</div>

> The interface and most of the documentation are in Chinese for now. The AI assistant answers in whatever language you write.

## Try it in 30 seconds

Nothing to install, no account. Open **[app.animaquill.com](https://app.animaquill.com)** in Chrome or Edge on a computer, and say what video you want or open one of the examples.

To run it on your own computer, with [Node.js](https://nodejs.org) 22 or later:

```bash
npx animaquill
```

## Why it is different

- **AI edits the project, not a finished clip.** What it makes is on the timeline: clips, keyframes and scene code you can keep editing. Undo one change or everything it did in a turn, and your own changes stay.
- **Scenes are real web pages.** HTML, CSS, SVG and JavaScript, which AI models already write well. Text and shapes stay sharp at any resolution.
- **Manual editing is complete.** Multiple tracks, ripple, roll and slip trimming, speed and reverse, keyframe curves and springs, transitions and effects, titles and captions, voice recording and an audio mixer.
- **Bring your own AI.** Use the built-in assistant with your own API key from OpenAI, Anthropic, Google, DeepSeek or some twenty others, or let Claude Code or Codex on your computer edit the open project with the subscription you have.
- **You own everything.** A project can be a folder on your computer: plain text plus media, fine in Git, in a [documented format](docs/project-format.md). There is no account and no backend, and your media is not uploaded. Only when you use AI do the conversation and what it needs to see go to the AI provider you chose.

<table>
  <tr>
    <td width="33%"><img src="docs/images/timeline.webp" alt="The timeline, with scenes, captions, music and sound effects"></td>
    <td width="33%"><img src="docs/images/ai-chat.webp" alt="The AI assistant and what it changed"></td>
    <td width="33%"><img src="docs/images/scene-code.webp" alt="The code of a scene next to its picture"></td>
  </tr>
  <tr>
    <td align="center">Timeline and keyframes</td>
    <td align="center">See what AI changed</td>
    <td align="center">Scenes are HTML</td>
  </tr>
</table>

The start page has five examples: four hand-drawn animated shorts, and a film on why the sky is blue. Open one, take it apart and change it: in the hand-drawn ones you can drag the characters, change their faces, and rewrite what is on a phone or a blackboard. The first version of “天空为什么是蓝的” (why the sky is blue) was made by AI in AnimaQuill, from one message.

## Connect Claude Code or Codex

```bash
# Claude Code: the tools, and a skill on how to use them
claude plugin marketplace add animaquill/animaquill
claude plugin install animaquill@animaquill

# Codex
codex mcp add animaquill -- npx -y animaquill@latest mcp
```

Then open a project in the editor and choose “帮助 › 连接电脑上的 AI 工具” (Help › Connect AI tools on this computer) in the menu. Claude Desktop, Cursor and VS Code work too: the same window says how.

## Browsers

| Browser                                     | What works                                                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Chrome and Edge on a computer, 157 or later | Everything                                                                                                                |
| Earlier Chrome and Edge                     | Editing, but HTML scenes only show a placeholder, and frames with scenes cannot be exported                               |
| Firefox                                     | Editing, with the same limits for HTML scenes; projects stay in the browser, and AI tools on your computer cannot connect |
| Phones and tablets                          | Not supported                                                                                                             |

## Host your own

The editor is a set of static files, without a backend. [packages/web/Dockerfile](packages/web/Dockerfile) builds it for your own addresses and serves it with Caddy; how is at its top. If you changed the code and others use your site, say where your source is with the build argument `AQ_SOURCE_URL`, as the AGPL asks.

## Develop

Needs Node.js 26 and pnpm 12.

```bash
git clone https://github.com/animaquill/animaquill.git
cd animaquill
pnpm install
pnpm dev     # http://localhost:5173
```

[Issues](https://github.com/animaquill/animaquill/issues/new/choose) in English are welcome. We cannot merge outside code yet: that needs a contributor agreement, which is not ready ([CONTRIBUTING.md](CONTRIBUTING.md), Chinese). Please report security problems [privately](SECURITY.md).

## License

The code is under [AGPL-3.0](LICENSE). **The videos and projects you make are yours**, and it does not apply to them.

The third-party code in each version, with its licenses, is listed at `/THIRD_PARTY_LICENSES.txt` on the site. Some code is adapted from [pi-web](https://github.com/agegr/pi-web) (MIT), see [LICENSES](LICENSES).

The four songs in the example films are included by permission and are not under the AGPL. To use them anywhere else, ask their rights holders: [example-songs.txt](LICENSES/example-songs.txt).

The AnimaQuill name and icon are trademarks of the project. Please replace them in modified versions you distribute, so that nobody takes them for the official one.
