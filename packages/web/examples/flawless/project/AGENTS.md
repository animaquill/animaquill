# Instructions for AI

This folder is an AnimaQuill project: a video made of timelines, clips, HTML scenes and code. The project format and the scene runtime are described in the AnimaQuill manual, which the aq_guide tool reads (topics "format/..." and "scene-runtime/...").

- Timelines, clips, keyframes, transitions and effects are changed with the aq_edit tool, not by writing their JSON files: aq_edit checks every change against the format and what others changed, and the user can undo it as one step.
- Code of scenes and sounds (files under scenes/, sounds/ and code/) and this file are text: aq_file_edit changes them, and so do your own file tools where you have them.
- After a change, aq_check_run lists what is wrong with the project.

## This project

《瑕疵：0》，竖屏 57.5 秒的手绘动画短片，没有对白，靠画面、手机上的字和音乐讲。他脸上有一块胎记，家里的镜子全蒙上了；网友白猫要照片，他把胎记修掉才敢发。见了面才知道，白猫就是坐在后排窗边的女生，她画了他半年，每一页都把那块胎记画成一片红枫叶。

### 怎么拼起来的

- “画面”轨上，一个片段是一个镜头，一个镜头是一个场景（`scenes/`）。镜头里的人和要紧的东西都能选中，在预览里拖开、缩放、转；看得见脸的人还能换表情。
- 标题、小字、中英文字幕、片尾的提问都是单独的片段，盖在画面上面，各改各的。盖满整个画面的胶片质感锁着，在画面上点到的是它下面的。
- 歌是 SWOX 和 s0rrow 的《mirrors demo (happy version)》，素材 `assets/audio/mirrors-happy-version.ogg`，文件里只有用到的那一段，后面多半秒。“音乐”轨上有一个片段，从歌的开头连着放到 57.2 秒，没有剪开。换成别的歌，字幕和切镜头的拍子要一起改。它经授权收录，不在开源许可之内，用到别的片子里要另找权利人要授权。
- 音效是代码写的一个声音（`sounds/sfx`）：每个音效片段在“声音”那一栏里选是哪一种；叠在一起响的分在几条轨上。

### 要改什么，去哪里

| 要改的 | 在哪 |
| --- | --- |
| 标题、小字 | 时间轴“标题”“小字”两条轨上的文字片段；开头的标题和后来一直挂着的是同一句，一起改 |
| 片尾的提问 | 「结尾的提问」片段的参数，箭头自己跟在字后面 |
| 字幕 | 时间轴“中文”“英文”两条字幕轨，一句一个片段，两种语言都要改。正在唱的词变色、弹一下，唱完变白色或浅粉，颜色和弹多大在“说到的词”里：正在唱的词，32 秒前是黄的，53 秒前是粉的，后面是橙黄的；黄的写在整条轨上，另外两种写在那几句自己身上。每个词几秒唱到写在片段的 `words`，没有字的一项是唱到这里停下 |
| 画里写的字、他手机上的字 | 时间轴上那个镜头的参数；“瑕疵”在「那块胎记」和「他的手机」里都有 |
| 画里人物和发夹的颜色、描边、字体 | `code/look.js`，改一处，每个镜头一起变；标题和字幕的字体在时间轴上 |
| 某件事什么时候发生 | `code/timing.js` 的 `EV`，单位是全片的秒；只有一个镜头用到的几个时刻写在那个镜头里 |
| 某个镜头里人在哪、摆什么姿势、镜头怎么推 | 那个镜头的 `scenes/<场景>/scene.js`；`code/` 里的是几个镜头共用的 |
| 他脸上的胎记，和画成的枫叶 | `code/story.js` 的 `birthmark`、`mapleLeaf`、`MARK_AT` |
| 她速写本里的画、月份和那些“哈” | `code/pages.js` 的 `PAGES`，一个月一页，带着月份和翻到它的时刻；加一页或者换了时刻，“翻页”的音效另外挪 |
| 两个主角的样子 | `code/kid.js`，能用的姿势和表情列在 `drawKid` 上面 |
| 教室里的同学 | 每个人的发型、颜色、位置在 `scenes/classroom/scene.js`，怎么画在 `code/people.js` |
| 布景 | 卫生间、走廊、教室在 `code/sets.js`，客厅在 `code/living.js`，天台在 `code/roof.js` |
| 手机的界面 | `code/phoneui.js` |
| 歌 | “音乐”轨上的片段；换一首，中英文字幕按新歌重写，拍子改 `code/timing.js` 的 `BPM` 和 `BEAT0`，切镜头的地方跟着挪 |

