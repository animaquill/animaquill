# Instructions for AI

This folder is an AnimaQuill project: a video made of timelines, clips, HTML scenes and code. The project format and the scene runtime are described in the AnimaQuill manual, which the aq_guide tool reads (topics "format/..." and "scene-runtime/...").

- Timelines, clips, keyframes, transitions and effects are changed with the aq_edit tool, not by writing their JSON files: aq_edit checks every change against the format and what others changed, and the user can undo it as one step.
- Code of scenes and sounds (files under scenes/, sounds/ and code/) and this file are text: aq_file_edit changes them, and so do your own file tools where you have them.
- After a change, aq_check_run lists what is wrong with the project.

## This project

《0 条新消息》，竖屏 56.6 秒的手绘动画短片，没有对白，靠画面、手机上的字和音乐讲。十七岁生日，手机上一条消息也没有，他以为没有人记得。许完愿去拿手机照亮，才看见飞行模式开了一整天；关掉它，消息一下子涌进来，同学们捧着蛋糕，在楼下等了两个小时。

### 怎么拼起来的

- “画面”轨上，一个片段是一个镜头，一个镜头是一个场景（`scenes/`）。镜头里的人和要紧的东西都能选中，在预览里拖开、缩放、转；看得见脸的人还能换表情。
- 关掉飞行模式以前，眼前的画面是灰的，只有烛光和红色、橙色还有颜色，灰的程度是 `code/look.js` 的 `GREY`；走廊、教室是回忆，一直是彩色的。
- 走廊和教室各演两遍：第一遍是他记得的样子，同学的脸上打着叉；真相大白以后同一段再放一遍，叉揭开，看见他们在笑什么。两遍是同一份代码（`corridorScene`、`classLaughs`），改一处，两遍一起变。
- 33.5 到 51 秒有四句词不在字幕轨上，在“红笔改的英文”“红笔改的中文”两条轨：先像字幕那样一个词一个词亮过去，红笔再把错的字划掉，在中文下面写上真相；英文那句的红笔字空着，填了就写在上面。
- 标题、小字、中英文字幕、片尾的爱心和提问都是单独的片段，盖在画面上面，各改各的。胶片质感盖满画面，锁着，点到的是它下面的。
- 歌是 s0rrow 的《i have no friends》，素材 `assets/audio/i-have-no-friends.ogg`，文件里只有用到的几段，前后各多半秒。“音乐”轨上有两个片段，在 21.1 秒剪开，跳过歌的 21.1 到 54.5 秒。吹灭蜡烛以后发闷，是片段上“均衡”效果的关键帧；“音效”“音效 2”“音效 3”三条轨响的地方歌轻一点，是音量的关键帧，挪了音效要一起挪；另外两条音效轨响，歌不变。歌经授权收录，不在开源许可之内，用到别的片子里要另找权利人要授权。
- 音效是代码写的一个声音（`sounds/sfx`）：每个音效片段在“声音”那一栏里选是哪一种；叠在一起响的分在几条轨上，“回忆里的音效”整条发闷，“音效（轻）”整条轻，挪了轨声音就变。

### 要改什么，去哪里

| 要改的 | 在哪 |
| --- | --- |
| 开头的标题、一直挂着的标题 | 那个片段的参数，最后一个数字自己换颜色、写大一号 |
| 小字、片尾那句“点赞的人……” | 时间轴“小字”“标题”两条轨上的文字片段；小字里的时刻和手机上的时间（镜头的参数）要对得上 |
| 片尾的提问 | 「结尾的提问」片段的参数，箭头自己跟在字后面 |
| 字幕 | 时间轴“中文”“英文”两条字幕轨，一句一个片段，两种语言都要改。正在唱的词变色、弹一下，唱完变白色，颜色和弹多大在“说到的词”里。每个词几秒唱到写在片段的 `words`，没有字的一项是唱到这里停下 |
| 红笔改的那四句 | “红笔改的英文”“红笔改的中文”两条轨，一句一个片段：写什么、划掉哪几个字、红笔写什么、几秒开始划、正在唱的词什么颜色，都是它的参数，两种语言一起改；每个词什么时候变亮，在 `scenes/red-pen/word-times.js` |
| 班级和同学的名字，横幅、蛋糕、黑板、阿杰的群里写的字 | `code/story.js`，手机上、教室里、标牌上一起变 |
| 他几岁 | `code/story.js` 的 `AGE`：气球、蜡烛、地上的粉笔字一起变；标题里的另外改 |
| 关掉飞行模式以后涌进来的消息 | `code/messages.js` 的 `NOTES`，一条一行，加几条都行 |
| 别的手机上的字、画里写的字 | 时间轴上那个镜头的参数 |
| 画里他的颜色、描边、字体 | `code/look.js`，改一处，每个镜头一起变；标题和字幕的字体在时间轴上 |
| 某件事什么时候发生 | `code/timing.js` 的 `EV`，单位是全片的秒 |
| 某个镜头里人在哪、摆什么姿势、镜头怎么推 | 那个镜头的 `scenes/<场景>/scene.js`；`code/` 里的是几个镜头共用的 |
| 手机的界面 | `code/phone.js` |
| 他的房间和书桌 | `code/bedroom.js`、`code/desk.js`、`code/desk-phone.js` |
| 走廊和教室 | `code/school.js` 是布景，`code/corridor.js`、`code/laugh.js` 是那里发生的事 |
| 蛋糕店外的街、楼门口的派对 | `code/street.js`、`code/entrance.js`；蛋糕、横幅、彩纸在 `code/birthday-things.js` |
| 他的样子、同学的样子 | `code/kid.js`，能用的姿势和表情列在 `drawKid` 上面；`code/people.js` |
| 歌 | “音乐”轨上的片段；换一首，中英文字幕和红笔那四句（连同 `word-times.js`）按新歌重写，拍子改 `code/timing.js` 的 `BPM` 和 `BEAT0`，切镜头的地方跟着挪 |

