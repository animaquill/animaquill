// 岗亭的一个角度：从他背后看。这里画屋里的墙和地、窗、窗外的月夜厂门、桌上的东西和冷色的光。
// 要改这个角度里的摆设和光线时来这里。坐标是整幅画面 1080 × 1920 的。
import {
  blob,
  fillBg,
  glow,
  H,
  hash,
  inkLine,
  oval,
  paint,
  poly,
  rbox,
  text,
  vgrad,
  W,
} from "./draw.js";
import { snow } from "./her-bedroom.js";
import { FONT, INK } from "./look.js";
import { SIGNS } from "./signs.js";

/** 画屋子本身：墙、日光灯、地面、柜子和椅子。lonely 用更暗更冷的颜色。 */
export function roomShell(c, lonely = false) {
  fillBg(
    c,
    vgrad(
      c,
      0,
      H,
      lonely
        ? [
            [0, "#232a37"],
            [0.57, "#1c2330"],
            [1, "#121a1e"],
          ]
        : [
            [0, "#303644"],
            [0.57, "#262e38"],
            [1, "#172525"],
          ],
    ),
  );
  c.fillStyle = vgrad(
    c,
    1060,
    1590,
    lonely
      ? [
          [0, "#2a3540"],
          [1, "#172126"],
        ]
      : [
          [0, "#34443e"],
          [1, "#1d2c2c"],
        ],
  );
  c.fillRect(-60, 1060, 1200, 560);
  inkLine(
    c,
    [
      [-60, 1102],
      [1140, 1102],
    ],
    87100,
    9,
    "#4e5d50",
    0.3,
  );
  for (let i = 0; i < 64; i++) {
    const x = hash(i * 6.7) * W,
      y = hash(i * 2.9) * 1550;
    inkLine(
      c,
      [
        [x, y],
        [x + 5 + hash(i + 12) * 13, y + 2],
      ],
      87110 + i,
      1.2,
      "rgba(172,173,150,.075)",
      0.2,
    );
  }
  for (let i = 0; i < 16; i++) {
    const y = 630 + i * 45;
    poly(
      c,
      [
        [18, y],
        [38, y - 4],
        [34, y + 6],
        [23, y + 9],
      ],
      87200 + i,
      0.4,
    );
    paint(c, "rgba(98,111,107,.13)", null);
  }
  // 一盏旧日光灯，给一点冷光
  oval(c, 413, 157, 300, 22, 87220, 0.4);
  paint(c, "rgba(4,8,15,.25)", null);
  rbox(c, 144, 128, 550, 33, 5, 87221, 0.4);
  paint(c, "#4c555c", "#141d28", 3);
  rbox(c, 169, 140, 496, 12, 5, 87222, 0.2);
  paint(c, lonely ? "#3b4652" : "#a4b6bd", null);
  for (const x of [156, 680])
    inkLine(
      c,
      [
        [x, 133],
        [x, 151],
      ],
      87223 + x,
      2,
      "#969a99",
      0.2,
    );
  if (!lonely) glow(c, 420, 158, 420, "rgba(149,183,207,.09)");
  // 瓷砖地、桌下的柜子，和厚大衣下面要有的椅子
  poly(
    c,
    [
      [-60, 1565],
      [1140, 1546],
      [1140, 2000],
      [-60, 2000],
    ],
    87230,
    0.6,
  );
  paint(c, "#293236", "#111e25", 4);
  for (let i = -4; i < 8; i++)
    inkLine(
      c,
      [
        [540 + i * 90, 1555],
        [540 + i * 270, 2000],
      ],
      87240 + i,
      2,
      "rgba(9,17,24,.46)",
      0.4,
    );
  for (const y of [1640, 1770, 1945])
    inkLine(
      c,
      [
        [-60, y],
        [1140, y - 15],
      ],
      87250 + y,
      2,
      "rgba(103,116,115,.18)",
      0.3,
    );
  for (let i = 0; i < 4; i++) {
    oval(c, 94 + i * 47, 1763 + i * 42, 16, 32, 87260 + i, 0.4, -0.3);
    paint(c, "rgba(14,23,27,.3)", null);
  }
  poly(
    c,
    [
      [6, 1280],
      [271, 1280],
      [252, 1590],
      [6, 1590],
    ],
    87270,
    0.7,
  );
  paint(c, "#38413b", INK, 4);
  for (let i = 0; i < 2; i++) {
    rbox(c, 28, 1318 + i * 117, 212, 94, 4, 87271 + i, 0.5);
    paint(c, "#444b40", "#222d2b", 3);
    inkLine(
      c,
      [
        [109, 1353 + i * 117],
        [163, 1353 + i * 117],
      ],
      87274 + i,
      5,
      "#9b9178",
      0.4,
    );
  }
  for (const x of [38, 234, 1072])
    inkLine(
      c,
      [
        [x, 1572],
        [x - 5, 1685],
      ],
      87280 + x,
      13,
      "#1a2526",
      0.5,
    );
  oval(c, 511, 1885, 321, 69, 87290, 0.7);
  paint(c, "rgba(2,9,17,.34)", null);
  for (const x of [273, 770]) {
    inkLine(
      c,
      [
        [x, 1590],
        [x, 1850],
        [x + (x < 500 ? -23 : 23), 1990],
      ],
      87291 + x,
      13,
      "#1c242b",
      0.5,
    );
    inkLine(
      c,
      [
        [x + 3, 1590],
        [x + 3, 1850],
      ],
      87292 + x,
      3,
      "#657071",
      0.3,
    );
  }
  rbox(c, 251, 1720, 539, 155, 27, 87295, 0.8);
  paint(c, "#514535", INK, 5);
  inkLine(
    c,
    [
      [267, 1740],
      [775, 1740],
    ],
    87296,
    3,
    "#8e7452",
    0.5,
  );
}

