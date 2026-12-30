<div align="center">

<img src="packages/web/public/icon.svg" width="72" alt="">

# AnimaQuill

**让 AI 做视频，你随时能改。**

说一句，AI 就在时间轴上把动画做出来。哪里不满意，自己动两下，或者框住它再说一句，画面当场就变。

开源免费，打开网页就能用，不用注册。AI 接你自己的：API key，或者 Claude、ChatGPT 的订阅。

### [打开编辑器 →](https://app.animaquill.com)

[官网](https://animaquill.com) · [使用说明](docs/getting-started.md) · [它是怎么做到的](#它是怎么做到的) · [代码结构](#代码结构) · [更新记录](CHANGELOG.md) · [English](README.en.md)

[![npm](https://img.shields.io/npm/v/animaquill)](https://www.npmjs.com/package/animaquill) [![CI](https://github.com/animaquill/animaquill/actions/workflows/ci.yml/badge.svg)](https://github.com/animaquill/animaquill/actions/workflows/ci.yml) [![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

<img src="docs/images/hero.webp" width="100%" alt="在聊天里说一句，AI 改了标题、人物的表情和字幕的颜色，改过的地方在画面和时间轴上都标成绿色">

<sub>一句话，改了 14 处。真的编辑器，真的 AI，等它想的时间剪短了。</sub>

</div>

## 这些片子，点开就是能改的工程

没有一个镜头是拍的，工程里也没有一段视频素材，每一帧都是代码现画的。用电脑上的 Chrome 或 Edge 点一部，它的工程就在浏览器里打开：片段、文字、画面的代码都在，随便改，改的是你自己那份。不用接 AI。

<p align="center">
<a href="https://app.animaquill.com/?example=squeeze-earth"><img src="docs/images/films/squeeze-earth.webp" width="75%" alt="《捏地球》：一把卡尺把地球捏成弹珠，最后成了黑洞"></a>
<a href="https://app.animaquill.com/?example=two-dots"><img src="docs/images/films/two-dots.webp" width="23.7%" alt="《就差两点》：给 AI 画的龙点上眼睛，它活了"></a>
<a href="https://app.animaquill.com/?example=first-version"><img src="docs/images/films/first-version.webp" width="19.4%" alt="《还是用第一版吧》：甲方一句一句提要求，画面一次一次变"></a>
<a href="https://app.animaquill.com/?example=flawless"><img src="docs/images/films/flawless.webp" width="19.4%" alt="《瑕疵：0》：手绘动画短片"></a>
<a href="https://app.animaquill.com/?example=unsent"><img src="docs/images/films/unsent.webp" width="19.4%" alt="《她只回了一个「嗯」》：手绘动画短片"></a>
<a href="https://app.animaquill.com/?example=no-messages"><img src="docs/images/films/no-messages.webp" width="19.4%" alt="《0 条新消息》：手绘动画短片"></a>
<a href="https://app.animaquill.com/?example=no-avatar"><img src="docs/images/films/no-avatar.webp" width="19.4%" alt="《那个没头像的号》：手绘动画短片"></a>
</p>

| 片子 | 打开以后试试 |
| --- | --- |
| **[捏地球](https://app.animaquill.com/?example=squeeze-earth)**<br>科普，横屏，59 秒 | 在 `code/world.js` 里把地球的 `mass` 从 1 改成 1.2，存一下。黑洞多大、想飞走要多快、月亮几天一圈，全片的画面、大字和读数一起重算 |
| **[就差两点](https://app.animaquill.com/?example=two-dots)**<br>宣传片，竖屏，2 分 16 秒 | 拖一下那条龙。龙、雪山、城市、演唱会，都是代码画的 |
| **[还是用第一版吧](https://app.animaquill.com/?example=first-version)**<br>宣传片，竖屏，33 秒 | 在 `code/story.js` 里换掉甲方说的话，对话和改稿记录一起变。33 秒里排了 264 个片段，每一个都能动 |
| **[瑕疵：0](https://app.animaquill.com/?example=flawless)**、**[她只回了一个「嗯」](https://app.animaquill.com/?example=unsent)**、**[0 条新消息](https://app.animaquill.com/?example=no-messages)**、**[那个没头像的号](https://app.animaquill.com/?example=no-avatar)**<br>手绘风动画短片，竖屏，47 到 58 秒 | 点住人拖开，给他换个表情，改掉手机上的聊天。字幕唱到哪个词，哪个词就变色、弹一下 |

## 改一处，就只改一处

常见的 AI 视频给你一段成片，差一点也得整段重来。这里 AI 做的是时间轴上一个个能改的片段，和你自己剪出来的一样。

<table>
  <tr>
    <td width="50%"><img src="docs/images/drag.webp" alt="在画面上把他头上的帽子拖下来"></td>
    <td width="50%"><img src="docs/images/ai-chat.webp" alt="AI 这一轮改了哪几处，改前改后都列着，可以单独撤销"></td>
  </tr>
  <tr>
    <td valign="top"><b>点住就能拖。</b>AI 做场景时能把人和道具分开，这部里连他头上的帽子都能单独拖下来。</td>
    <td valign="top"><b>改了什么，一处一处列给你。</b>不要哪处撤哪处，也能整轮撤掉。你自己改的不受影响。</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/scene-code.webp" alt="在代码里换一个颜色，旁边画面里的蓝卫衣变成红的"></td>
    <td width="50%"><img src="docs/images/tracks.webp" alt="时间轴：中英文字幕、标题、画面各在各的轨道上"></td>
  </tr>
  <tr>
    <td valign="top"><b>想改多细都行。</b>画面是 AI 写的网页代码。不会代码，照样能拖、能让它改；会的话，改一行，存一下，预览就变。</td>
    <td valign="top"><b>时间轴是完整的。</b>画面、标题、字幕、音乐、音效各在各的轨上，剪辑软件怎么用，这里就怎么用。</td>
  </tr>
</table>

- **框住再说。** 选中一个片段、一个人、一句字幕，按 `Ctrl+I`，直接说“大一点”“换成夜里”。
- **先看方案再动手。** 从一句话开始做新片子时，AI 先列方案，你改好、点头，它才做。
- **它自己会检查。** 用能看图的模型时，AI 看得到画面，也量得出声音的响度、爆音和空白。做完自己查一遍：缺没缺素材，字是不是太小，有没有超出画面。
- **你们可以同时改。** 它干活的时候你不用停手。改到同一处，听你的。

AI 写的是代码，为什么你能用鼠标拖？往下翻到[它是怎么做到的](#它是怎么做到的)。

## 专业剪辑该有的，也有

| | |
| --- | --- |
| **自己的素材** | 视频、图片、声音、字体拖进来就能用 |
| **剪辑** | 多轨、吸附、波纹、滚动、滑移、滑动，变速（保持音调）、倒放、定格 |
| **动画** | 位置、大小、旋转、颜色、效果都能打关键帧，贝塞尔曲线、弹簧、缓动预设、运动路径 |
| **转场和效果** | 16 种转场；23 种画面效果：调色、LUT、抠绿幕、发光、投影、马赛克…… |
| **文字和字幕** | 直接在画面上打字，花字、逐字动画，双语字幕，逐词变色；导入 SRT、VTT，贴文稿自动断句（还不能从声音识别字幕） |
| **声音** | 多轨混音器，均衡、压缩、限幅、混响，对着画面录音、按稿提词；配乐和音效能由代码现生成 |
| **场景** | 三维（three.js）、图表和地图投影（D3）、公式（KaTeX）、Lottie 都自带；12 个场景模板，6 套主题 |
| **导出** | 在你自己的电脑上导出 MP4，最高 4K 60 帧，没有水印；B 站、抖音、小红书的尺寸选一下就好，字幕烧进画面或另存 SRT |

## 三十秒用起来

用电脑上的 Chrome 或 Edge（157 或更新）打开 **[app.animaquill.com](https://app.animaquill.com)**，点开上面一部改改看。想让 AI 做，先接上你自己的 AI（见下一节），再写一句你想做的视频。

想在自己电脑上跑，装好 [Node.js](https://nodejs.org) 22 或更新的版本：

```bash
npx animaquill
```

第一次用，跟着[使用说明](docs/getting-started.md)，大约十分钟，从一句话做到导出第一个 MP4。

## 用你自己的 AI

**有 API key：** 填进编辑器就能用。DeepSeek、通义千问、Kimi、豆包、Claude、OpenAI、Gemini 等二十多家，也能连本机的 Ollama 和 LM Studio。软件不收钱，AI 的用量付给你选的那家。智谱、MiniMax、Z.ai、NVIDIA 不让网页直接连，要用 `npx animaquill` 打开。

**有 Claude 或 ChatGPT 的订阅：** 让电脑上的 Claude Code 或 Codex 直接改你开着的项目，它改一处，编辑器里就变一处。要装 Node.js 22 或更新的版本。

```bash
# Claude Code：工具和用法说明一起装好
claude plugin marketplace add animaquill/animaquill
claude plugin install animaquill@animaquill

# Codex
codex mcp add animaquill -- npx -y animaquill@latest mcp
```

然后在编辑器里打开项目，点菜单“帮助 › 连接电脑上的 AI 工具”。Claude 桌面版、Cursor、VS Code 的接法也在这个窗口里，更多细节见[说明](packages/local/README.md#让-claude-code--codex-改项目)。

## 东西都在你手里

没有账号，没有后端，素材不上传。点“存到文件夹”，项目就是你电脑上的一个文件夹，纯文本加素材，能放进 Git，[格式公开](docs/project-format.md)。没存之前，它只在这个浏览器里，清理浏览器数据会丢。只有用 AI 时，对话和它要看的内容会发给你选的 AI 服务商。

## 浏览器

| 浏览器 | 能做什么 |
| --- | --- |
| 电脑上的 Chrome、Edge，157 或更新 | 全部功能 |
| 更早的 Chrome、Edge | 能剪辑，但看不到 HTML 场景的画面，带场景的画面不能导出 |
| Firefox | 能剪辑，HTML 场景同上；项目只能存在浏览器里，连不上电脑上的 AI 工具 |
| 手机、平板 | 不支持 |

界面现在只有中文。

## 它是怎么做到的

### AI 交出来的是工程，不是成片

视频生成模型给你的是像素。那段 MP4 里没有“标题”，也没有“太阳”，想改一个字，只能整段再生成一次，别的地方也跟着变。

AnimaQuill 让 AI 写的是**做出画面的工程**：时间轴是数据，画面是代码，每一帧由你的浏览器现画。AI 写完，标题还是标题，太阳还是太阳，各有名字和数值。你能点中它，AI 下一次也能找到它，只改它。

| | 视频生成模型 | AnimaQuill |
| --- | --- | --- |
| AI 交出来的 | 一段像素 | 时间轴、关键帧、画面的代码 |
| 改一个字 | 整段重新生成 | 改一个值，别的都不动 |
| 再来一次 | 每次生成都不一样 | 同一个工程，导出来还是那样 |
| 换成 4K | 放大，或者重新生成 | 按 4K 重画，字和线条照样锐利 |
| 擅长 | 像实拍的画面 | 图形动画、讲解、字幕、数据、手绘风 |

两样可以一起用：生成好的视频拖进来，就是时间轴上的一个素材。

### AI 写的代码，怎么变成能拖的东西

拿一个最小的场景来说：一颗太阳，一行标题。AI 写的就是这样一个网页，放在 `scenes/sunrise/index.html`：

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

  // 登记一个对象：它有哪些能调的，在画面上从哪里抓住它
  const sun = aq.object("sun", {
    name: "太阳",
    properties: {
      x: { type: "number", name: "左右", unit: "world", default: 0 },
      y: { type: "number", name: "上下", unit: "world", default: 160 },
      size: { type: "number", name: "大小", unit: "world", default: 160, min: 10 },
    },
    bounds: ({ x, y, size }) => [x - size, y - size, size * 2, size * 2, size],
    handles: ({ x, y, size }) => [
      { kind: "move", id: "move", at: [x, y], bind: { x: "x", y: "y" } },
      { kind: "scale", id: "size", at: [x + size, y], center: [x, y], bind: "size" },
    ],
  });

  // 每一帧：问编辑器现在的值是多少，照着画
  aq.frame((seconds) => {
    const { x, y, size } = sun.at(seconds);
    disc.style.width = disc.style.height = `${size * 2}px`;
    disc.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`;
    title.textContent = aq.param("title");
    document.body.style.background = aq.param("sky");
  });
</script>
```

旁边的 `scene.json` 声明两个参数：

```json
{
  "name": "日出",
  "entry": "index.html",
  "runtime": 1,
  "params": [
    { "id": "title", "name": "标题", "type": "text", "default": "早安" },
    { "id": "sky", "name": "天空", "type": "color", "default": "#14213d" }
  ]
}
```

在编辑器里打开，它就成了这样。左下角那棵属性树，每一行都能改、能打关键帧：

<img src="docs/images/scene-objects.webp" width="100%" alt="编辑器里的日出场景：画面上的太阳有框和手柄，下面的属性树里列着参数“标题”“天空”、元素 title 和对象“太阳”的左右、上下、大小，各有各的关键帧">

场景跑起来以后，编辑器从三个地方认出能调的东西：

| 代码里写了什么 | 你能调什么 | 在项目里的名字 |
| --- | --- | --- |
| `scene.json` 里声明的参数 | 标题的字、天空的颜色 | `param.title`、`param.sky` |
| 有 `id` 的网页元素，不用另写代码 | 位置、缩放、旋转、不透明度、模糊、颜色 | `element.title.opacity` 这些 |
| 用 `aq.object` 登记的对象 | 它自己说有什么就有什么，还能在画面上拖 | `object.sun.x`、`object.sun.y`、`object.sun.size` |

**关键在于，画法和数值分开放。** 代码只说“太阳有位置和大小，照着画”。它在哪、什么时候动，存在时间轴的片段上：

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
    "param.title": "早安，世界"
  }
}
```

播放头停在第 3 秒，把太阳往右上拖一下，整个项目只变了这几行：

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

左右本来不动，就改成一个新的值；上下本来就有关键帧，就在这一刻多打一个。AI 写的代码一个字没变。

这样分开，换来几件事：

- **你拖不坏代码，AI 也冲不掉你调的位置。** 它重写太阳的画法，只要还叫 `sun`，你打的关键帧照样管用。改了名字，关键帧也不会丢，编辑器把它们列为“未连接”，接到新的属性上就行。
- **同一个场景能放很多次。** 每个片段有自己的一套数值，改这一个，不影响那一个。
- **场景卡住了，手柄也不卡。** 场景只说框在哪、哪个手柄管哪个属性；手柄由编辑器画，拖到哪、值是多少也由编辑器算。
- **改到多深都行。** 移动、切开、变速、加转场，动的是片段；拖太阳、改标题，动的是场景里的东西；想换一种画法，打开代码。哪怕 AI 一个对象都没登记，片段和代码这两层也照样能改；登记得越细，能单独拖的就越多。

接口的全部写法在[场景运行时](docs/scene-runtime.md)。

### 你和 AI 改的是同一份东西，走的是同一条路

AI 没有后门。你拖一下片段，AI 调一次工具，最后都是同样的命令，比如 `clip.move`、`property.edit`、`file.write`：

```mermaid
flowchart LR
  you["你：拖、点、打字"] --> command
  chat["浏览器里的 AI 助手"] --> command
  mcp["Claude Code、Codex<br>（经 MCP）"] --> command
  files["在外面改的文件<br>（VS Code、Git）"] -- 三方合并 --> check
  command["命令"] --> check["在草稿上算好<br>查格式、查冲突"]
  check -- 有一处不对 --> no["整批不写<br>说明原因"]
  check -- 都对 --> project["写进项目<br>记下是谁改的"]
  project --> preview["预览当场变"]
  project --> disk["存到本机"]
  project --> undo["改动列表、撤销"]
```

- **一批改动，要么全成，要么全不写。** 先在草稿上算完、查完，才真的写进去，项目不会停在改了一半的样子。
- **每处改动都记着是谁做的。** 所以能只撤 AI 这一轮，或者只撤其中一处，你自己改的留着。
- **改到同一处，听你的。** AI 只能改它看过的东西。它看过以后你又动了，它的写入会被退回，要重新读过再改。你手里正拖着的，它等你松手。
- **可以让它先问。** 打开“AI 改项目前先问我”，它的每批改动先试算给你看。写进去的和你点头的必须一字不差，中间有人动过，就作废重来。

### AI 看得见自己做的东西

只会写代码、看不到结果，做不出好看的画面。所以 AI 手里的工具，一半以上是用来看和检查的：

| 工具 | 做什么 |
| --- | --- |
| `aq_project_status`、`aq_timeline_read`、`aq_object_read` | 读项目、时间轴、一个片段或场景的细节 |
| `aq_selection_read` | 你说的“这个”“这里”，指的是哪个片段、哪一刻 |
| `aq_edit` | 改片段、关键帧、转场、字幕这些，一批算一步 |
| `aq_file_edit`、`aq_file_write` | 改场景和声音的代码 |
| `aq_render_frames` | 把任意几个时刻渲染出来看，和导出是同一套画法；同时报代码的错误、出界和太小的字 |
| `aq_audio_analyze` | 量响度、爆音、空白 |
| `aq_check_run` | 把改过的代码跑一遍，列出还有什么问题 |
| `aq_guide` | 查手册：每个操作怎么写，场景能用什么 |

模型看不了图也能用：它拿到的是文字，画面上有哪些字、各在什么位置、哪里有毛病。

上面是常用的，一共 18 个。浏览器里的 AI 助手和 `npx animaquill mcp` 用的是同一套，所以 Claude Code、Codex 能做的一样多。给 AI 的说明还能按模型调，写成[模型适配包](docs/model-packs.md)分享。

### 网页怎么变成视频

```mermaid
flowchart LR
  plan["渲染计划<br>这一刻有哪些片段<br>每个属性是多少"] --> scene & video & text
  scene["HTML 场景<br>走到这一帧<br>截成画面"] --> comp
  video["视频、图片<br>WebCodecs 解码"] --> comp
  text["标题、字幕<br>排版、绘制"] --> comp
  comp["合成器<br>变换、效果<br>转场、混合"] --> screen["预览"]
  comp --> encode["WebCodecs 编码"] --> mp4["MP4"]
  mix["混音引擎"] --> speaker["播放"]
  mix --> mp4
```

1. **时间归时间轴管。** 场景里的 `requestAnimationFrame`、`setTimeout`、CSS 动画、`Date`，连 `Math.random`，都换成了听时间轴的版本。真实时间过了多久，场景不知道，它只知道现在是第几帧。所以播放头能随便拖，同一帧每次画出来都一样；电脑慢，也只是导得久一点，成片不会丢帧。少数接口管不到，[说明里列着](docs/scene-runtime.md#做不到确定的事)。
2. **浏览器自己把网页画成图。** 靠的是新接口 [HTML-in-Canvas](https://github.com/WICG/html-in-canvas)：排好版的网页直接画进画布，不用截屏，也不用在后台开一个无头浏览器。导出时按成片的像素画，所以 4K 里的字是真的 4K。要 Chrome 或 Edge 157，就是因为它。
3. **预览和导出是同一个合成器。** 你看到的就是导出来的。区别只在画多细、走多快：预览只画屏幕上看得见的像素，跟着声音走，画不过来就跳帧；导出按成片的大小画，每帧画完才走下一帧。声音也一样，播放和导出是同一个混音引擎。
4. **编码也在你的电脑上。** WebCodecs 优先用显卡编码，[Mediabunny](https://github.com/Vanilagy/mediabunny) 封装成 MP4，全程不经过服务器。

### AI 写的代码，关在沙箱里跑

打开别人的项目，等于运行别人的代码。所以编辑器分成三层，各在不同的网站地址上，靠浏览器自己的隔离挡着：

```mermaid
flowchart TB
  subgraph editor["编辑器页（可信）"]
    ui["界面、项目、key<br>AI 助手、混音<br>封装 MP4"]
  end
  subgraph sandbox["合成沙箱：不能联网，没有存储"]
    comp["解码、合成、编码"]
    subgraph scenes["场景沙箱，每个场景单独一页"]
      s1["场景 A"]
      s2["场景 B"]
      s3["代码生成的声音"]
    end
  end
  ui -- "渲染计划、用到的素材" --> comp
  comp -- "编码好的画面" --> ui
  comp -- "时刻、属性的值" --> scenes
  scenes -- "画面、登记的对象" --> comp
```

- 场景拿得到的只有它自己的文件和用到的素材。你的 key、别的项目、电脑上的其他文件，它都碰不到。
- 场景不能联网。Chrome 157 起，浏览器会按 `Connection-Allowlist` 响应头断掉整个页面的网络；更早的浏览器只能尽力挡，所以仍然只打开你信任的项目。
- 场景写出死循环，编辑器会发现它不答话，把它停掉，别的片段和你手里的活不受影响。

## 一个项目就是一个文件夹

```
我的片子/
  animaquill.json                项目信息：画幅、帧率、有哪些时间轴
  assets.json                    用到的素材，记着大小、时长和哈希
  timelines/main/timeline.json   时间轴：轨道、片段、关键帧、转场
  scenes/sunrise/                一个场景：scene.json 加它的 HTML、CSS、JavaScript
  sounds/bgm/                    用代码生成的配乐和音效
  code/                          几个场景共用的代码
  assets/                        视频、图片、声音、字体
  AGENTS.md                      给 AI 的说明：这个项目的风格和约定
  .animaquill/                   只在这台电脑上用的，不进 Git
```

- **能放进 Git，差异看得懂。** 同样的内容总是写成同样的文字，字段顺序固定，所以你改了一个关键帧，差异里就是那几行。
- **时间是精确的。** 写成字符串里的小数或分数，比如 `"12.5"`、`"1001/30000"`，29.97 帧的片子，剪多少刀也不会越差越多。
- **每样东西都有不变的 ID。** 改名、挪位置都不影响谁指着谁，AI 说“改 `clip_sunrise`”，指的永远是那一个。
- **写错了当场知道。** 多一个字段、拼错一个名字、值不可能，都会指出在哪个文件的哪个位置，不会默默忽略。
- **编辑器开着，也能在外面改。** 用 VS Code 改了代码，或者 `git pull` 了一次，编辑器拿上次的内容作底，只把真正变了的部分并进来。同一处两边都改了，先留编辑器里的，另一份也给你看，由你挑。
- **不容易丢。** 每个改动先写进浏览器里的日志，停手一秒再写进文件夹，中途崩溃了，下次打开接着来。要盖掉别处写进文件夹的内容之前，先在 `.animaquill/recovered/` 留一份。

格式是公开的：[说明](docs/project-format.md)、[JSON Schema](packages/schema/json-schema)、[完整的示例](packages/schema/fixtures/v1)。以后格式升级，旧项目照样能打开。

## 代码结构

全部是 TypeScript，pnpm 工作区。产品就在这个仓库里，没有另外的服务端。

```
packages/
  schema/      项目格式：结构、校验、JSON Schema、旧版本的迁移
  core/        项目模型和命令、撤销、三方合并、关键帧求值、渲染计划。不碰网页，Node.js 里也能跑
  host/        编辑器要的存储和文件夹，在浏览器里怎么实现
  media/       读视频和图片，做代理文件
  audio/       混音引擎、效果器、变速不变调
  scene/       场景运行时：虚拟时间、把网页截成画面、沙箱、卡死检测
  scene-kit/   场景自带的库（aq/kit、three.js、D3、KaTeX、anime.js、Lottie）和模板
  render/      合成器：解码、排字、效果、转场、编码
  tools/       给 AI 的工具、手册、提示词和模型适配包
  agent/       浏览器里的 AI 助手：对话、重试、二十多家 AI 服务
  fonts/       自带的字体
  ui/          编辑器界面：时间轴、关键帧、属性、聊天、导出
  web/         组装成静态网站，和示例项目
  local/       npm 包 animaquill：本机服务器、命令行、MCP
docs/          使用说明、项目格式、场景运行时
skills/        Claude Code 插件里的用法说明
```

依赖只往一个方向走：`schema` 在最下面，`core` 在它上面，`render`、`audio`、`tools` 用 `core`，`ui` 把它们拼成编辑器，`web` 和 `local` 把编辑器发出去。

| 用在哪 | 用了什么 |
| --- | --- |
| 界面 | React 19、[dockview](https://github.com/dockview/dockview)（停靠布局）、Monaco（代码编辑器）；时间轴和曲线自己用 Canvas 画，五千个片段、五万个关键帧也滚得动 |
| 项目模型 | [Yjs](https://github.com/yjs/yjs)（几个窗口同时改也能合上）、Zod（一份定义，同时管类型、校验和 AI 工具的参数） |
| 画面和声音 | HTML-in-Canvas、Canvas 2D、WebGL、WebCodecs、AudioWorklet、Mediabunny |
| AI | [pi](https://github.com/earendil-works/pi)（对话循环和各家模型的接口）、官方的 MCP SDK |
| 测试 | Vitest、Playwright；撤销、合并、写文件夹这些会丢东西的地方，另有随机测试反复撞 |

改代码之前，有四条规矩先知道：

1. **改项目只走命令。** 界面、AI、命令行、外面的文件都一样，没有例外。
2. **预览和导出是同一条路。** 每一帧只由时间和输入决定。
3. **项目里的内容都不可信。** 代码只在沙箱里跑，路径不能指到项目外面。
4. **格式要兼容。** 改格式就升版本、写迁移，旧的示例项目永远要能打开。

其余的在 [CLAUDE.md](CLAUDE.md) 和各个包自己的 `CLAUDE.md` 里，写给人，也写给在这个仓库里干活的 AI。

## 文档

- [使用说明](docs/getting-started.md)：从一句话到导出第一个视频
- [本机版、命令行和 MCP](packages/local/README.md)
- [项目格式](docs/project-format.md)、[场景能用的接口](docs/scene-runtime.md)、[模型适配包](docs/model-packs.md)

## 从源码运行，或部署一份自己的

需要 Node.js 26 和 pnpm 12。

```bash
git clone https://github.com/animaquill/animaquill.git
cd animaquill
pnpm install
pnpm dev     # http://localhost:5173
```

编辑器是一组静态文件。[packages/web/Dockerfile](packages/web/Dockerfile) 用你自己的网址构建它，用 Caddy 提供，用法写在文件开头。改过代码再给别人用时，用构建参数 `AQ_SOURCE_URL` 写明你的源码在哪，这是 AGPL 的要求。

更多见[参与贡献](CONTRIBUTING.md)。遇到问题、有想法，开 [Issue](https://github.com/animaquill/animaquill/issues/new/choose)；安全问题请[私下报告](SECURITY.md)。觉得好用，点个 Star，让更多人看到它。

## 许可证

代码按 [AGPL-3.0](LICENSE)。**你做出来的视频和项目归你**，不受它约束。

用到的第三方代码和它们的许可证随每个版本一起发布，在站点的 `/THIRD_PARTY_LICENSES.txt`；部分代码改编自 [pi-web](https://github.com/agegr/pi-web)（MIT），全文见 [LICENSES](LICENSES)。

四部手绘短片里的歌经授权收录，不在 AGPL 之内；用到别的地方，要另外找权利人要授权，见 [example-songs.txt](LICENSES/example-songs.txt)。

“AnimaQuill”这个名称和图标是项目的商标。分发修改过的版本时请换掉，不要让人误以为是官方版本。
