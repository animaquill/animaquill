// 这首歌的谱子。只写“弹什么、唱什么”，声音怎么合成在 band.js。
// 改一个音、一个和弦，只改这里的一处。没有人声：lines 里的词只用来数音节，一个音节配一个音。
// 字幕是时间轴上单独的片段，这里改了词、挪了时间，字幕要另外改；只想换字幕，这里不用动。

export const SONG = {
  name: "正在输入",
  key: "F",
  bpm: 117.39,
  /** 第一拍在第几秒。 */
  first: 0.0737,
  /** 不摇摆：律动靠十六分音符的抢拍。 */
  swing: 0,
  lead: "ocarina",
  /** 每一路比平常响几倍。 */
  mix: { lead: 0.94, chords: 0.95, strings: 1, bass: 1, drums: 1, guitar: 1.3, bow: 1.05 },

  // 和弦谱：竖线隔开小节，空格隔开平分一小节的两个和弦。"Dm7/C" 是 Dm7，低音弹 C。
  // 他那边从 Bb 出发，绕不回 F：副歌低音 Bb B C D 半音往上顶，再 D C Bb A G 一级级落下来。
  // 她那边（第 16 小节起）同一段旋律站在 F 上，和声就亮了；结尾 A F# G C F 走回家。
  chords: `
    Bbmaj9 | Am7 Dm7/F | Gm9 | C9sus C9
    Bbmaj9 | Am7 Dm7/F | Gm9 | Em7b5 A7
    Bb6/9 | Bdim7 | F/C | Dm9 Dm7/C
    Bbmaj9 | Am7 | Dm7/G | C9sus
    F6/9 | Dm9 | Bbmaj9 C9sus | Am7 Dm7
    Gm7 C9sus | Fmaj9
    Bbmaj9 | Dm7/G C9sus
    Bbmaj9 | Am7 D9/F# | Gm7 C9
    F6/9
  `,

  // 主旋律。from 是 [小节, 第几个八分音符]，都从 0 数。tune 一格一个八分音符：
  // 音名是唱一个音节，- 是接着唱，. 是不唱。
  // en 里的 · 只管分音节，cn 里的 | 只管分词，显示时都去掉。
  // 动机是 C C D F：同一个键敲两下，再往上走，像打字；副歌把它抬高四度（F F G Bb）。
  // 第 13、14 句（她那边）照唱第 2、3 句（他等她），落在小节里同样的位置，只换和声：改一边，另一边也要改。
  // 从 C C D F 起的八个音是一样的；词多出来的字，放在这八个音的前面当弱起，或者放在尾巴上。
  // 第 11 句已经先露出这段的头。
  lines: [
    {
      from: [0, 1],
      en: "I sent you all I had to say",
      cn: "想说的话，|我|全|发给你了",
      tune: "C5 C5 D5 F5 - - E5 E5 D5 C5 - -",
    },
    {
      from: [1, 7],
      en: "You sent me back a sin·gle word",
      cn: "你|只|回了我|一个字",
      tune: "C5 D5 F5 A5 - - G5 F5 D5 G5 - - -",
    },
    {
      from: [4, 0],
      en: "I saved this straw·ber·ry milk for you",
      cn: "这瓶|草莓|牛奶，|是|留给你的",
      tune: "D5 C5 C5 D5 F5 G5 A5 F5 A5",
    },
    {
      from: [5, 2],
      en: "You ran be·fore I said a thing",
      cn: "我|还没|开口，|你就|跑了",
      tune: "C5 C5 D5 F5 F5 G5 A5 G5",
    },
    {
      from: [6, 2],
      en: "I type, I take it back",
      cn: "打了|一句，|又|删掉|一句",
      tune: "D5 D5 D5 F5 D5 C5",
    },
    {
      // 发出去之后空一口气，再把剩下半句说完。
      from: [7, 0],
      en: "I won't both·er you a·gain",
      cn: "以后，|我|不打扰|你了",
      tune: "D5 E5 G5 E5 . E5 C#5 D5",
    },
    {
      from: [8, 1],
      en: "In ev·ery pic·ture you smile like the sun",
      cn: "每张|照片里，|你都|笑得|像|太阳",
      tune: "F5 F5 G5 Bb5 A5 F5 A5 Ab5 G5 F5 -",
    },
    {
      from: [9, 4],
      en: "And I'm just here in the dark",
      cn: "我却|只敢|在|黑暗里|看",
      tune: "F5 D5 F5 - A5 G5 F5 C5 -",
    },
    {
      from: [10, 5],
      en: "Three dots light up, three dots go out",
      cn: "「正在|输入」|亮了，|又|灭了",
      tune: "F5 F5 G5 A5 F5 F5 E5 D5 -",
    },
    {
      from: [11, 6],
      en: "So good night",
      cn: "那，|晚安|吧",
      tune: "C5 D5 D5 -",
    },
    {
      from: [12, 2],
      en: "Un·der the blan·ket the mu·sic goes small",
      cn: "蒙进|被子，|连|歌声|都|变小了",
      tune: "D5 D5 C5 F5 D5 C5 E5 D5 C5 C5 -",
    },
    {
      from: [13, 5],
      en: "There's a win·dow still a·light",
      cn: "对面|还有|一扇|窗，|亮着",
      tune: "C5 C5 D5 F5 G5 A5 G5 -",
    },
    {
      from: [14, 5],
      en: "Here's the page of words I nev·er sent to you",
      cn: "这|一整段|话，|我|从来|没敢|发给你",
      tune: "F5 F5 G5 Bb5 A5 G5 Bb5 C6 C6 D6 F6 -",
    },
    {
      from: [16, 1],
      en: "I was so hap·py I could hard·ly type",
      cn: "我|高兴得，|字|都|打不|利索",
      tune: "C5 C5 D5 F5 G5 A5 F5 A5 G5 C6 - - -",
    },
    {
      from: [17, 7],
      en: 'They said play it cool, so I just wrote you "mm"',
      cn: "她们说|要|矜持，|我就|只回了|「嗯」",
      tune: "E5 D5 D5 C5 C5 D5 F5 F5 G5 A5 G5 - - -",
    },
    {
      from: [19, 6],
      en: "To·night I'm send·ing you all of the rest",
      cn: "今晚，|剩下的话|我|全都|发给你",
      tune: "C5 D5 - D5 F5 G5 G5 A5 Bb5 A5 C6 - - - -",
    },
    {
      from: [21, 6],
      en: "The sun comes in, your phone lights up, it's me",
      cn: "天亮了，|你的|手机|亮了，|是我",
      tune: "C5 D5 F5 D5 - C5 D5 F5 A5 G5 A5 - - -",
    },
    {
      from: [24, 1],
      en: "Take your time and read it twice",
      cn: "慢慢看，|看|两遍|也行",
      tune: "F5 F5 G5 - Bb5 A5 - G5 A5 - - -",
    },
    {
      from: [26, 0],
      en: '"Mm" means yes, it al·ways did',
      cn: "「嗯」|就是|好啊，|一直|都是",
      tune: "D6 C6 D6 C6 Bb5 A5 G5 -",
    },
    {
      from: [27, 0],
      en: "See you by the gate",
      cn: "校门口|见",
      tune: "C5 C5 D5 F5 A5 -",
    },
  ],

  // 主旋律歇着时，别的乐器接一句。写法和 tune 一样。
  answers: [
    { from: [1, 4], who: "mute", tune: "F5 D5" },
    { from: [3, 4], who: "mute", tune: "E5 D5" },
    { from: [17, 3], who: "celesta", tune: "C6 D6 F6" },
    { from: [21, 1], who: "celesta", tune: "C6 C6 D6 F6" },
    { from: [23, 3], who: "celesta", tune: "C6 C6 D6 F6 G6" },
    { from: [25, 4], who: "celesta", tune: "D6 E6 F#6" },
  ],

  // 全停的时刻，写法和 from 一样；停多久看段落里节奏型空几格。
  // 他把那句话发出去；她只发了一个「嗯」；她回「嗯！！」之前。
  stops: [
    [7, 4],
    [17, 6],
    [25, 7],
  ],

  // 段落。from 是从第几小节起，到下一段为止。每样乐器写 [节奏型, 响度]，不写就是不弹；
  // 写第三个数是这一段里慢慢变到多响。melody 是主旋律的响度，crash 是段落头上那一下镲（底鼓也跟着踩重），
  // ring 是这一段的声音几秒内散掉，double 是谁跟着主旋律弹 [乐器, 响度, 高几个半音]。hands 是电钢的左手。
  // 节奏型平分一小节：x 是整个和弦，1 到 4 是和弦里从低到高的音，0 是低音，o 是高八度的低音，
  // n 是走向下一个低音的过渡音；- 接着响，. 不响。鼓写的是下面 grooves 里的名字。
  sections: [
    {
      name: "发出去了",
      from: 0,
      melody: 0.9,
      guitar: ["11.3.11.4.2.3.1.", 0.75],
      keys: ["x-------", 0.7],
      hands: ["0-------", 0.45],
    },
    {
      // 后半留空，鼓进来才听得出是进来。
      name: "等回复",
      from: 1,
      melody: 0.9,
      guitar: ["11.3.1..4.2.3...", 0.75],
      keys: ["x---x-..", 0.7],
      hands: ["0---0-..", 0.45],
    },
    {
      name: "往上翻聊天记录",
      from: 2,
      melody: 0.92,
      drums: ["轻", 0.85],
      bass: ["0-----0---o-..n-", 0.9],
      guitar: ["11.3.2.4.1.3.2.3", 0.75],
      keys: ["x--.x---", 0.65],
      strings: ["x-------", 0.25],
    },
    {
      name: "物理课",
      from: 4,
      melody: 0.82,
      drums: ["沙", 0.6],
      celesta: ["1.3.4.2.", 1.25],
      pad: ["x-------", 0.9],
      hands: ["0-------", 0.55],
    },
    {
      name: "打了又删",
      from: 6,
      melody: 0.88,
      drums: ["紧", 0.85],
      bass: ["0..0..0...0.0.n.", 0.9],
      guitar: ["1131.121.3112.1.", 0.95],
      keys: ["x.....x.", 0.55],
    },
    {
      name: "以后不打扰你了",
      from: 7,
      melody: 0.88,
      drums: ["停一拍", 0.85],
      bass: ["0..0..0.....0.n.", 0.9],
      guitar: ["1131.121....1234", 0.9],
      keys: ["x--.....", 0.55],
    },
    {
      name: "副歌：她的照片",
      from: 8,
      melody: 1,
      crash: 0.9,
      drums: ["副歌", 1],
      bass: ["0--0..o-0-0...n-", 1],
      guitar: ["1.32.41.3.24.132", 0.75],
      keys: ["x-----x---x-----", 0.8],
      strings: ["x-------", 0.7],
    },
    {
      name: "副歌：黑屏里的脸",
      from: 10,
      melody: 1,
      drums: ["副歌", 1],
      bass: ["0--0..o-0-0...n-", 1],
      guitar: ["1.32.41.3.24.13.", 0.75],
      keys: ["x-----x---x-----", 0.8],
      strings: ["x-------", 0.75],
    },
    {
      name: "手机按灭",
      from: 12,
      melody: 0.9,
      drums: ["按灭", 0.95],
      bass: ["0-------", 0.75],
      keys: ["x-------", 0.8],
      pad: ["x-------", 0.8],
    },
    {
      name: "穿过街道",
      from: 13,
      melody: 0.85,
      keys: ["x-------", 0.5],
      hands: ["0-------", 0.5],
      strings: ["x-------", 0.35, 0.7],
    },
    {
      name: "这一整段话",
      from: 15,
      melody: 1.08,
      bass: ["0---0---", 0.6],
      keys: ["x---x---", 0.65],
      strings: ["x---x---", 0.7, 1],
      drums: ["滚", 0.1, 0.4],
    },
    {
      name: "她那边",
      from: 16,
      melody: 1,
      double: ["celesta", 0.14, 12],
      crash: 1,
      drums: ["跳", 1.05],
      bass: ["0.0o..0.o.0..0n.", 1],
      guitar: ["x..x..x.13.x.24.", 0.6],
      keys: ["x..x..x-", 0.8],
      celesta: ["1.3.4.3.2.4.3.4.", 0.8],
      strings: ["x-------", 0.45],
    },
    {
      name: "只发了「嗯」",
      from: 17,
      melody: 1,
      double: ["celesta", 0.14, 12],
      drums: ["顿", 1.05],
      bass: ["0.0o..0.o.0...n.", 1],
      guitar: ["x..x..x.13.x..24", 0.6],
      keys: ["x..x....", 0.8],
      celesta: ["1.3.4.3.2.4.....", 0.8],
      strings: ["x-----..", 0.45],
    },
    {
      name: "那节课",
      from: 18,
      melody: 1,
      double: ["celesta", 0.14, 12],
      drums: ["跳", 1.05],
      bass: ["0.0o..0.0.0o..n.", 1],
      guitar: ["x..x..x.x..x..24", 0.6],
      keys: ["x..xx.x-", 0.8],
      celesta: ["1.3.4.3.2.4.3.4.", 0.8],
      strings: ["x-------", 0.45],
    },
    {
      // 最后一拍就开始打字：吉他变密，弦乐和小鼓轻轻垫进来，接着下一段一路往上堆。
      name: "回到现在",
      from: 19,
      melody: 0.88,
      drums: ["沙，起头", 0.6],
      bass: ["0---0-0-", 0.55, 0.75],
      guitar: ["1...3...1.3.1213", 0.35, 0.95],
      strings: ["......x-", 0.5],
      keys: ["x---x-x-", 0.6],
    },
    {
      name: "越打越快",
      from: 20,
      melody: 1,
      drums: ["堆", 0.55, 1],
      bass: ["0-0-0-0-00000000", 0.7, 0.95],
      guitar: ["1213141312341234", 0.8, 1.15],
      keys: ["x---x---", 0.6, 0.8],
      strings: ["x---x---", 0.5, 0.95],
    },
    {
      // 一个大和弦，之后什么都不弹，让它自己散。
      name: "全发出去了",
      from: 21,
      ring: 0.75,
      melody: 1,
      crash: 1,
      drums: ["一记", 1.05],
      bass: ["0-------", 1],
      guitar: ["x...............", 0.7],
      keys: ["x-------", 1.1],
      celesta: ["x-------", 0.4],
      strings: ["x-------", 0.8],
    },
    {
      name: "天亮",
      from: 22,
      melody: 0.72,
      celesta: ["4.....2.", 0.95],
      pad: ["x-------", 0.55],
    },
    {
      name: "三条消息",
      from: 23,
      melody: 0.85,
      drums: ["沙", 0.6],
      guitar: ["11.3.2.4.1.3.234", 0.6, 0.9],
      keys: ["x---x---", 0.55],
      pad: ["x-------", 0.6],
    },
    {
      name: "他看到了",
      from: 24,
      melody: 1.08,
      crash: 1.1,
      drums: ["最满", 1.12],
      bass: ["0-0o..0-0-0..on-", 1.08],
      guitar: ["1x32x41x3x24x13x", 0.58],
      keys: ["x-----x---x---x-", 0.95],
      celesta: ["1.3.4.3.2.4.3.4.", 0.8],
      strings: ["x-------", 0.95],
    },
    {
      // 最后半拍空着，她的「嗯！！」才落得清楚。
      name: "周末一起去图书馆",
      from: 25,
      melody: 1.25,
      drums: ["最满收住", 1.2],
      bass: ["0-0o..0-o-0..o..", 1.15],
      guitar: ["1x32x41x3x24x1..", 0.58],
      keys: ["x-----x-x---x-..", 0.96],
      celesta: ["1.3.4.3.2.4.....", 0.8],
      strings: ["x---x--.", 0.95],
    },
    {
      name: "嗯！！",
      from: 26,
      melody: 1.08,
      crash: 1.1,
      drums: ["最满", 1.1],
      bass: ["0-0o..0-0-0o..n-", 1.05],
      guitar: ["1x32x41x3x24x13x", 0.58],
      keys: ["x-----x-x-----x-", 0.85],
      celesta: ["1.3.4.2.2.4.3.4.", 0.8],
      strings: ["x-------", 0.8],
    },
    {
      name: "校门口见",
      from: 27,
      ring: 0.36,
      melody: 0.95,
      crash: 0.6,
      drums: ["一记", 1.1],
      bass: ["0-------", 0.95],
      guitar: ["x...............", 0.7],
      keys: ["x-------", 1.1],
      celesta: ["x-------", 0.35],
      strings: ["x-------", 0.6],
    },
  ],

  // 鼓。一格一个十六分音符（写 32 格就是三十二分）：X 重，x 平常，, 很轻，. 不打。
  grooves: {
    轻: { kick: "X.........x.....", rim: "....x.......x...", shaker: "x.,.x.,.x.,.x.,." },
    沙: { shaker: "x.,.x.,.x.,.x.,." },
    "沙，起头": { shaker: "x.,.x.,.x.,.x,x,", snare: "............,.,," },
    紧: { kick: "X.....x...x.....", rim: "....x..,....x.,.", hat: "x.,.x.,.x.,.x.,." },
    停一拍: { kick: "X.....x.........", rim: "....x.......,.xx", hat: "x.,.x.,.....x.x." },
    副歌: {
      kick: "X..x....x.x..,..",
      snare: "....X..,....X..,",
      hat: "x,x,x,x,x,x,x,x,",
      shaker: "..x...x...x...x.",
    },
    按灭: { kick: "X...............", rim: "..X............." },
    滚: { snare: "................,.,.,.,.,,,,,,,," },
    跳: {
      kick: "X..x..x.x..x....",
      snare: "....X..,....X.,,",
      hat: "x.x,x.x,x.x,x.x,",
      open: "..x...x...x...x.",
      shaker: "x,x,x,x,x,x,x,x,",
    },
    顿: {
      kick: "X..x..x.x.......",
      snare: "....X..,..X...xx",
      hat: "x.x,x.x,x.x...x.",
      open: "..x...x.........",
    },
    堆: {
      kick: "x...x...x.x.x.x.",
      snare: ",...,...,...,...,.,.,.,.,,,,,,,,",
      shaker: "x,x,x,x,x,x,x,x,",
    },
    最满: {
      kick: "X..x..x.x.xx..x.",
      snare: "....X..,.,..X..,",
      hat: "x,x,x,x,x,x,x,x,",
      open: "..x...x...x...x.",
      shaker: "x,x,x,x,x,x,x,x,",
    },
    最满收住: {
      kick: "X..x..x.x.xx....",
      snare: "....X..,.,..Xx..",
      hat: "x,x,x,x,x,x,xx..",
      open: "..x...x...x.....",
      shaker: "x,x,x,x,x,x,x,..",
    },
    一记: { kick: "X...............", snare: "x..............." },
  },
};