/** 画大窗：窗洞、玻璃、水珠、霜、窗框和窗台。
 * 窗外由 p.gate(c, abs, ox, o) 画，会裁在玻璃里。 */
export function windowFrame(c, abs, o, p) {
  // 窗往墙里凹进去，看得出墙厚，不只是一圈亮边
  rbox(c, 69, 213, 945, 840, 10, 87300, 0.8);
  paint(c, "#171f2c", "#3b4149", 5);
  rbox(c, 86, 237, 911, 786, 6, 87301, 0.4);
  paint(c, "#777d80", "#101823", 5);
  c.save();
  c.beginPath();
  c.rect(100, 250, 880, 760);
  c.clip();
  p.gate(c, abs, -40, { ...o, quiet: o.quiet ?? o.lonely });
  // 玻璃的厚度感和灯管的淡淡倒影
  c.fillStyle = "rgba(115,157,179,.035)";
  c.fillRect(100, 250, 880, 760);
  poly(
    c,
    [
      [210, 250],
      [246, 250],
      [722, 1009],
      [677, 1009],
    ],
    87302,
    0.2,
  );
  paint(c, "rgba(168,202,228,.025)", null);
  inkLine(
    c,
    [
      [168, 322],
      [459, 322],
    ],
    87303,
    5,
    "rgba(185,208,217,.055)",
    0.1,
  );
  for (let k = 0; k < 7; k++) {
    const x = 120 + hash(k * 5.3) * 836,
      y = 754 + hash(k * 4.9) * 142;
    inkLine(
      c,
      [
        [x, y],
        [x - 2, y + 43],
        [x + 1, y + 110],
      ],
      87310 + k,
      1.5,
      "rgba(178,209,225,.19)",
      0.2,
    );
    oval(c, x, y + 110, 2, 4, 87320 + k, 0.1);
    paint(c, "rgba(202,220,225,.26)", null);
  }
  for (const side of [-1, 1]) {
    const fx = side < 0 ? 108 : 974;
    glow(c, fx, 985, 153, "rgba(184,214,231,.15)");
    for (let i = 0; i < 13; i++) {
      const y = 992 - i * 10,
        x = fx - side * hash(i + 8) * 22,
        len = 12 + hash(i * 3.3) * 20;
      inkLine(
        c,
        [
          [x, y],
          [x - side * len, y - 20],
        ],
        87340 + i + side * 20,
        1.4,
        "rgba(189,218,235,.32)",
        0.25,
      );
      inkLine(
        c,
        [
          [x - side * len * 0.4, y - 8],
          [x - side * len * 0.4, y - 18],
        ],
        87370 + i + side * 20,
        1,
        "rgba(189,218,235,.24)",
        0.2,
      );
    }
  }
  c.restore();
  for (const x of [95, 534, 982]) {
    inkLine(
      c,
      [
        [x, 246],
        [x, 1015],
      ],
      87400 + x,
      16,
      "#262f3a",
      0.25,
    );
    inkLine(
      c,
      [
        [x + 3, 248],
        [x + 3, 1012],
      ],
      87401 + x,
      6,
      "#929da5",
      0.2,
    );
    inkLine(
      c,
      [
        [x + 7, 250],
        [x + 7, 1010],
      ],
      87402 + x,
      1.8,
      "#c0c7c7",
      0.15,
    );
  }
  for (const y of [244, 1006]) {
    inkLine(
      c,
      [
        [86, y],
        [993, y],
      ],
      87410 + y,
      15,
      "#242f38",
      0.3,
    );
    inkLine(
      c,
      [
        [91, y + 3],
        [991, y + 3],
      ],
      87411 + y,
      5,
      "#a6aead",
      0.2,
    );
  }
  for (const x of [106, 970])
    for (const y of [258, 994]) {
      oval(c, x, y, 3.5, 3.5, 87420 + x + y, 0.1);
      paint(c, "#555f67", null);
      inkLine(
        c,
        [
          [x - 2, y],
          [x + 2, y],
        ],
        87421 + x + y,
        1.2,
        "#abb6b9",
        0.1,
      );
    }
  rbox(c, 547, 605, 19, 62, 4, 87430, 0.3);
  paint(c, "#6d767c", "#1d2733", 2);
  inkLine(
    c,
    [
      [557, 618],
      [579, 628],
      [579, 653],
    ],
    87431,
    7,
    "#a7b0b0",
    0.25,
  );
  poly(
    c,
    [
      [83, 1008],
      [996, 1008],
      [1030, 1053],
      [48, 1053],
    ],
    87432,
    0.5,
  );
  paint(c, "#6b6d63", "#222b31", 3);
  inkLine(
    c,
    [
      [76, 1038],
      [1008, 1038],
    ],
    87433,
    2,
    "rgba(195,196,166,.3)",
    0.3,
  );
  return;
}