### 约定

- 每个镜头用 `code/stage.js` 的 `stage(从第几秒开始, 画)`：画的时候拿到的时间是全片的秒，和 `EV` 对得上。改了 `EV`，时间轴上的片段、字幕和音效要一起挪。片尾提问这样的小东西用 `piece`，片段只有它那么大，不挡着别的。
- 画人用 `person`，画能拖的东西用 `actor`；它的影子、光、手里拿的东西也用它的那个函数来画（一帧可以调几次），才会一起动。
- 在预览里点到谁，看画的先后：后画的在前面。`person` 的框是圆的，四个角让给后面的东西，大小照 `who`（`"boy"`、`"girl"`）的身形；手伸出去、举起来的镜头，`box` 写四边 `[左, 上, 右, 下]`，把手也框住，不然点手点到的是别的。别的圆东西写 `actor(id, 名字, {}, { round: true })`。先单独画的影子和光放进 `aside`，不算画过它；从窗口、屏幕里露出来的放进 `through`，框只到露出来的地方。
- 画面按 1080 × 1920 画。线条是粗黑描边，每秒抖 8 次，抖多少由每条线自己的种子决定，同一帧每次都一样；不要用 `Math.random()`。
- 切镜头和重的动作多半落在拍子上（每分钟 118.12 拍，`beatAt(第几拍)`）。
- 画上的字用 `code/draw.js` 的 `fit` 缩到一行放得下；`fitLines` 缩不下就折行。红笔写的字用 `penFont` 挑字体：龙藏体只带了现在用到的字，换成别的字，整句会改用马善政毛笔。

### 加一个镜头

在 `scenes/` 里建一个文件夹：`scene.json` 和 `index.html` 照抄别的场景，换掉名字和参数，`entry`、`runtime` 留着；`scene.js` 画画面；再在“画面”轨上加一个用它的片段。最小的样子：

```js
import { drawKid } from "../../code/kid.js";
import { person, stage } from "../../code/stage.js";
import { birthmark } from "../../code/story.js";

const he = person("he", "他");

// 自己数秒：abs 从 0 往后走。要和 EV 里的时刻对上，0 就换成它在全片的哪一秒
stage(0, (ctx, abs) => {
  ctx.fillStyle = "#24304a";
  ctx.fillRect(0, 0, 1080, 1920);
  const pose = he.mood({ eyes: "open", mouth: "smile", tilt: 0.05 * Math.sin(abs * 3) });
  he(ctx, [540, 900], 2.3, (c) => {
    drawKid(c, 540, 900, 2.3, pose);
    birthmark(c, 540, 900, 2.3, pose); // 他脸上的胎记
  });
});
```

### 加长、插进一段、删掉一段

- 腾出时间用 `timeline.openGap`，后面的片段、字幕、标记和分段一起往后挪；删掉一段用 `timeline.removeRange`，`ripple` 写 `true`。从两个镜头交界的那一帧开始就行，长度取整小节（一小节 2.0318 秒），拍子才不断。
- 跨过那一刻的片段会切成两截，中间空着，字幕不切。胶片质感和一直挂着的标题，把前一截拉长盖住；音效把前一截拉回原来的长度，删掉后一截；歌在空出来的地方再放一遍前面那几小节，唱到的字幕也补一遍。
- 镜头挪到哪里，演的都是原来那一段，`EV` 不用动；只是从那里往后，`EV` 的秒数和时间轴上的差出插进去的那一段。
- 镜头拉长了，多半停在最后的样子，线条还在抖；甩镜头、变黑这样的收尾跟着片段的结尾走（`cutAt`）。要人接着动，改那个镜头的 `scene.js`。
