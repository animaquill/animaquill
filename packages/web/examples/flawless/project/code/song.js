// 这首歌的谱子。只写“弹什么、唱什么”，声音怎么合成在 band.js。
// 改一个音、一个和弦，只改这里的一处。没有人声：lines 里的词只用来数音节，一个音节配一个音。
// 字幕是时间轴上单独的片段，这里改了词、挪了时间，字幕要另外改；只想换字幕，这里不用动。

export const SONG = {
  name: "只是我",
  key: "D",
  bpm: 118.12,
  /** 第一拍在第几秒。 */
  first: 0.035,
  /** 反拍往后拖多少，八分音符的比例。 */
  swing: 0.06,

  // 和弦谱：竖线隔开小节，空格隔开平分一小节的两个和弦。"A7/C#" 是 A7，低音弹 C#。
  // 低音线是一级一级走的：主歌从 D 往下走到 F#，桥段后半从 E 往上爬到 G。
  // 桥段的 Gm6 借自小调，心里一酸；最后两小节走回家，结尾停在明亮的 D6/9。
  chords: `
    Dmaj9 | A7/C#
    Bm9 | Dadd9/A | Gmaj9 | F#m7 | Em7 | A9sus A7
    Bm9 | Gmaj9 | Em7 | A9sus A9
    Gmaj9 | A6 | F#m7 | Bm9 A9sus
    Dadd9 | D/F# | Gmaj9 | Gm6
    Dadd9/F# | Bm9 | Em9 | F#m7
    Gmaj9 | A9sus A7
    Dmaj9 | G6 A7
    D6/9
  `,

  // 主旋律。from 是 [小节, 第几个八分音符]，都从 0 数。tune 一格一个八分音符：
  // 音名是唱一个音节，- 是接着唱，. 是不唱。
  // en 里的 · 只管分音节，cn 里的 | 只管分词，显示时都去掉。
  // 动机是 F# E A（退一步，再往上够）：开头、天台、桥段、结尾都是它；G F# E C# D 是它的回答。
  lines: [
    {
      from: [0, 2],
      en: "No more glass, no more me",
      cn: "没有|镜子，|就没有|我",
      tune: "F#5 E5 A5 - F#5 E5 C#5 -",
    },
    {
      from: [1, 2],
      en: "One red stain I nev·er chose",
      cn: "脸上|这一块，|不是|我|选的",
      tune: "E5 D5 G5 F#5 E5 C#5 D5 -",
    },
    {
      from: [2, 2],
      en: "They all laugh, so I laugh too",
      cn: "他们|笑，|我|也跟着|笑",
      tune: "F#5 E5 A5 A5 B5 A5 F#5 -",
    },
    {
      from: [3, 2],
      en: "Then my phone lights up the room",
      cn: "夜里|手机|亮了|一下",
      tune: "E5 D5 F#5 E5 D5 C#5 B4",
    },
    {
      from: [4, 1],
      en: "You're call·ing, you're call·ing",
      cn: "是你|打来的，|是|你",
      tune: "D5 F#5 D5 . E5 A5 F#5",
    },
    {
      from: [5, 0],
      en: "Hang up, hang up, don't look, not now",
      cn: "挂掉，|挂掉，|先别|看我",
      tune: "A5 F#5 A5 E5 F#5 E5 C#5 B4",
    },
    {
      from: [6, 1],
      en: "One swipe and it's gone",
      cn: "手指|一滑，|它就|没了",
      tune: "B4 G5 - E5 D5 B4 -",
    },
    {
      from: [7, 0],
      en: "Ze·ro flaws, a face I've nev·er worn",
      cn: "零|瑕疵，|一张|我|没戴过的|脸",
      tune: "A4 B4 D5 E5 G5 F#5 E5 C#5 D5",
    },
    {
      from: [8, 1],
      en: "You said: the roof, to·mor·row at four",
      cn: "你说，|明天|放学，|天台|见",
      tune: "C#5 D5 E5 F#5 E5 A5 G5 F#5 D5",
    },
    {
      from: [9, 2],
      en: "I count the ceil·ing till it's light",
      cn: "数着|天花板，|数到|天亮",
      tune: "B4 - D5 E5 F#5 E5 E5 F#5 G5",
    },
    {
      from: [10, 3],
      en: "A mask, a cap, a brand-new me",
      cn: "口罩、|帽子，|一个|新的|我",
      tune: "D5 E5 - - E5 G5 - - F#5 G5 A5 B5 -",
    },
    {
      from: [12, 1],
      en: "Is that your lit·tle cat?",
      cn: "那是|你的|白猫|吗",
      tune: "A5 B5 A5 F#5 E5 F#5",
    },
    {
      from: [12, 7],
      en: "It's you, the girl by the win·dow",
      cn: "是你，|坐窗边的|那个|女生",
      tune: "A5 C#6 B5 A5 - F#5 E5 A5 F#5 -",
    },
    {
      from: [14, 1],
      en: "My feet de·cide to run",
      cn: "脚|比我|先跑了",
      tune: "E5 F#5 E5 A5 B5 C#6",
    },
    {
      from: [14, 7],
      en: "And then you call my name out loud",
      cn: "你在|后面|喊|我的|名字",
      tune: "A5 B5 A5 F#5 E5 G5 F#5 E5 -",
    },
    {
      from: [16, 0],
      en: "March, and A·pril, May",
      cn: "三月，|四月，|五月",
      tune: "F#5 E5 A5 G5 F#5 -",
    },
    {
      from: [16, 6],
      en: "Ev·ery page is on·ly me",
      cn: "每一页|画的|都是|我",
      tune: "E5 D5 F#5 E5 F#5 G5 A5 - -",
    },
    {
      from: [18, 0],
      en: "Why'd you take it out?",
      cn: "为什么|要|把它|擦掉",
      tune: "B5 A5 F#5 E5 F#5 -",
    },
    {
      from: [18, 7],
      en: "You drew it like a ma·ple leaf in fall",
      cn: "你|把它|画成|一片|枫叶",
      tune: "D5 E5 D5 E5 F#5 G5 F#5 E5 C#5 D5",
    },
    {
      from: [20, 1],
      en: "So off they come, one by one",
      cn: "那就|一件|一件|摘下来",
      tune: "E5 A5 G5 F#5 - E5 D5 C#5 -",
    },
    {
      from: [21, 2],
      en: "I was al·ways on your phone",
      cn: "原来|我|一直在|你|手机里",
      tune: "B4 C#5 D5 E5 F#5 A5 B5",
    },
    {
      from: [22, 1],
      en: "Now you wear one too, and we're the same",
      cn: "你也|贴上|一片，|我们|一样了",
      tune: "A5 B5 - F#5 A5 B5 - . . A5 - C#6 - C#6 - D6 - - - -",
    },
    {
      from: [25, 1],
      en: "Good morn·ing, mir·ror on the wall",
      cn: "早上好，|墙上的|镜子",
      tune: "A5 B5 A5 G5 F#5 E5 E5 F#5 -",
    },
    {
      from: [26, 2],
      en: "Tear it down, let me see",
      cn: "撕掉吧，|让我|看看",
      tune: "F#5 E5 A5 - F#5 E5 D5 -",
    },
    {
      from: [27, 2],
      en: "Hel·lo, face. It's on·ly me",
      cn: "你好啊，|这是|我的|脸",
      tune: "E5 D5 G5 F#5 E5 C#5 D5 -",
    },
  ],

  // 主旋律歇着时，别的乐器接一句。写法和 tune 一样。
  answers: [
    { from: [17, 5], who: "box", tune: "D6 E6 F#6" },
    { from: [18, 5], who: "box", tune: "B6 A6" },
    { from: [22, 7], who: "box", tune: "E6 F#6 A6" },
    { from: [24, 2], who: "box", tune: "F#6 E6 A6 - F#6 E6 D6 -" },
  ],

  // 段落。from 是从第几小节起，到下一段为止。每样乐器写 [节奏型, 响度]，不写就是不弹；
  // melody 是主旋律的响度，crash 是段落头上那一下镲（底鼓也跟着踩重），
  // ring 是这一段的声音几秒内散掉（不写就各响各的，结尾用它收干净）。hands 是电钢的左手。
  // 节奏型平分一小节：x 是整个和弦，1 到 4 是和弦里从低到高的音，0 是低音，o 是高八度的低音，
  // n 是走向下一个低音的过渡音；- 接着响，. 不响。鼓写的是下面 grooves 里的名字。
  sections: [
    {
      name: "开头",
      from: 0,
      keys: ["x---3-4-", 0.95],
      hands: ["0---0---", 0.7],
    },
    {
      // 最后一拍停住，鼓进来才有分量。
      name: "吸一口气",
      from: 1,
      keys: ["x---3-..", 0.95],
      hands: ["0---0-..", 0.7],
    },
    {
      name: "主歌",
      from: 2,
      melody: 0.95,
      crash: 1,
      drums: ["主歌", 1],
      bass: ["0--0-o-n", 1],
      keys: ["x--x--x-", 0.8],
      pluck: ["1.3.2.4.", 0.6],
      pad: ["x-------", 0.5],
    },
    {
      name: "主歌收句",
      from: 7,
      melody: 0.95,
      drums: ["过门", 1],
      bass: ["0---0-on", 1],
      keys: ["x---x---", 0.8],
      pluck: ["1.3.2.4.", 0.6],
      pad: ["x---x---", 0.5],
    },
    {
      name: "夜里",
      from: 8,
      melody: 0.85,
      drums: ["轻", 0.75],
      bass: ["0-----0-", 0.85],
      keys: ["x-------", 0.7],
      pluck: ["..3...2.", 0.45],
      pad: ["x-------", 0.75],
    },
    {
      name: "口罩和帽子",
      from: 11,
      melody: 0.9,
      drums: ["轻", 0.85],
      bass: ["0---0-on", 0.9],
      keys: ["x---x---", 0.8],
      pluck: ["1.2.3.4.", 0.55],
      pad: ["x---x---", 0.8],
    },
    {
      name: "天台",
      from: 12,
      melody: 1,
      crash: 0.8,
      drums: ["天台", 1],
      bass: ["0-00-o-n", 1],
      keys: ["x-.x-.x-", 0.9],
      pluck: ["13243234", 0.7],
      pad: ["x-------", 0.75],
    },
    {
      name: "喊名字",
      from: 15,
      melody: 1,
      drums: ["停", 1],
      bass: ["0-0-0-..", 1],
      keys: ["x---x-..", 0.9],
      pluck: ["1324324.", 0.7],
      pad: ["x---x-..", 0.7],
    },
    {
      name: "桥段",
      from: 16,
      melody: 0.8,
      box: ["1.3.4.3.", 0.8],
      hands: ["0-------", 0.55],
      pluck: ["0...2...", 0.45],
      pad: ["x-------", 0.6],
    },
    {
      name: "慢慢回来",
      from: 20,
      melody: 0.85,
      drums: ["心跳", 0.7],
      bass: ["0-------", 0.7],
      keys: ["x-------", 0.5],
      box: ["1.3.4.3.", 0.7],
      pad: ["x-------", 0.75],
    },
    {
      name: "往上爬",
      from: 22,
      melody: 0.95,
      drums: ["轻", 0.85],
      bass: ["0---0-0-", 0.9],
      keys: ["x---x---", 0.7],
      pluck: ["1.2.3.4.", 0.55],
      box: ["1.3.4.3.", 0.5],
      pad: ["x-------", 0.9],
    },
    {
      name: "高点",
      from: 24,
      melody: 1.05,
      crash: 1,
      drums: ["天台", 1.05],
      bass: ["0-00-o-n", 1],
      keys: ["x-.x-.x-", 0.95],
      pluck: ["13243234", 0.75],
      pad: ["x-------", 0.95],
    },
    {
      // 还是高点，一小节两个和弦，所以第三拍也弹。
      name: "高点收句",
      from: 25,
      melody: 1.05,
      drums: ["天台", 1.05],
      bass: ["0-000-on", 1],
      keys: ["x-.xx-x-", 0.95],
      pluck: ["13243234", 0.75],
      pad: ["x-------", 0.95],
    },
    {
      name: "回到开头",
      from: 26,
      melody: 1,
      keys: ["x---3-4-", 0.95],
      hands: ["0---0---", 0.7],
      box: ["....3.4.", 0.35],
    },
    {
      name: "收尾",
      from: 28,
      ring: 0.25,
      melody: 1,
      crash: 0.45,
      drums: ["一记", 1.1],
      bass: ["0-------", 0.9],
      keys: ["x-------", 1.1],
      box: ["4-------", 0.5],
      pad: ["x-------", 0.6],
    },
  ],

  // 鼓。一格一个十六分音符：X 重，x 平常，, 很轻，. 不打。
  grooves: {
    主歌: {
      kick: "X.....x.x.......",
      snare: "....x..,....x...",
      hat: "x.,.x.x.x.,.x.x,",
      shaker: "..x...x...x...x.",
    },
    过门: {
      kick: "X.......x.x.....",
      snare: "....x.......x.xX",
      hat: "x.,.x.x.x.x.....",
    },
    轻: { kick: "x.........,.....", rim: "....x.......x...", shaker: "x.,.x.,.x.,.x.,." },
    天台: {
      kick: "X.....x.x..x....",
      snare: "....X..,....X..,",
      hat: "x,x.x,x.x,x.x,x.",
      shaker: "x.x.x.x.x.x.x.x.",
    },
    停: { kick: "X.....x.X.......", snare: "....X.......X...", hat: "x.x.x.x.x.x....." },
    心跳: { kick: "x.......,.......", shaker: "....,.......,..." },
    一记: { kick: "X...............", snare: "x..............." },
  },
};