/** 画桌子：木桌面和上面的玻璃板。 */
export function deskBase(c) {
  poly(
    c,
    [
      [-60, 1040],
      [1140, 1040],
      [1140, 1323],
      [-60, 1323],
    ],
    87600,
    0.7,
  );
  paint(c, "#362f2a", INK, 5);
  poly(
    c,
    [
      [-60, 1010],
      [1140, 1010],
      [1140, 1281],
      [-60, 1281],
    ],
    87601,
    0.7,
  );
  paint(
    c,
    vgrad(c, 1010, 1290, [
      [0, "#6e5844"],
      [1, "#514336"],
    ]),
    INK,
    5,
  );
  for (let i = 0; i < 11; i++) {
    const y = 1025 + i * 22;
    inkLine(
      c,
      [
        [-50, y],
        [240, y + 4],
        [562, y - 4],
        [1138, y + 3],
      ],
      87610 + i,
      1.6,
      "rgba(32,24,19,.24)",
      0.6,
    );
  }
  for (let i = 0; i < 4; i++) {
    oval(c, 62 + i * 268, 1094 + (i % 2) * 84, 37, 6, 87630 + i, 0.4);
    paint(c, null, "rgba(34,25,18,.19)", 1.4);
  }
  // 木桌上压一块玻璃：发绿的边、划痕和柔和的反光
  poly(
    c,
    [
      [3, 1023],
      [1071, 1023],
      [1121, 1259],
      [4, 1277],
    ],
    87640,
    0.4,
  );
  paint(c, "rgba(127,172,165,.065)", "rgba(121,163,147,.32)", 2);
  poly(
    c,
    [
      [138, 1024],
      [247, 1024],
      [590, 1270],
      [488, 1272],
    ],
    87641,
    0.3,
  );
  paint(c, "rgba(187,212,204,.045)", null);
  inkLine(
    c,
    [
      [-40, 1281],
      [1130, 1281],
    ],
    87642,
    6,
    "#1d2a29",
    0.3,
  );
  inkLine(
    c,
    [
      [-40, 1284],
      [1130, 1284],
    ],
    87643,
    2,
    "#799082",
    0.3,
  );
  for (let i = 0; i < 13; i++) {
    const x = hash(i + 55) * 1060,
      y = 1090 + hash(i + 22) * 160;
    inkLine(
      c,
      [
        [x, y],
        [x + 9, y - 2],
      ],
      87645 + i,
      1,
      "rgba(193,191,159,.12)",
      0.2,
    );
  }
}

