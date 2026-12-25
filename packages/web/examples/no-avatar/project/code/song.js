// 这首歌的谱子。只写“弹什么、唱什么”，声音怎么合成在 band.js。
// 改一个音、一个和弦，只改这里的一处。没有人声：lines 里的词只用来数音节，一个音节配一个音。
// 字幕是时间轴上单独的片段，这里改了词、挪了时间，字幕要另外改；只想换字幕，这里不用动。

export const SONG = {
  name: "多穿点",
  /** 前面是 C 小调，后面是同样几个音的降 E 大调。 */
  key: "Eb",
  bpm: 124.59,
  /** 第一拍在第几秒。 */
  first: 0.009,
  /** 不摇摆：前面像机器，后面像一个人慢慢弹。 */
  swing: 0,

  // 和弦谱：竖线或换行隔开小节，空格隔开一小节里的几个和弦，* 后面是弹几个八分音符，不写就平分；^ 是低音高八度，好一级一级走。
  // 前七小节停在 C 小调，G7 一直不回家；第 7 小节低音 A♭ B♭ C D 往上爬，断在降 E 的门口。
  // 岗亭从降 E 往下走：E♭ D C B♭ A♭ G F，一级一级；黑屏里的脸是借来的 A♭ 小六，
  // 点亮屏幕时 C♭ 升成 C，小的变成大的。她认出他以后又是 A♭ G F B♭，回到 E♭ 就到家了。
  chords: `
    Cm | Abmaj7 | Fm7 | G7*4 G7b9*4
    Abmaj7 | G*2 Cm*6 | Cm | Abmaj7*2 Bb*2 Cm*2 Bb/D*2
    Eb6/9^ | Gm7/D*4 Cm9*4 | Eb/Bb*3 Abmaj7*5 | Eb/G
    Fm7*6 Abm6*2 | Abm6*3 Abmaj9*5 | Eb/G*4 Cm7*4 | Fm7*4 Bb9sus*4
    Abmaj7*4 Fm7*4 | Bb7/D*2 Eb^*6 | Ab6*4 Bb7*4 | Eb^*2 Cm7*4 Abmaj7*2
    Eb/G*6 Abmaj7*2 | Eb/G*2 Fm7*2 Bb9sus*3 Ebadd9*1 | Ebadd9*2 Cm7*2 Abmaj9*4 | Bb9sus*4 Eb6/9*4
    Eb6/9
  `,

  // 主旋律。from 是 [小节, 第几个八分音符]，都从 0 数。tune 一格一个八分音符：
  // 音名是唱一个音节，- 是接着唱，. 是不唱。
  // en 里的 · 只管分音节，cn 里的 | 只管分词，显示时都去掉。
  // 主题是 G | C D E♭ D | G F E♭ C：第一句冷冷地唱，“还是那个我”再来一遍，
  // 到了岗亭换成口琴，还是这几个音，分在两句里唱完；“在我大衣里睡着”是它在大调里唱全的样子。
  // 第二个主题 C E♭ F 往上走，是“多穿点”，最后一句也是它。
  lines: [
    {
      from: [0, 3],
      en: "I know what time you turn the light out",
      cn: "我|知道，|你|几点|关灯",
      tune: "G4 C5 D5 Eb5 D5 G5 F5 Eb5 C5 -",
    },
    {
      from: [1, 7],
      en: "I've read your ev·ery word for three whole years",
      cn: "三年了，|你写的|每一句|我|都看",
      tune: "G4 C5 D5 Eb5 F5 Ab5 G5 F5 Eb5 D5 - -",
    },
    {
      from: [3, 7],
      en: "Go on and lock the door, I'll find a win·dow",
      cn: "你|把门|锁上，|我就|绕到|窗边",
      tune: "G4 C5 D5 Eb5 D5 G5 F5 Eb5 C5 D5 B4",
    },
    {
      from: [5, 7],
      en: "A dif·ferent name, but still the same old me",
      cn: "换了个|名字，|还是|那个|我",
      tune: "G4 C5 D5 Eb5 D5 G5 F5 Eb5 D5 C5 -",
    },
    {
      from: [8, 4],
      en: "Look how wide you're smil·ing",
      cn: "你看你，|笑得|多|开心",
      tune: "C5 D5 Eb5 D5 G5 F5",
    },
    {
      from: [9, 3],
      en: "It's on·ly snow out here",
      cn: "我这儿，|只有|雪",
      tune: "Eb5 C5 D5 Eb5 D5 Bb4 - -",
    },
    {
      from: [10, 3],
      en: "There's one thing I can't say",
      cn: "有句话，|我|说不|出口",
      tune: "Bb4 C5 D5 Eb5 F5 G5 -",
    },
    {
      from: [11, 3],
      en: "I miss you",
      cn: "我|想|你了",
      tune: "G5 Bb5 - G5 -",
    },
    {
      from: [12, 1],
      en: "The screen goes black and an old man looks back",
      cn: "屏幕|一黑，|里面|是个|老头",
      tune: "F5 Eb5 D5 C5 D5 Eb5 Eb5 F5 Eb5 B4 -",
    },
    {
      from: [13, 5],
      en: "You used to fall a·sleep in·side my coat",
      cn: "小时候，|你总在|我|大衣里|睡着",
      tune: "G4 C5 D5 Eb5 D5 G5 F5 Eb5 D5 C5 - -",
    },
    {
      from: [15, 2],
      en: "Just a line",
      cn: "只剩|一条|线",
      tune: "Eb5 C5 Bb4 - - -",
    },
    {
      from: [16, 0],
      en: "Wear some·thing warm, it's cold out·side to·night",
      cn: "多|穿|点，|今晚|外面|冷",
      tune: "C5 - Eb5 F5 Ab5 G5 F5 Eb5 D5 D5 Eb5 -",
    },
    {
      from: [17, 7],
      en: "They laughed, and so I shut you out that night",
      cn: "她们|一笑，|我就|把你|关在了|外面",
      tune: "F5 Ab5 - . G5 F5 Eb5 D5 F5 Eb5 D5 C5 -",
    },
    {
      from: [19, 6],
      en: "All this time, it was you",
      cn: "原来|一直|是|你",
      tune: "Eb5 F5 G5 Eb5 G5 Bb5 -",
    },
    {
      from: [20, 5],
      en: "Dad, why are you still up so late?",
      cn: "爸，|这么|晚|还|不睡？",
      tune: "G5 C6 Bb5 G5 F5 Ab5 G5 F5 -",
    },
    {
      from: [21, 6],
      en: "I'm up be·cause you're up, that's all",
      cn: "你|没睡，|我|就|没睡",
      tune: "Bb4 G5 - F5 Eb5 D5 G5 F5 Eb5 -",
    },
    {
      from: [23, 0],
      en: "Good night. Wear some·thing warm",
      cn: "晚安。|多|穿|点",
      tune: "F5 Eb5 - C5 Eb5 F5 G5 - -",
    },
  ],

  // 别的声音自己弹几个音。写法和 tune 一样，from 能写小数，落在画面的那一刻上；level 是响度，1 是平常。
  answers: [
    // 镜头一抖。
    { from: [3, 4], who: "boom", tune: "C2", level: 1.8 },
    // 换了个号，那句话跳出来：不在拍子上，才吓人。
    { from: [6, 4.706], who: "boom", tune: "C2", level: 2 },
    // 黑屏里的脸，就这一个低音。
    { from: [12, 5.9], who: "piano", tune: "Ab1 - - - - -", level: 2.6 },
    { from: [18, 2], who: "box", tune: "C6 D6 Eb6", level: 0.9 },
    { from: [19, 3], who: "box", tune: "G5 - ", level: 0.6 },
    { from: [22, 3], who: "piano", tune: "Bb5 - G5 - C6 Bb5", level: 0.8 },
  ],

  // 全部按住的时刻 [小节, 第几个八分音符]：响着的乐器和房间里的余音一起停，正在唱的那句不停。
  // 镜头一抖、关灯、冲进云层、那条横线、进回忆、点开“不让他看”。黑屏那一下也是。
  stops: [
    [3, 4],
    [5, 2],
    [7, 6.78],
    [12, 5.9],
    [15, 4],
    [17, 3],
    [19, 3.66],
  ],

  // 段落。from 是从第几小节起，能写小数，到下一段为止。每样乐器写 [节奏型, 响度]，不写就是不弹；
  // lead 是谁唱（glass 冷的，reed 口琴），melody 是它的响度，swell 是这一段的响度从头到尾变几倍，
  // wet 是房间的余音（1 平常，0 贴在耳边），through 是隔着东西听（只留 low 到 high 赫兹），
  // ring 是声音几秒内散掉，crash 是段落头上那一下镲。
  // 节奏型平分一小节，| 隔开几小节一轮：x 是整个和弦，1 到 4 是和弦里从低到高的音，0 是低音，
  // _ 是低八度的低音；- 接着响，. 不响。piano 是钢琴的右手，low 是左手。鼓写的是下面 grooves 里的名字。
  sections: [
    {
      name: "手机一震",
      from: 0,
      lead: "glass",
      wet: 0.5,
      pulse: ["00000000", 0.95],
      frost: ["x-------", 0.7],
      drums: ["秒针", 0.8],
    },
    {
      name: "全是他",
      from: 2,
      lead: "glass",
      wet: 0.5,
      pulse: ["00000000", 1.1],
      frost: ["x-------", 0.9],
      drums: ["心跳", 1],
    },
    {
      name: "镜头一抖",
      from: 3.5,
      lead: "glass",
      frost: ["....x-..", 1.7],
    },
    {
      name: "拉黑",
      from: 3.75,
      lead: "glass",
      pulse: ["......0.|0..0..0.|........", 0.7],
      frost: ["......x-|x-------|x-......", 0.7],
      swell: [1, 0.25],
    },
    { name: "关灯", from: 5.25, lead: "glass", wet: 0.3, frost: ["..4--...", 0.12] },
    {
      name: "又亮了",
      from: 5.625,
      lead: "glass",
      wet: 0.15,
      // 第二小节空两格，让跳出来的那句话前面没有别的重音。
      pulse: [".....__0|____..__|__", 1.15],
      frost: [".....x--|x---....|", 0.6],
      drums: ["近", 1],
    },
    {
      name: "往上推",
      from: 7.25,
      lead: "glass",
      pulse: ["0000000000000000", 1],
      frost: ["x-------", 1.1],
      swell: [0.7, 1.7],
    },
    { name: "云层", from: 7.8475, lead: "reed" },
    {
      name: "另一部手机",
      from: 8.25,
      lead: "reed",
      melody: 0.8,
      piano: ["..x...3.|2...3...", 0.75],
      low: ["..0-----|0---0---", 0.7],
    },
    {
      name: "岗亭",
      from: 9.5,
      lead: "reed",
      melody: 0.75,
      piano: ["....x---|x--x----", 0.6],
      low: ["....0---|0--0----", 0.6],
    },
    {
      name: "写下来，没有发",
      from: 11,
      lead: "reed",
      melody: 0.75,
      piano: ["3...4...|3...2...", 0.65],
      low: ["0-------|0-------", 0.5],
    },
    { name: "黑屏", from: 12.7375, lead: "reed", melody: 0.75 },
    {
      name: "锁屏上的照片",
      from: 13.409,
      lead: "reed",
      melody: 0.9,
      piano: ["...x.3..|1.3.2.3.|1.3.", 0.7],
      low: ["...0----|0---0---|0---", 0.6],
      bows: ["x-------", 0.8],
      upright: ["...0----|0--00--0|0---", 0.55],
      swell: [0.7, 1.25],
    },
    { name: "一条横线", from: 15.5, lead: "reed", melody: 0.8 },
    {
      name: "多穿点",
      from: 16,
      lead: "reed",
      melody: 0.9,
      piano: ["1.3.2.4.", 0.7],
      low: ["0---0---|0-0-----", 0.6],
      bows: ["x-------", 0.55],
    },
    {
      name: "三年前",
      from: 17.375,
      lead: "reed",
      melody: 0.85,
      wet: 0.2,
      through: { low: 420, high: 2600, gain: 1.7, mono: true },
      piano: ["...x.x.x|.x.x.x.x", 0.75],
      low: ["....0...|0...0...", 0.8],
      box: ["....3.4.|1.2.3.4.", 0.7],
      upright: ["....0...|0.0.0.0.", 0.7],
      drums: ["收音机", 1],
      dust: ["x-------", 1],
    },
    {
      name: "不让他看",
      from: 19.4575,
      lead: "glass",
      wet: 0,
      pulse: ["00000000", 1.1],
      frost: ["x-------", 0.9],
      drums: ["秒针", 1],
    },
    {
      name: "是爸爸",
      from: 19.75,
      lead: "reed",
      melody: 1,
      piano: ["......x.|1.3.2.4.", 0.8],
      low: ["......0-|0---0---", 0.75],
      bows: ["x-------", 1],
      swell: [0.85, 1.15],
    },
    {
      name: "让他看",
      from: 20.75,
      lead: "reed",
      melody: 0.96,
      piano: ["......x-|x-x-x---", 0.6],
      low: ["......0-|0-0-0---", 0.55],
      bows: ["x-------", 1],
      upright: ["......0-|0-0-0---", 0.7],
      drums: ["轻", 0.7],
    },
    {
      // 抢半拍，跟着他抬起来的脸。
      name: "他的脸",
      from: 21.875,
      lead: "reed",
      melody: 1.08,
      crash: 0.35,
      piano: [".......x|3.x.3.x.", 0.78],
      low: [".......0|0-0-0---", 0.68],
      bows: ["x-------", 1.45],
      upright: [".......0|0-0-0--0", 0.92],
      box: [".......4|3.4.3.4.", 0.5],
      drums: ["一个人的慢拍", 1.1],
    },
    {
      name: "雪夜",
      from: 23,
      lead: "reed",
      melody: 0.9,
      piano: ["x-..", 0.7],
      low: ["0---", 0.6],
      bows: ["x---", 0.9],
    },
    {
      name: "最后一记",
      from: 23.5,
      lead: "reed",
      melody: 0.8,
      ring: 0.36,
      piano: ["....x---", 0.9],
      low: ["....0---", 0.9],
      bows: ["....x---", 0.7],
      upright: ["....0---", 0.8],
      box: ["....4---", 0.4],
    },
    { name: "余音", from: 24, ring: 0.35 },
  ],

  // 鼓。一小节平分成几格，| 隔开几小节一轮：X 重，x 平常，, 很轻，. 不打。
  grooves: {
    秒针: { tick: "x.,.x.,." },
    心跳: { heart: "xx..xx..", tick: "x.,.x.,." },
    近: { heart: "......X.|X.......|X." },
    收音机: { block: "x.xx.xx.", brush: "..x...x.", heart: "x...x..." },
    轻: { heart: "x.......", brush: "....,...", shaker: "x.,.x.,." },
    一个人的慢拍: {
      heart: ".......X|X.....x.|x..x....",
      brush: "........|....X...|....X..,",
      shaker: "........|x.,.x.,.|x.,.x.,.",
    },
  },
};
