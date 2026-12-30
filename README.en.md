<div align="center">

<img src="packages/web/public/icon.svg" width="72" alt="">

# AnimaQuill

**Let AI make the video. Change anything, any time.**

Say what you want, and AI builds the animation on a timeline. If something is off, nudge it yourself, or select it and say what to change. The picture updates on the spot.

Free and open source. Runs in the browser, no account. Bring your own AI: an API key, or a Claude or ChatGPT subscription.

### [Open the editor →](https://app.animaquill.com)

[Website](https://animaquill.com/en/) · [Getting started](docs/getting-started.md) (Chinese) · [How it works](#how-it-works) · [Code structure](#code-structure) · [Changelog](CHANGELOG.md) (Chinese) · [中文](README.md)

[![npm](https://img.shields.io/npm/v/animaquill)](https://www.npmjs.com/package/animaquill) [![CI](https://github.com/animaquill/animaquill/actions/workflows/ci.yml/badge.svg)](https://github.com/animaquill/animaquill/actions/workflows/ci.yml) [![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

<img src="docs/images/hero.webp" width="100%" alt="One message in the chat: AI rewrites the title, makes the character smile and recolours the captions, marking in green what it changed">

<sub>One message, 14 changes. The real editor and a real AI, with the waiting cut short. The message says: “Change the title to ‘No more hiding today’, with ‘no more hiding’ bigger and bright yellow. Make him smile in this shot. Turn the word being sung teal in the Chinese captions.”</sub>

</div>

> The interface and most of the documentation are in Chinese for now. The AI assistant answers in whatever language you write.

## Every film here opens as a project you can edit

Not a single shot was filmed, and there is no video footage in the projects: code draws every frame. Click a film in Chrome or Edge on a computer and its project opens in the browser, with the clips, the words and the code behind the pictures. Change anything you like; you are editing your own copy. No AI needed.

<p align="center">
<a href="https://app.animaquill.com/?example=squeeze-earth"><img src="docs/images/films/squeeze-earth.webp" width="75%" alt="Squeeze the Earth: a caliper squeezes the Earth to a marble, and in the end to a black hole"></a>
<a href="https://app.animaquill.com/?example=two-dots"><img src="docs/images/films/two-dots.webp" width="23.7%" alt="Just two dots to go: the dragon AI drew comes alive once you dot its eyes"></a>
<a href="https://app.animaquill.com/?example=first-version"><img src="docs/images/films/first-version.webp" width="19.4%" alt="Let's go with the first version: a client keeps asking, the picture keeps changing"></a>
<a href="https://app.animaquill.com/?example=flawless"><img src="docs/images/films/flawless.webp" width="19.4%" alt="Flaws: 0, a hand-drawn short"></a>
<a href="https://app.animaquill.com/?example=unsent"><img src="docs/images/films/unsent.webp" width="19.4%" alt="All she wrote back was “mm”, a hand-drawn short"></a>
<a href="https://app.animaquill.com/?example=no-messages"><img src="docs/images/films/no-messages.webp" width="19.4%" alt="0 new messages, a hand-drawn short"></a>
<a href="https://app.animaquill.com/?example=no-avatar"><img src="docs/images/films/no-avatar.webp" width="19.4%" alt="The account with no avatar, a hand-drawn short"></a>
</p>

| Film | Try this once it is open |
| --- | --- |
| **[捏地球](https://app.animaquill.com/?example=squeeze-earth)** (Squeeze the Earth)<br>Science, landscape, 59 seconds | In `code/world.js`, change the Earth’s `mass` from 1 to 1.2 and save. The size of the black hole, the escape speed, the length of a month: pictures, big titles and readouts are recalculated throughout the film |
| **[就差两点](https://app.animaquill.com/?example=two-dots)** (Just two dots to go)<br>Promo, vertical, 2 min 16 s | Drag the dragon. The dragon, the snowy mountains, the city and the concert are all drawn by code |
| **[还是用第一版吧](https://app.animaquill.com/?example=first-version)** (Let's go with the first version)<br>Promo, vertical, 33 seconds | Rewrite what the client says in `code/story.js`, and the chat and the revision history follow. There are 264 clips in 33 seconds, and you can edit every one |
| **[瑕疵：0](https://app.animaquill.com/?example=flawless)** (Flaws: 0), **[她只回了一个「嗯」](https://app.animaquill.com/?example=unsent)** (All she wrote back was “mm”), **[0 条新消息](https://app.animaquill.com/?example=no-messages)** (0 new messages), **[那个没头像的号](https://app.animaquill.com/?example=no-avatar)** (The account with no avatar)<br>Shorts in a hand-drawn style, vertical, 47 to 58 seconds | Drag the characters, change their faces, rewrite the chat on the phone. In the captions, each word changes colour and pops as it is sung |

## Change one thing, and only that changes

Most AI video tools hand you a finished clip, and one small flaw means generating it all again. Here AI builds clips on a timeline that you can edit, just like the ones you make yourself.

<table>
  <tr>
    <td width="50%"><img src="docs/images/drag.webp" alt="Dragging the cap off his head, right in the picture"></td>
    <td width="50%"><img src="docs/images/ai-chat.webp" alt="What AI changed in this turn, before and after, each with its own undo"></td>
  </tr>
  <tr>
    <td valign="top"><b>Grab it and drag.</b> AI can build a scene with its characters and props as separate parts. In this one, even the cap comes off his head.</td>
    <td valign="top"><b>Every change is listed.</b> Undo only the ones you don’t want, or the whole turn at once. Your own changes stay.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/scene-code.webp" alt="Change one colour in the code and the blue hoodie in the picture turns red"></td>
    <td width="50%"><img src="docs/images/tracks.webp" alt="The timeline: Chinese and English captions, titles and pictures on their own tracks"></td>
  </tr>
  <tr>
    <td valign="top"><b>Go as deep as you like.</b> The pictures are web code written by AI. If you don’t code, drag things or ask AI. If you do, change a line, save, and the preview follows.</td>
    <td valign="top"><b>The timeline is a real one.</b> Pictures, titles, captions, music and sound effects each sit on their own tracks, and behave as they do in the editors you know.</td>
  </tr>
</table>

- **Select, then say it.** Pick a clip, a character or a caption, press `Ctrl+I`, and say “bigger” or “make it night”.
- **A plan first.** When you start a new film from one sentence, AI lays out a plan first. You edit it and give the go-ahead before it starts.
- **It checks its own work.** With a model that takes images, AI sees the picture. It also measures the sound for loudness, clipping and silence. Then it reviews its own work for missing media, text that is too small, or things running out of frame.
- **Work at the same time.** You don’t have to stop while it works. If you both change the same thing, yours wins.

AI writes code, so how come you can drag it with the mouse? See [how it works](#how-it-works).

## What you expect from a pro editor

| | |
| --- | --- |
| **Your own media** | Drag in video, images, audio and fonts |
| **Editing** | Multiple tracks, snapping, ripple, roll, slip and slide edits, speed changes that keep the pitch, reverse, freeze frames |
| **Animation** | Keyframes on position, size, rotation, colour and effects, Bézier curves, springs, easing presets, motion paths |
| **Transitions and effects** | 16 transitions; 23 picture effects: colour, LUTs, green screen, glow, shadow, mosaic and more |
| **Titles and captions** | Type right in the picture, styled titles, word-by-word animation and highlighting, bilingual captions; import SRT and VTT, or paste a script and have it split into captions (no speech recognition yet) |
| **Sound** | A mixer with EQ, compressor, limiter and reverb; record against the picture with a prompter; music and sound effects made by code |
| **Scenes** | 3D (three.js), charts and map projections (D3), formulas (KaTeX) and Lottie built in; 12 scene templates in 6 themes |
| **Export** | MP4 on your own computer, up to 4K at 60 fps, no watermark; one-click sizes for YouTube, Bilibili, Douyin and Xiaohongshu (RedNote); captions burned in or as SRT |

## Try it in 30 seconds

Open **[app.animaquill.com](https://app.animaquill.com)** in Chrome or Edge (157 or later) on a computer. Open one of the films above and change something. To have AI make a video, connect your own AI first (next section), then say what you want.

To run it on your own computer, with [Node.js](https://nodejs.org) 22 or later:

```bash
npx animaquill
```

New here? [Getting started](docs/getting-started.md) (Chinese) takes you from one sentence to your first exported MP4 in about ten minutes.

## Bring your own AI

**With an API key:** enter it in the editor. More than twenty services work, including OpenAI, Claude, Gemini, DeepSeek, Qwen, Kimi and Doubao, as well as Ollama and LM Studio on your own computer. The software is free; you pay the AI service you chose for what you use. Zhipu, MiniMax, Z.ai and NVIDIA do not allow web pages to connect directly, so use `npx animaquill` for those.

**With a Claude or ChatGPT subscription:** let Claude Code or Codex on your computer edit the project you have open. Each change it makes shows in the editor right away. This needs Node.js 22 or later.

```bash
# Claude Code: the tools, and a skill on how to use them
claude plugin marketplace add animaquill/animaquill
claude plugin install animaquill@animaquill

# Codex
codex mcp add animaquill -- npx -y animaquill@latest mcp
```

Then open a project in the editor and choose “帮助 › 连接电脑上的 AI 工具” (Help › Connect AI tools on this computer) in the menu. Claude Desktop, Cursor and VS Code work too: the same window says how, and the [local version’s README](packages/local/README.md#让-claude-code--codex-改项目) (Chinese) has more detail.

## Everything stays with you

No account, no backend, and your media is not uploaded. Choose “存到文件夹” (Save to folder) and the project is a folder on your computer: plain text plus media, fine in Git, in a [documented format](docs/project-format.md). Until then it lives only in this browser, and clearing the browser’s data deletes it. Only when you use AI do the conversation and what it needs to see go to the AI service you chose.

## Browsers

| Browser | What works |
| --- | --- |
| Chrome and Edge on a computer, 157 or later | Everything |
| Earlier Chrome and Edge | Editing, but HTML scenes only show a placeholder, and frames with scenes cannot be exported |
| Firefox | Editing, with the same limits for HTML scenes; projects stay in the browser, and AI tools on your computer cannot connect |
| Phones and tablets | Not supported |

## How it works

### AI hands over a project, not a finished film

A video generation model gives you pixels. In that MP4 there is no “title” and no “sun”, so to change one word you generate the whole shot again, and everything else shifts with it.

In AnimaQuill, AI writes **the project that makes the picture**: the timeline is data, the pictures are code, and your browser draws every frame. When AI is done, the title is still a title and the sun is still a sun, each with a name and values of its own. You can click it, and next time AI can find it too and change only that.

| | Video generation model | AnimaQuill |
| --- | --- | --- |
| What AI hands over | Pixels | A timeline, keyframes, and code for the pictures |
| Changing one word | Generate the shot again | Change one value; the rest stays |
| Doing it again | Different every time | The same project exports the same film |
| Going to 4K | Upscale, or generate again | Drawn again at 4K, with text and lines still sharp |
| Good at | Pictures that look filmed | Motion graphics, explainers, captions, data, hand-drawn styles |

The two work together: drop a generated video in, and it is one more piece of media on the timeline.

### How code written by AI becomes something you can drag

Take a very small scene: a sun and a line of text. What AI writes is a web page like this one, in `scenes/sunrise/index.html`:

```html
<!doctype html>
<style>
  #title { margin: 15vh 0 0; text-align: center; color: #fff; font: 700 130px "Noto Sans SC" }
  .sun { position: absolute; left: 50%; top: 50%; border-radius: 50%; background: #ffd166 }
</style>
<h1 id="title"></h1>
<div class="sun"></div>
<script>
  const title = document.querySelector("#title");
  const disc = document.querySelector(".sun");

  // Register an object: what can be adjusted, and where to grab it in the picture
  const sun = aq.object("sun", {
    name: "Sun",
    properties: {
      x: { type: "number", unit: "world", default: 0 },
      y: { type: "number", unit: "world", default: 160 },
      size: { type: "number", unit: "world", default: 160, min: 10 },
    },
    bounds: ({ x, y, size }) => [x - size, y - size, size * 2, size * 2, size],
    handles: ({ x, y, size }) => [
      { kind: "move", id: "move", at: [x, y], bind: { x: "x", y: "y" } },
      { kind: "scale", id: "size", at: [x + size, y], center: [x, y], bind: "size" },
    ],
  });

  // Every frame: ask the editor for the values of this moment, and draw them
  aq.frame((seconds) => {
    const { x, y, size } = sun.at(seconds);
    disc.style.width = disc.style.height = `${size * 2}px`;
    disc.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`;
    title.textContent = aq.param("title");
    document.body.style.background = aq.param("sky");
  });
</script>
```

Next to it, `scene.json` declares two parameters:

```json
{
  "name": "Sunrise",
  "entry": "index.html",
  "runtime": 1,
  "params": [
    { "id": "title", "name": "Title", "type": "text", "default": "Good morning" },
    { "id": "sky", "name": "Sky", "type": "color", "default": "#14213d" }
  ]
}
```

This is what it becomes in the editor. Every row of the property tree at the bottom left can be changed and can have keyframes. (The names in the picture are in Chinese: 标题 is the title, 天空 the sky, 太阳 the sun.)

<img src="docs/images/scene-objects.webp" width="100%" alt="The sunrise scene in the editor: the sun has a frame and handles in the picture, and the property tree below lists the parameters, the title element and the sun with its position and size, each with keyframes of its own">

Once the scene runs, the editor finds what can be adjusted in three places:

| In the code | What you can adjust | Its name in the project |
| --- | --- | --- |
| Parameters declared in `scene.json` | The words of the title, the colour of the sky | `param.title`, `param.sky` |
| Page elements with an `id`, no extra code needed | Position, scale, rotation, opacity, blur, colours | `element.title.opacity` and so on |
| Objects registered with `aq.object` | Whatever the object says it has, and you can drag it in the picture | `object.sun.x`, `object.sun.y`, `object.sun.size` |

**The point is that the drawing and the values are kept apart.** The code only says “the sun has a position and a size; draw it there”. Where it is and when it moves is stored on the clip in the timeline:

```json
{
  "id": "clip_sunrise",
  "start": "0",
  "duration": "5",
  "source": { "kind": "scene", "scene": "sunrise" },
  "properties": {
    "element.title.opacity": {
      "keys": [
        { "time": "1", "value": 0 },
        { "time": "2", "value": 1 }
      ]
    },
    "object.sun.y": {
      "keys": [
        { "time": "0", "value": 720, "interp": "bezier", "out": [0.2, 0] },
        { "time": "2", "value": 160, "in": [0.2, 1] }
      ]
    },
    "param.sky": {
      "keys": [
        { "time": "0", "value": "#14213d" },
        { "time": "2", "value": "#e76f51" }
      ]
    },
    "param.title": "Good morning, world"
  }
}
```

With the playhead at 3 seconds, drag the sun up and to the right. In the whole project, only these lines change:

```diff
+    "object.sun.x": 388.356164,
     "object.sun.y": {
       "keys": [
         { "time": "0", "value": 720, "interp": "bezier", "out": [0.2, 0] },
-        { "time": "2", "value": 160, "in": [0.2, 1] }
+        { "time": "2", "value": 160, "in": [0.2, 1] },
+        { "time": "3", "value": 86.027397 }
       ]
     },
```

`x` was not animated, so it simply gets a new value. `y` already had keyframes, so it gets one more at this moment. The code AI wrote has not changed by a single character.

Keeping the two apart has consequences:

- **You can’t break the code by dragging, and AI can’t wipe out your positions.** AI can redraw the sun completely; as long as it is still called `sun`, your keyframes keep working. If it gets renamed, they are not lost either: the editor lists them as unconnected, and you attach them to the new property.
- **One scene can be used many times.** Each clip has its own values, and changing one leaves the others alone.
- **The handles keep working when the scene is stuck.** The scene only says where the frame is and which handle drives which property. The editor draws the handles and works out the values.
- **You choose how deep to go.** Move, cut, retime or add a transition, and you are changing the clip. Drag the sun or edit the title, and you are changing what is in the scene. To draw it differently, open the code. Even if AI registers no objects at all, the clip and the code can still be edited; the more it registers, the more you can drag on its own.

The full interface is in [scene runtime](docs/scene-runtime.en.md).

### You and AI change the same thing, the same way

AI has no back door. When you drag a clip and when AI calls a tool, the result is the same kind of command, such as `clip.move`, `property.edit` or `file.write`:

```mermaid
flowchart LR
  you["You: drag, click, type"] --> command
  chat["AI assistant<br>in the browser"] --> command
  mcp["Claude Code, Codex<br>(through MCP)"] --> command
  files["Files changed outside<br>the editor (VS Code, Git)"] -- three-way merge --> check
  command["Command"] --> check["Worked out on a draft:<br>format, conflicts"]
  check -- something is wrong --> no["Nothing is written,<br>with the reason"]
  check -- all good --> project["Written to the project,<br>with who did it"]
  project --> preview["The preview updates"]
  project --> disk["Saved on this computer"]
  project --> undo["List of changes, undo"]
```

- **A batch happens as a whole or not at all.** Everything is worked out and checked on a draft before anything is written, so the project never stops halfway through a change.
- **Every change remembers who made it.** That is why you can undo just this turn of AI, or just one part of it, and keep what you did yourself.
- **If you both change the same thing, yours wins.** AI can only change what it has read. If you touched it since, its write is refused, and it has to read it again. While you are dragging something, AI waits for you to let go.
- **It can ask first.** Turn on “AI 改项目前先问我” (Ask me before AI changes the project), and each batch is tried out and shown to you first. What gets written must match what you approved exactly; if anything moved in between, the approval no longer counts.

### AI can see what it makes

You can’t make good pictures by writing code and never looking at the result. So more than half of the tools AI has are for looking and checking:

| Tool | What it does |
| --- | --- |
| `aq_project_status`, `aq_timeline_read`, `aq_object_read` | Read the project, a timeline, or one clip or scene in detail |
| `aq_selection_read` | Find out which clip and which moment you mean by “this” and “here” |
| `aq_edit` | Change clips, keyframes, transitions, captions and more; one batch is one step |
| `aq_file_edit`, `aq_file_write` | Change the code of scenes and sounds |
| `aq_render_frames` | Render any moments and look at them, drawn the way the export draws them; also reports errors in the code, and text that is cut off or too small |
| `aq_audio_analyze` | Measure loudness, clipping and silence |
| `aq_check_run` | Run the code that changed, and list what is still wrong |
| `aq_guide` | Look things up in the manual: how each operation is written, what scenes can use |

Models that can’t take images work too. They get it in words: what text is on the frame, where it is, and what is wrong with it.

These are the ones used most, out of 18. The assistant in the browser and `npx animaquill mcp` share the same set, so Claude Code and Codex can do just as much. The instructions for AI can also be tuned for a model and shared as a [model pack](docs/model-packs.md) (Chinese).

### How a web page becomes a video

```mermaid
flowchart LR
  plan["Render plan:<br>which clips are on now,<br>the value of each property"] --> scene & video & text
  scene["HTML scenes:<br>go to this frame,<br>captured as a picture"] --> comp
  video["Video and images:<br>decoded by WebCodecs"] --> comp
  text["Titles and captions:<br>laid out and drawn"] --> comp
  comp["Compositor:<br>transforms, effects,<br>transitions, blending"] --> screen["Preview"]
  comp --> encode["WebCodecs encoding"] --> mp4["MP4"]
  mix["Mixing engine"] --> speaker["Speakers"]
  mix --> mp4
```

1. **The timeline owns time.** Inside a scene, `requestAnimationFrame`, `setTimeout`, CSS animations, `Date` and even `Math.random` are replaced by versions that follow the timeline. A scene doesn’t know how much real time has passed, only which frame it is on. So you can scrub anywhere, and the same frame comes out the same each time. A slow computer takes longer to export, but the film drops no frames. The few things this can’t control [are listed](docs/scene-runtime.en.md#what-is-not-the-same-every-time).
2. **The browser itself turns the page into a picture.** This uses a new interface, [HTML-in-Canvas](https://github.com/WICG/html-in-canvas): the laid-out page is drawn straight into a canvas, with no screenshots and no headless browser in the background. The export draws it at the pixels of the final film, so text in 4K really is 4K. This is why Chrome or Edge 157 is needed.
3. **Preview and export share one compositor.** What you see is what you export. Only the detail and the pace differ: the preview draws the pixels your screen shows, follows the sound, and skips frames when it can’t keep up; the export draws at full size and finishes each frame before the next. Sound works the same way, with one mixing engine for both.
4. **Encoding happens on your computer too.** WebCodecs encodes, on the graphics card where it can, and [Mediabunny](https://github.com/Vanilagy/mediabunny) writes the MP4. No server is involved.

### Code written by AI runs in a sandbox

Opening someone else’s project means running someone else’s code. So the editor is split into three layers, each on a different web origin, kept apart by the browser’s own isolation:

```mermaid
flowchart TB
  subgraph editor["Editor page (trusted)"]
    ui["Interface, project, your keys,<br>AI assistant, mixing,<br>writing the MP4"]
  end
  subgraph sandbox["Compositor sandbox: no network, no storage"]
    comp["Decoding, compositing, encoding"]
    subgraph scenes["Scene sandboxes, a page for each scene"]
      s1["Scene A"]
      s2["Scene B"]
      s3["Sounds made by code"]
    end
  end
  ui -- "render plan, media in use" --> comp
  comp -- "encoded picture" --> ui
  comp -- "time, property values" --> scenes
  scenes -- "pictures, registered objects" --> comp
```

- A scene gets its own files and the media it uses, and nothing else. Your keys, your other projects and the other files on your computer are out of its reach.
- Scenes have no network. From Chrome 157 on, the `Connection-Allowlist` response header cuts off the whole page. Older browsers can only do their best, so still open only projects you trust.
- If a scene runs into an endless loop, the editor notices that it no longer answers and stops it. The other clips and your own work carry on.

## A project is a folder

```
my-film/
  animaquill.json                The project: formats, frame rate, its timelines
  assets.json                    The media it uses, with sizes, lengths and hashes
  timelines/main/timeline.json   A timeline: tracks, clips, keyframes, transitions
  scenes/sunrise/                A scene: scene.json and its HTML, CSS and JavaScript
  sounds/bgm/                    Music and sound effects made by code
  code/                          Code that scenes share
  assets/                        Video, images, audio, fonts
  AGENTS.md                      Notes for AI: the style and habits of this project
  .animaquill/                   Only for this computer, kept out of Git
```

- **It fits in Git, and the diffs make sense.** The same content is always written as the same text, with fields in a fixed order. Change one keyframe and the diff is those few lines.
- **Time is exact.** It is stored as decimals or fractions in strings, such as `"12.5"` or `"1001/30000"`, so a 29.97 fps film never drifts, however many cuts you make.
- **Everything has an ID that stays.** Renaming or moving things doesn’t break what points to them. When AI says `clip_sunrise`, it always means that one.
- **Mistakes show at once.** An unknown field, a misspelt name or an impossible value is reported with its file and place instead of being ignored.
- **You can change files while the editor is open.** Edit code in VS Code or run `git pull`, and the editor compares with what it last saw and takes in only what really changed. Where both sides changed the same place, it keeps the editor’s version and shows you the other one, so you can choose.
- **Your work is hard to lose.** Each change first goes into a log in the browser, and into the folder a second after you stop. After a crash, it picks up from the log. Before the editor overwrites what something else wrote in the folder, it keeps a copy in `.animaquill/recovered/`.

The format is public: [description](docs/project-format.md) (Chinese), [JSON Schema](packages/schema/json-schema), [a complete example](packages/schema/fixtures/v1). When the format moves on, old projects will still open.

## Code structure

It is all TypeScript, in a pnpm workspace. The whole product is in this repository; there is no server part elsewhere.

```
packages/
  schema/      The project format: structure, validation, JSON Schema, migrations
  core/        Project model and commands, undo, three-way merge, keyframes, render plan. No DOM; runs in Node.js too
  host/        The storage and folders the editor needs, as the browser provides them
  media/       Reading video and images, making proxy files
  audio/       Mixing engine, audio effects, speed changes that keep the pitch
  scene/       Scene runtime: virtual time, pages into pictures, sandbox, detecting stuck scenes
  scene-kit/   Libraries built in for scenes (aq/kit, three.js, D3, KaTeX, anime.js, Lottie) and templates
  render/      Compositor: decoding, text, effects, transitions, encoding
  tools/       What AI gets: tools, manual, prompts, model packs
  agent/       The AI assistant in the browser: conversations, retries, more than twenty AI services
  fonts/       Fonts that come with the editor
  ui/          The interface: timeline, keyframes, properties, chat, export
  web/         Puts it together as a static site, with the example projects
  local/       The npm package animaquill: local server, command line, MCP
docs/          Getting started, project format, scene runtime
skills/        The skill that comes with the Claude Code plugin
```

Dependencies only go one way. `schema` is at the bottom with `core` above it; `render`, `audio` and `tools` build on `core`; `ui` makes an editor of them; `web` and `local` ship it.

| Where | What it uses |
| --- | --- |
| Interface | React 19, [dockview](https://github.com/dockview/dockview) (docking), Monaco (code editor). The timeline and curves are drawn on our own canvas, and scroll smoothly with 5,000 clips and 50,000 keyframes |
| Project model | [Yjs](https://github.com/yjs/yjs) (changes made in several windows come together), Zod (one definition for types, validation and the parameters of the AI tools) |
| Picture and sound | HTML-in-Canvas, Canvas 2D, WebGL, WebCodecs, AudioWorklet, Mediabunny |
| AI | [pi](https://github.com/earendil-works/pi) (the conversation loop, and talking to each model), the official MCP SDK |
| Tests | Vitest and Playwright, plus randomised tests for undo, merging and writing folders, where a bug could lose work |

Four rules to know before you change the code:

1. **Projects change only through commands.** The interface, AI, the command line and outside files alike.
2. **Preview and export are one path.** A frame depends only on its time and its input.
3. **Nothing in a project is trusted.** Its code runs only in the sandbox, and paths can’t lead out of the project.
4. **The format stays compatible.** Changing it means a new version and a migration, and the old example projects must always open.

The rest is in [CLAUDE.md](CLAUDE.md) and the `CLAUDE.md` of each package (Chinese), written for people and for the AI tools that work in this repository.

## Documentation

- [Getting started](docs/getting-started.md) (Chinese): from one sentence to your first exported video
- [Local version, command line and MCP](packages/local/README.md) (Chinese)
- [Project format](docs/project-format.md) (Chinese), [what scenes can use](docs/scene-runtime.en.md), [model packs](docs/model-packs.md) (Chinese)

## Develop, or host your own

Needs Node.js 26 and pnpm 12.

```bash
git clone https://github.com/animaquill/animaquill.git
cd animaquill
pnpm install
pnpm dev     # http://localhost:5173
```

The editor is a set of static files. [packages/web/Dockerfile](packages/web/Dockerfile) builds it for your own addresses and serves it with Caddy; instructions are at the top of the file. If you changed the code and others use your site, say where your source is with the build argument `AQ_SOURCE_URL`, as the AGPL asks.

[Issues](https://github.com/animaquill/animaquill/issues/new/choose) in English are welcome. We cannot merge outside code yet: that needs a contributor agreement, which is not ready ([CONTRIBUTING.md](CONTRIBUTING.md), Chinese). Please report security problems [privately](SECURITY.md). If you like it, a star helps others find it.

## License

The code is under [AGPL-3.0](LICENSE). **The videos and projects you make are yours**; the license does not cover them.

The third-party code in each version, with its licenses, is listed at `/THIRD_PARTY_LICENSES.txt` on the site. Some code is adapted from [pi-web](https://github.com/agegr/pi-web) (MIT), see [LICENSES](LICENSES).

The songs in the four hand-drawn shorts are included by permission and are not under the AGPL. To use them anywhere else, ask their rights holders: [example-songs.txt](LICENSES/example-songs.txt).

The AnimaQuill name and icon are trademarks of the project. Please replace them in modified versions you distribute, so that nobody takes them for the official one.