/** 画摊开的值班本和一支笔。 */
export function dutyBook(c) {
  poly(
    c,
    [
      [43, 1100],
      [280, 1081],
      [337, 1197],
      [91, 1225],
    ],
    87665,
    0.4,
  );
  paint(c, "#302e2b", INK, 2.5);
  poly(
    c,
    [
      [46, 1097],
      [159, 1084],
      [206, 1200],
      [91, 1219],
    ],
    87666,
    0.4,
  );
  paint(c, "#c3bda5", "#574d3e", 2);
  poly(
    c,
    [
      [159, 1084],
      [279, 1079],
      [328, 1192],
      [206, 1200],
    ],
    87667,
    0.4,
  );
  paint(c, "#d1c5a9", "#574d3e", 2);
  inkLine(
    c,
    [
      [159, 1084],
      [206, 1200],
    ],
    87668,
    2.5,
    "#8b7d64",
    0.3,
  );
  text(c, SIGNS.log, 127, 1111, {
    size: 20,
    room: 104,
    font: FONT.ui,
    weight: 700,
    fill: "#454e4a",
  });
  for (let i = 0; i < 5; i++) {
    inkLine(
      c,
      [
        [76 + i * 7, 1132 + i * 15],
        [162 + i * 6, 1122 + i * 15],
      ],
      87670 + i,
      1,
      "rgba(78,91,90,.48)",
      0.2,
    );
    inkLine(
      c,
      [
        [182 + i * 6, 1110 + i * 15],
        [277 + i * 6, 1106 + i * 15],
      ],
      87680 + i,
      1,
      "rgba(78,91,90,.48)",
      0.2,
    );
  }
  inkLine(
    c,
    [
      [263, 1122],
      [305, 1216],
    ],
    87690,
    8,
    "#213344",
    0.2,
  );
  inkLine(
    c,
    [
      [303, 1212],
      [308, 1223],
    ],
    87691,
    3,
    "#b8b7a2",
    0.1,
  );
}

/** 画红暖水瓶和它的把手、花纹、影子，影子在 (931, 997)。p.thermos 画瓶身。 */
export function thermosSet(c, p) {
  oval(c, 931, 997, 58, 11, 87700, 0.4);
  paint(c, "rgba(7,14,22,.46)", null);
  poly(
    c,
    [
      [917, 976],
      [953, 984],
      [863, 1087],
      [802, 1075],
    ],
    87701,
    0.4,
  );
  paint(c, "rgba(7,14,22,.13)", null);
  blob(
    c,
    [
      [966, 808],
      [1000, 812],
      [1008, 909],
      [971, 925],
    ],
    87702,
    0.6,
  );
  paint(c, null, "#352e28", 8);
  p.thermos(c, 930, 900, 0.95, 6140);
  inkLine(
    c,
    [
      [910, 771],
      [950, 771],
    ],
    87703,
    2,
    "#c3856a",
    0.2,
  );
  for (let i = 0; i < 3; i++) {
    const x = 920 + (i % 2) * 19,
      y = 843 + i * 47;
    for (let j = 0; j < 5; j++) {
      const a = j * Math.PI * 0.4;
      oval(c, x + Math.cos(a) * 11, y + Math.sin(a) * 11, 7, 4, 87710 + i * 5 + j, 0.2, a);
      paint(c, "#cba16a", null);
    }
    oval(c, x, y, 4, 4, 87730 + i, 0.1);
    paint(c, "#7c553b", null);
    inkLine(
      c,
      [
        [x, y + 13],
        [x + 6, y + 23],
      ],
      87735 + i,
      1.7,
      "#7f8c5e",
      0.2,
    );
  }
  for (const y of [853, 914, 977])
    inkLine(
      c,
      [
        [951, y],
        [955, y + 6],
      ],
      87740 + y,
      1.5,
      "#c58c72",
      0.2,
    );
}

