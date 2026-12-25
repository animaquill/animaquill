// 这首歌的谱子。只写“弹什么、唱什么”，声音怎么合成在 band.js。
// 改一个音、一个和弦，只改这里的一处。没有人声：lines 里的词只用来数音节，一个音节配一个音。
// 字幕是时间轴上单独的片段，这里改了词、挪了时间，字幕要另外改；只想换字幕，这里不用动。
// 前半是一个人的房间，c 小调；后半同样的旋律再来一遍，配上降 E 大调，满屋子都是人。

export const SONG = {
  name: "第十七根蜡烛",
  key: "Eb",
  bpm: 115,
  /** 第一拍在第几秒。 */
  first: 0.265,
  /** 反拍往后拖多少，八分音符的比例。 */
  swing: 0,

  // 和弦谱：竖线隔开小节，空格隔开平分一小节的几个和弦。"Cm7/Bb" 是 Cm7，低音弹 Bb。
  // 走廊那两小节低音一级一级往下：C Bb Ab G；教室里往上拧：F Ab B；窗边那两小节往上：G Ab Bb C。
  // 第 16 小节第四拍的 Dbmaj7 不在调里，像愣住了；下一小节的 Bb7 把门推开，后面全是大调。
  chords: `
    Cm9 | Abmaj7 Fm7
    Cm7 | Fm7 Gm7
    Cm7 Cm7/Bb | Ab6 G7
    Fm7 Dm7b5/Ab | Bdim7
    Abmaj7 Eb/G | Fm9 Dm7b5/Ab
    Cm9 Ab6 | Fm7 G7 | Abmaj7
    Fm7 Bb7 | Eb Gm7 | Abmaj7
    Cm9 Cm9 Ab6/C Dbmaj7 | Bb9sus Bb7
    Eb Eb/G | Abmaj7 Bb
    Cm7 Eb/G | Abadd9 Bb9sus
    Cm7 Eb9sus | Abadd9 Bb7
    Eb Ab6 | Ebadd9/G Bb9sus
    Eb6/9
  `,

  // 主旋律。from 是 [小节, 第几个八分音符]，都从 0 数。tune 一格一个八分音符：
  // 音名是唱一个音节，- 是接着唱，. 是不唱。
  // en 里的 · 只管分音节，cn 里的 | 只管分词，显示时都去掉。
  // 动机是 G Bb Ab G（往上够一下，再一级一级退回来），开头是它，结尾也是它，只是最后不再往下掉。
  // Eb C D 是“一个人”：没发出去的那句、自己戴帽子那句，都停在它上面。
  lines: [
    {
      from: [0, 2],
      en: "One lit·tle cake, one can·dle, one chair",
      cn: "一块|蛋糕，|一根|蜡烛，|一把|椅子",
      tune: "G5 - Bb5 Ab5 G5 F5 Eb5 F5 . D5 C5 -",
    },
    {
      from: [2, 0],
      en: "The num·ber on the screen is still a ze·ro",
      cn: "手机上的|数字，|还是|零",
      tune: "Eb5 - G5 Ab5 Bb5 Ab5 G5 F5 Eb5 D5 C5 - Bb4 -",
    },
    {
      from: [4, 0],
      en: "No one said a word, I pulled my hood up",
      cn: "没有人|叫我，|我|拉起了|帽子",
      tune: "G5 Ab5 G5 F5 Eb5 F5 G5 Bb5 Ab5 - C6 -",
    },
    {
      from: [6, 1],
      en: "I heard them laugh, I did·n't ask them why",
      cn: "全班|都在|笑，|我没敢|问|为什么",
      tune: "G5 Ab5 Bb5 C6 Bb5 Ab5 G5 F5 G5 Ab5 -",
    },
    {
      from: [8, 1],
      en: "The ba·ker·y was warm, I did·n't go in·side",
      cn: "蛋糕店|亮着灯，|我|没有|进去",
      tune: "C5 Eb5 F5 G5 F5 Bb5 Ab5 G5 F5 Eb5 D5 C5 -",
    },
    {
      from: [10, 1],
      en: "I wrote to you, it nev·er left my phone",
      cn: "我|发了|一句话，|它|没能|发出去",
      tune: "F5 G5 Bb5 Ab5 - . G5 F5 G5 Eb5 C5 D5 -",
    },
    {
      from: [12, 1],
      en: "I'll put the par·ty hat on by my·self",
      cn: "生日帽，|我|自己|戴上",
      tune: "C5 Eb5 F5 G5 F5 Eb5 - F5 - Eb5 C5 D5 -",
    },
    {
      // “wish”一下子跳上去，落在第 56 拍；最后一个字唱完，蜡烛才灭。
      from: [13, 7],
      en: "I wish that some·one would re·mem·ber me",
      cn: "希望|有人，|还|记得|我",
      tune: "Bb4 G5 F5 G5 Ab5 Bb5 Ab5 G5 Bb5 C6 -",
    },
    {
      from: [16, 1],
      en: "I wrote to you, it nev·er left my phone",
      cn: "我|发了|一句话，|它|没能|发出去",
      tune: "F5 G5 Bb5 Ab5 - . G5 F5 G5 Eb5 C5 D5 -",
    },
    {
      from: [18, 0],
      en: "The num·ber on the screen is still a ze·ro",
      cn: "手机上的|数字，|还是|零",
      tune: "Eb5 - G5 Ab5 Bb5 Ab5 G5 F5 Eb5 D5 C5 - Bb4 -",
    },
    {
      from: [20, 0],
      en: "No one said a word, I pulled my hood up",
      cn: "没有人|叫我，|我|拉起了|帽子",
      tune: "G5 Ab5 G5 F5 Eb5 F5 G5 Bb5 Ab5 - C6 -",
    },
    {
      from: [22, 5],
      en: "I heard them laugh, I did·n't ask them why",
      cn: "全班|都在|笑，|我没敢|问|为什么",
      tune: "G5 Ab5 Bb5 C6 Bb5 Ab5 G5 F5 G5 Ab5 -",
    },
    {
      from: [24, 2],
      en: "Thank you for the light out·side my door",
      cn: "谢谢|你们，|来找|我",
      tune: "G5 Bb5 Ab5 G5 F5 Eb5 F5 Ab5 G5 - -",
    },
    {
      from: [25, 6],
      en: "Sev·en·teen, and not a·lone",
      cn: "十七岁，|不是|一个人",
      tune: "Bb5 Ab5 G5 Bb5 C6 D6 Eb6 - -",
    },
  ],

  // 主旋律歇着时，别的乐器接一句。写法和 tune 一样。
  answers: [
    { from: [11, 7], who: "box", tune: "G6" },
    { from: [19, 6], who: "bells", tune: "F6 G6" },
    { from: [21, 4], who: "bells", tune: "Bb5 C6 D6 F6" },
    { from: [25, 4], who: "bells", tune: "F6 Bb6" },
    { from: [26, 1], who: "box", tune: "Eb6 F6 G6 Bb6" },
  ],

  // 停顿。only 是只压哪几路，不写就全停，连余音。
  hush: [
    // 手机按灭，屋里的声音一下子抽走，只剩那一句还没唱完。
    {
      from: [3, 1],
      to: [3, 6],
      level: 0.06,
      only: ["chords", "strings", "bass", "drums"],
      fall: 0.12,
    },
    // 关掉飞行模式，等一拍。
    { from: [17, 6], to: [18, 0] },
    // 蛋糕砸在脸上。
    { from: [22, 2], to: [22, 4], fall: 0.03 },
    // 最后一记的余音慢慢收完，不留到片尾被切断。
    { from: [26, 3], to: [28, 0], fall: 1.2 },
  ],

  // 每一路的响度和音色，不写的照 band.js 里的 MIX。钢琴的左手低，少切一点，也不提亮。
  mix: {
    lead: { level: 0.11, send: 0.24, air: 0.8 },
    chords: { level: 0.094, send: 0.2, cut: 95, air: 0.9 },
    strings: { level: 0.112, air: 0.9 },
    bass: { level: 0.126 },
    drums: { level: 0.4, send: 0.07, air: 0.55 },
  },

  // 每个声部用什么乐器；段落里再写就换掉。主旋律可以几样叠在一起：[乐器, 响度, 移几个半音]。
  voices: {
    keys: "felt",
    bass: "upright",
    lead: [
      ["box", 0.8],
      ["felt", 0.3],
    ],
  },

  // 段落。from 是从第几小节起，到下一段为止。每样乐器写 [节奏型, 响度]，不写就是不弹；
  // melody 是主旋律的响度，crash 是段落头上那一下镲，ring 是这一段的声音几秒内散掉，
  // swing 是这一段的摇摆，tone 是只留几到几赫兹、再补多少响度，voices 是这一段换乐器。
  // 节奏型平分一小节：x 是整个和弦，1 到 4 是和弦里从低到高的音，0 是低音，o 是高八度的低音，
  // n 是走向下一个低音的过渡音；- 接着响，. 不响。鼓写的是下面 grooves 里的名字。
  sections: [
    {
      name: "一个人",
      from: 0,
      melody: 0.85,
      hands: ["0-------", 0.65],
      keys: ["....3-2-", 0.45],
    },
    {
      name: "一把椅子",
      from: 1,
      melody: 0.85,
      hands: ["0---0---", 0.6],
      keys: ["..3-..3-", 0.45],
    },
    {
      name: "还是零",
      from: 2,
      melody: 0.8,
      hands: ["0-------", 0.55],
      keys: ["..x-..x-", 0.3],
      drone: ["0-------", 0.55],
      pad: ["x-------", 0.35],
    },
    {
      // 第 12.5 拍手机按灭，最后两格是放映机转起来。
      name: "手机按灭",
      from: 3,
      melody: 0.7,
      hands: ["0-......", 0.55],
      drone: ["0-......", 0.55],
      pad: ["x-......", 0.35],
      drums: ["倒带", 1.7],
    },
    {
      name: "走廊",
      from: 4,
      melody: 1.0,
      swing: 0.18,
      tone: [240, 2600, 1.2],
      drums: ["脚步", 2.2],
      bass: ["0-3-0-n-", 1.6],
      keys: ["..x...x.", 1.0],
    },
    {
      name: "全班在笑",
      from: 6,
      melody: 1.05,
      tone: [160, 3600, 1],
      drums: ["笑", 2.0],
      bass: ["0--0--0-", 1.5],
      keys: ["x--x--x-", 0.85],
      box: ["1.3.4.2.1.3.2.4.", 0.9],
    },
    {
      name: "四周暗下去",
      from: 7,
      melody: 0.9,
      tone: [60, 900, 1.2],
      drone: ["0-------", 0.5],
      hands: ["0-------", 0.5],
      box: ["1.3.4.2.", 0.6],
    },
    {
      name: "橱窗",
      from: 8,
      melody: 0.75,
      bass: ["0---0---", 0.8],
      keys: ["..x-..x-", 0.6],
    },
    {
      name: "一个人走回家",
      from: 9,
      melody: 0.72,
      bass: ["0---0---", 0.75],
      keys: ["..x-....", 0.55],
    },
    {
      name: "打字",
      from: 10,
      melody: 0.68,
      hands: ["0-------", 0.5],
      keys: ["......3-", 0.32],
    },
    {
      // 第一拍发送、第二拍后半失败，那里什么都不弹。
      name: "发送失败",
      from: 11,
      melody: 0.62,
      keys: ["....x---", 0.4],
    },
    {
      name: "删掉",
      from: 12,
      melody: 0.65,
      hands: ["0-------", 0.4],
      keys: ["....3-4-", 0.28],
    },
    {
      name: "火柴",
      from: 13,
      melody: 0.75,
      voices: { lead: [["box", 0.9]] },
      box: ["1...3...", 0.45],
    },
    {
      name: "许愿",
      from: 14,
      melody: 0.85,
      voices: { lead: [["box", 0.9]] },
      box: ["1.3.4.3.", 0.5],
      pad: ["x-------", 0.22],
    },
    {
      // 灭的那一刻正响着的余音，由音乐轨道上的均衡一下子捂住。
      name: "蜡烛灭了",
      from: 15,
      melody: 0.85,
      box: ["1.x.....", 0.6],
      drone: ["0-----..", 0.22],
    },
    {
      name: "黑暗里",
      from: 16,
      melody: 0.6,
      voices: { lead: [["box", 0.9]] },
      drone: ["0-------", 0.42],
      box: ["......x-", 0.5],
      pad: ["......x-", 0.5],
    },
    {
      name: "飞行模式",
      from: 17,
      melody: 0.65,
      voices: { lead: [["box", 0.9]] },
      drone: ["0-----..", 0.36],
      pad: ["x-----..", 0.35],
    },
    {
      name: "全都涌进来",
      from: 18,
      melody: 1.5,
      crash: 1,
      voices: {
        keys: "grand",
        bass: "bass",
        lead: [
          ["crowd", 0.85],
          ["bells", 0.42],
          ["box", 0.4],
          ["grand", 0.35],
        ],
      },
      drums: ["大家", 1],
      bass: ["0-0-0-on", 1.1],
      hands: ["0---0---", 0.7],
      keys: ["..x...x.", 0.9],
      // 第二下等到换和弦才吹，不然长音会压在下一个和弦上。
      brass: ["x--.x---", 0.8],
      bells: ["4.3.2.3.", 0.6],
      pad: ["x-------", 0.6],
    },
    {
      name: "走到窗边",
      from: 20,
      melody: 1.6,
      voices: {
        keys: "grand",
        bass: "bass",
        lead: [
          ["crowd", 0.85],
          ["bells", 0.42],
          ["grand", 0.35],
        ],
      },
      drums: ["楼下", 1],
      bass: ["0-0-0-0-", 1.1],
      hands: ["0---0---", 0.7],
      keys: ["x.x.x.x.", 0.8],
      brass: ["x-------", 0.8],
      pad: ["x-------", 0.7],
    },
    {
      name: "他们都在",
      from: 21,
      melody: 2.0,
      voices: {
        keys: "grand",
        bass: "bass",
        lead: [
          ["crowd", 0.9],
          ["bells", 0.45],
          ["grand", 0.35],
        ],
      },
      drums: ["往上推", 1.35],
      bass: ["00000000", 1.15],
      hands: ["0---0---", 0.7],
      keys: ["x.x.xxxx", 1.0],
      brass: ["x---x---", 1.05],
      bells: ["1.2.3.4.", 0.7],
      pad: ["x---x---", 0.8],
    },
    {
      // 一拍跑出门，停一拍，有人先哼起来，第四拍全部接回来。
      name: "蛋糕",
      from: 22,
      melody: 1.7,
      voices: {
        keys: "grand",
        bass: "bass",
        lead: [
          ["crowd", 1],
          ["bells", 0.45],
          ["grand", 0.35],
        ],
      },
      drums: ["停一拍", 1.05],
      bass: ["0-....0-", 1.2],
      hands: ["0-....0-", 0.8],
      keys: ["x.....x-", 1.0],
      brass: ["x-....x-", 0.95],
      bells: ["......43", 0.5],
      pad: ["......x-", 0.8],
    },
    {
      name: "大合影",
      from: 23,
      melody: 1.9,
      crash: 1.1,
      voices: {
        keys: "grand",
        bass: "bass",
        lead: [
          ["crowd", 1],
          ["bells", 0.5],
          ["box", 0.4],
          ["grand", 0.4],
        ],
      },
      drums: ["合影", 1.15],
      bass: ["0-0-0-on", 1.2],
      hands: ["0---0---", 0.8],
      keys: ["x.x.x.x.", 1.0],
      brass: ["x--xx--x", 0.95],
      bells: ["43214321", 0.75],
      pad: ["x---x---", 0.9],
    },
    {
      name: "谢谢你们",
      from: 24,
      melody: 1.0,
      voices: {
        lead: [
          ["box", 0.85],
          ["felt", 0.35],
          ["crowd", 0.16],
        ],
      },
      bass: ["0---0---", 0.6],
      hands: ["0---0---", 0.4],
      keys: ["..x-..x-", 0.45],
      pad: ["x-------", 0.55],
    },
    {
      name: "最后一记",
      from: 26,
      ring: 0.4,
      melody: 1,
      drums: ["一记", 0.6],
      bass: ["0---....", 0.65],
      hands: ["0---....", 0.6],
      keys: ["x---....", 0.75],
      pad: ["x---....", 0.45],
    },
  ],

  // 鼓。一格一个十六分音符：X 重，x 平常，, 很轻，. 不打。
  grooves: {
    倒带: { swell: "............X...", tick: "............x,x," },
    脚步: {
      step: "x...x...x...x...",
      brush: "x..,x..,x..,x..,",
      slap: "....x.......x...",
    },
    笑: { step: "x.....x.....x...", brush: "x.x.x.x.x.x.x.x.", slap: "..,.x..,..,.x.x," },
    大家: {
      kick: "X...x...X...x...",
      clap: "....X.......X...",
      snare: "....x.......x...",
      tamb: "..x...x...x...x.",
    },
    楼下: {
      kick: "X...x...x...x...",
      clap: "....x.......x...",
      tamb: "x.x.x.x.x.x.x.x.",
    },
    往上推: {
      kick: "X...x...x...x.x.",
      snare: ",.,.,.,.x,x,xxxx",
      clap: "....x...x...x.x.",
      tamb: "x.x.x.x.x.x.x.x.",
    },
    停一拍: {
      kick: "X...........X.x.",
      snare: "X.............xx",
      clap: "............X...",
      crash: "............X...",
      tamb: "............x.x.",
    },
    合影: {
      kick: "X...x...X...x.x.",
      snare: "....X..,....X...",
      clap: "x...X...x...X...",
      tamb: "x,x.x,x.x,x.x,x.",
    },
    一记: { kick: "x...............", tamb: ",..............." },
  },
};