### 约定

- 每个镜头用 `code/stage.js` 的 `stage(从第几秒开始, 画)`：画的时候拿到的时间是全片的秒，和 `EV` 对得上。改了 `EV`，时间轴上的片段、字幕和音效要一起挪。爱心、标题、红笔这样的小东西用 `piece`，片段只有它那么大，不挡着别的。
- 画人用 `person`，画同学用 `code/classmate.js` 的 `classmate`，画能拖的东西用 `actor`；它的影子、光、手里拿的东西也用它的那个函数来画（一帧可以调几次），才会一起动。
- 在预览里点到谁，看画的先后：后画的在前面。`person` 的框是圆的，四个角让给后面的东西，大小照 `wears`（`"plain"`、`"hood"`、`"hat"`）的样子；手伸出去、举起来的镜头，`box` 写四边 `[左, 上, 右, 下]`，把手也框住，不然点手点到的是别的。别的圆东西写 `actor(id, 名字, {}, { round: true })`。先单独画的影子和光放进 `aside`，不算画过它；从窗口、屏幕里露出来的放进 `through`，框只到露出来的地方。
- 画面按 1080 × 1920 画。线条是粗黑描边，每秒抖 8 次，抖多少由每条线自己的种子决定，同一帧每次都一样；不要用 `Math.random()`。
- 切镜头和重的动作多半落在拍子上（每分钟 115 拍，`beatAt(第几拍)`）。
- 界面上的图标用 `code/symbols.js` 画，不要拿表情和图形字符代替：自带的字体里没有的，每台电脑上不一样。
- 画上的字用 `code/draw.js` 的 `fit` 缩到一行放得下；`fitLines` 缩不下就折行。红笔写的字用 `penFont` 挑字体：龙藏体只带了现在用到的字，换成别的字，整句会改用马善政毛笔。

### 加一个镜头

在 `scenes/` 里建一个文件夹：`scene.json` 和 `index.html` 照抄别的场景，换掉名字和参数，`entry`、`runtime` 留着；`scene.js` 画画面；再在“画面”轨上加一个用它的片段。最小的样子：

```js
import { drawKid } from "../../code/kid.js";
import { person, stage } from "../../code/stage.js";

const he = person("he", "他");

// 自己数秒：abs 从 0 往后走。要和 EV 里的时刻对上，0 就换成它在全片的哪一秒
stage(0, (ctx, abs) => {
  ctx.fillStyle = "#24304a";
  ctx.fillRect(0, 0, 1080, 1920);
  const pose = he.mood({ eyes: "open", mouth: "smile", tilt: 0.05 * Math.sin(abs * 3) });
  he(ctx, [540, 900], 2.3, (c) => drawKid(c, 540, 900, 2.3, pose));
});
```

### 加长、插进一段、删掉一段

- 腾出时间用 `timeline.openGap`，后面的片段、字幕、标记和分段一起往后挪；删掉一段用 `timeline.removeRange`，`ripple` 写 `true`。从两个镜头交界的那一帧开始就行，长度取整小节（一小节 2.0870 秒），拍子才不断。
- 跨过那一刻的片段会切成两截，中间空着，字幕不切。胶片质感和一直挂着的标题，把前一截拉长盖住；音效把前一截拉回原来的长度，删掉后一截；歌在空出来的地方再放一遍前面那几小节，唱到的字幕也补一遍。
- 镜头挪到哪里，演的都是原来那一段，`EV` 不用动；只是从那里往后，`EV` 的秒数和时间轴上的差出插进去的那一段。
- 镜头拉长了，多半停在最后的样子，线条还在抖；甩镜头、变黑这样的收尾跟着片段的结尾走（`cutAt`）。要人接着动，改那个镜头的 `scene.js`。