/** 画盛着茶、冒热气的搪瓷缸和影子，缸身中心在 (880, 1105)。p.mug 画缸身。 */
export function mugSet(c, abs, p) {
  oval(c, 879, 1162, 63, 15, 87750, 0.5);
  paint(c, "rgba(6,16,23,.34)", null);
  p.mug(c, 880, 1105, 0.78, abs, 6150);
  oval(c, 880, 1061, 37, 8, 87751, 0.2);
  paint(c, "#593d27", "#a45342", 2.5);
  oval(c, 880, 1062, 29, 5, 87752, 0.15);
  paint(c, "#72603d", null);
  inkLine(
    c,
    [
      [853, 1060],
      [873, 1057],
      [901, 1060],
    ],
    87753,
    1.6,
    "#dad2b3",
    0.1,
  );
  inkLine(
    c,
    [
      [850, 1092],
      [851, 1128],
    ],
    87754,
    2,
    "rgba(243,220,176,.4)",
    0.2,
  );
}

/** 画旧收音机，机身占 x 493 到 650、y 940 到 1017，天线往右上伸。 */
export function radioSet(c) {
  rbox(c, 493, 940, 157, 77, 9, 87760, 0.5);
  paint(c, "#737568", "#252d30", 3.5);
  for (let x = 506; x < 564; x += 7)
    for (let y = 955; y < 1006; y += 7) {
      c.fillStyle = "#384343";
      c.fillRect(x, y, 2, 2);
    }
  rbox(c, 574, 953, 60, 17, 2, 87761, 0.2);
  paint(c, "#39423c", "#adb099", 1.2);
  inkLine(
    c,
    [
      [580, 963],
      [627, 963],
    ],
    87762,
    1,
    "#a4ae90",
    0.15,
  );
  inkLine(
    c,
    [
      [612, 955],
      [612, 968],
    ],
    87763,
    1.5,
    "#ca8a62",
    0.15,
  );
  oval(c, 607, 992, 13, 13, 87764, 0.25);
  paint(c, "#3d4948", "#9d9e88", 2);
  inkLine(
    c,
    [
      [638, 941],
      [681, 860],
    ],
    87765,
    2.3,
    "#b2b5ad",
    0.2,
  );
}

/** 把 f 画的东西整体挪 (dx, dy)。 */
export function at(c, dx, dy, f) {
  c.save();
  c.translate(dx, dy);
  f();
  c.restore();
}

// ---------------------------------------------------------------- 冷清版的摆设和光：四周全是冷色
/** 冷清版里每样东西相对原位置挪多少 [dx, dy]：收音机在左后方，天线抵着窗；
 * 值班本摊在它前面；暖水瓶和搪瓷缸一起放在右边。 */
export const L_RADIO = [-433, 6],
  L_BOOK = [36, 0],
  L_THERMOS = [-50, 80],
  L_MUG = [105, 45];

/** 月亮的位置，在窗的左上方。 */
export const MOON = [300, 400];

/** 画窗外的月夜雪景：星星、月亮、矮厂房、院子、大门、脚印、路灯和飘雪。外面没有一点暖色。 */
export function lonelyGate(c, abs) {
  c.fillStyle = vgrad(c, 250, 880, [
    [0, "#080d20"],
    [0.65, "#16203e"],
    [1, "#26324f"],
  ]);
  c.fillRect(80, 240, 920, 790);
  for (let i = 0; i < 30; i++) {
    const x = 110 + hash(i * 3.7) * 860,
      y = 262 + hash(i * 5.1) * 430,
      r = hash(i * 9.1) > 0.85 ? 3 : 2;
    if (Math.hypot(x - MOON[0], y - MOON[1]) < 90) continue;
    c.fillStyle = `rgba(225,232,255,${(0.2 + 0.5 * hash(i * 2.3)).toFixed(2)})`;
    c.fillRect(x, y, r, r);
  }
  glow(c, MOON[0], MOON[1], 260, "rgba(150,172,230,.2)");
  oval(c, MOON[0], MOON[1], 44, 44, 88001, 0.25);
  paint(c, "#e9ecf4", null);
  for (const [dx, dy, r] of [
    [-12, -9, 10],
    [13, 11, 8],
    [5, -19, 5],
    [-5, 17, 6],
  ]) {
    oval(c, MOON[0] + dx, MOON[1] + dy, r, r, 88010 + r + dx, 0.2);
    paint(c, "rgba(178,184,204,.55)", null);
  }
  // 天边的矮厂房、烟囱和烟，还有一扇窗亮着
  c.fillStyle = "#121931";
  c.beginPath();
  c.moveTo(80, 885);
  c.lineTo(80, 822);
  c.lineTo(232, 822);
  c.lineTo(232, 792);
  c.lineTo(420, 792);
  c.lineTo(420, 836);
  c.lineTo(600, 836);
  c.lineTo(640, 804);
  c.lineTo(760, 804);
  c.lineTo(760, 832);
  c.lineTo(1000, 832);
  c.lineTo(1000, 885);
  c.closePath();
  c.fill();
  for (let k = 0; k < 5; k++) {
    poly(
      c,
      [
        [430 + k * 34, 836],
        [447 + k * 34, 816],
        [464 + k * 34, 836],
      ],
      88015 + k,
      0.2,
    );
    paint(c, "#121931", null);
  }
  poly(
    c,
    [
      [668, 600],
      [692, 600],
      [700, 806],
      [660, 806],
    ],
    88020,
    0.5,
  );
  paint(c, "#111830", "#0a0e1c", 2);
  for (let k = 0; k < 3; k++) {
    const t = (abs * 0.06 + k / 3) % 1;
    oval(c, 680 + t * 90, 592 - t * 120, 22 + t * 40, 14 + t * 24, 88021 + k, 1.5);
    paint(c, `rgba(150,160,190,${(0.14 * (1 - t)).toFixed(3)})`, null);
  }
  c.fillStyle = "rgba(190,208,250,.5)";
  c.fillRect(318, 806, 16, 11);
  // 积雪的院子
  c.fillStyle = vgrad(c, 870, 1012, [
    [0, "#3b4669"],
    [1, "#5a6890"],
  ]);
  c.fillRect(80, 872, 920, 150);
  // 顶着雪的两根门柱、中间的矮移门，和它们被月光拉长的影子
  for (const px of [250, 610]) {
    poly(
      c,
      [
        [px + 40, 890],
        [px + 40, 900],
        [px + 170, 1012],
        [px + 110, 1012],
      ],
      88060 + px,
      0.4,
    );
    paint(c, "rgba(18,24,46,.4)", null);
    rbox(c, px, 800, 40, 92, 4, 88030 + px, 0.5);
    paint(c, "#2b3149", "#0d1222", 3);
    blob(
      c,
      [
        [px - 6, 802],
        [px + 20, 792],
        [px + 46, 802],
        [px + 44, 808],
        [px - 4, 808],
      ],
      88032 + px,
      0.4,
    );
    paint(c, "#dfe5f2", null);
  }
  poly(
    c,
    [
      [290, 880],
      [610, 880],
      [700, 960],
      [380, 960],
    ],
    88045,
    0.3,
  );
  paint(c, "rgba(18,24,46,.22)", null);
  inkLine(
    c,
    [
      [290, 872],
      [610, 872],
    ],
    88040,
    3,
    "#8b93ab",
    0.3,
  );
  for (let k = 0; k < 12; k++) {
    const gx = 292 + k * 26;
    inkLine(
      c,
      [
        [gx, 872],
        [gx + 13, 889],
        [gx + 26, 872],
      ],
      88041 + k,
      2,
      "#6f7894",
      0.2,
    );
  }
  // 穿过院子通向岗亭的一行脚印
  for (let k = 0; k < 7; k++) {
    oval(c, 500 + k * 30 + (k % 2) * 10, 912 + k * 15, 6, 9, 88080 + k, 0.3, 0.3);
    paint(c, "rgba(30,38,64,.42)", null);
  }
  // 右边的路灯，光又小又冷
  inkLine(
    c,
    [
      [820, 1012],
      [820, 562],
    ],
    88070,
    9,
    "#151b33",
    0.3,
  );
  inkLine(
    c,
    [
      [820, 568],
      [786, 556],
    ],
    88071,
    6,
    "#151b33",
    0.2,
  );
  blob(
    c,
    [
      [770, 552],
      [800, 552],
      [802, 563],
      [768, 563],
    ],
    88072,
    0.3,
  );
  paint(c, "#dfe8ff", "#0d1222", 2);
  snow(c, abs, { n: 110, seed: 41, speed: 80, size: 3, alpha: 0.8, drift: 24 });
}

/** 画冷清版的桌子：收音机、值班本、暖水瓶和搪瓷缸，绕着他和手机左右摆开。p 同 detailedBoothBack。 */
export function lonelyDesk(c, abs, p) {
  deskBase(c);
  at(c, L_RADIO[0], L_RADIO[1], () => radioSet(c));
  at(c, L_BOOK[0], L_BOOK[1], () => dutyBook(c));
  at(c, L_THERMOS[0], L_THERMOS[1], () => thermosSet(c, p));
  at(c, L_MUG[0], L_MUG[1], () => mugSet(c, abs, p));
}

/** 给整个画面调成压暗、褪色的蓝，再把月光一样样加回来：月亮、雪光、路灯、
 * 斜铺在桌上的光和窗框的影子、桌上东西朝窗一侧的亮边。要在屋子和桌子都画完后调。 */
export function lonelyLight(c) {
  c.save();
  c.globalCompositeOperation = "multiply";
  c.fillStyle = "rgb(150,166,206)";
  c.fillRect(-60, -60, W + 120, H + 120);
  c.globalCompositeOperation = "color";
  c.globalAlpha = 0.3;
  c.fillStyle = "#32466e";
  c.fillRect(-60, -60, W + 120, H + 120);
  c.restore();
  c.save();
  c.globalCompositeOperation = "screen";
  c.save();
  c.beginPath();
  c.rect(100, 250, 880, 760);
  c.clip();
  glow(c, MOON[0], MOON[1], 330, "rgba(140,165,230,.26)");
  glow(c, MOON[0], MOON[1], 95, "rgba(230,236,255,.5)");
  c.beginPath();
  c.arc(MOON[0], MOON[1], 44, 0, Math.PI * 2);
  c.fillStyle = "rgba(232,237,250,.8)";
  c.fill();
  glow(c, 785, 560, 60, "rgba(220,232,255,.5)");
  glow(c, 790, 1000, 230, "rgba(190,205,250,.09)");
  c.fillStyle = "rgba(120,140,200,.12)";
  c.fillRect(100, 872, 880, 140);
  c.restore();
  const band = c.createLinearGradient(0, 1012, 0, 1281);
  band.addColorStop(0, "rgba(150,176,240,.28)");
  band.addColorStop(1, "rgba(150,176,240,0)");
  c.fillStyle = band;
  c.beginPath();
  c.moveTo(100, 1012);
  c.lineTo(980, 1012);
  c.lineTo(1080, 1281);
  c.lineTo(190, 1281);
  c.closePath();
  c.fill();
  const [rx, ry] = L_RADIO,
    [tx, ty] = L_THERMOS,
    [mx, my] = L_MUG;
  const rims = [
    [
      [496 + rx, 942 + ry],
      [646 + rx, 942 + ry],
    ],
    [
      [640 + rx, 940 + ry],
      [683 + rx, 859 + ry],
    ],
    [
      [893 + tx, 790 + ty],
      [893 + tx, 985 + ty],
    ],
    [
      [906 + tx, 758 + ty],
      [950 + tx, 758 + ty],
    ],
    [
      [842 + mx, 1062 + my],
      [842 + mx, 1148 + my],
    ],
    [
      [846 + mx, 1059 + my],
      [912 + mx, 1059 + my],
    ],
    [
      [82, 1098],
      [194, 1085],
    ],
    [
      [196, 1084],
      [314, 1080],
    ],
  ];
  rims.forEach((pts, i) => inkLine(c, pts, 88100 + i, 3.5, "rgba(200,218,255,.55)", 0.2));
  c.restore();
  // 月光下窗框投在桌上的影子
  for (const x of [95, 534, 982]) {
    c.fillStyle = "rgba(8,12,24,.3)";
    c.beginPath();
    c.moveTo(x - 8, 1012);
    c.lineTo(x + 8, 1012);
    c.lineTo(x + 98, 1281);
    c.lineTo(x + 80, 1281);
    c.closePath();
    c.fill();
  }
  const v = c.createRadialGradient(560, 980, 380, 560, 980, 1250);
  v.addColorStop(0, "rgba(3,8,18,0)");
  v.addColorStop(1, "rgba(3,8,18,.46)");
  c.fillStyle = v;
  c.fillRect(-60, -60, W + 120, H + 120);
}

/** 从他背后看的整幅画面。p 带 gate、thermos、mug 三个画法。 */
export function detailedBoothBack(c, abs, o, p) {
  roomShell(c, true);
  windowFrame(c, abs, o, { ...p, gate: (k, t) => lonelyGate(k, t) });
  lonelyDesk(c, abs, p);
  lonelyLight(c);
  return;
}
