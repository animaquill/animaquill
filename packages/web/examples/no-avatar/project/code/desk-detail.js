// 岗亭的一个角度：俯拍桌面。这里画木纹、玻璃板、压在下面的照片和便签、值班本、笔、搪瓷缸、钥匙和手机的光影。
// 要改桌上的东西和摆法时来这里。坐标是整幅画面 1080 × 1920 的。
import {
  blob,
  fillBg,
  glow,
  H,
  hash,
  inkLine,
  lightShaft,
  oval,
  paint,
  poly,
  rbox,
  text,
  vgrad,
  W,
} from "./draw.js";
import { drawKid } from "./kid.js";
import { FONT, penFont } from "./look.js";
import { LOG, SIGNS } from "./signs.js";

/** 画铺满画面的木桌面。lonely 时只有左上一点月光，否则是窗外的暖光。 */
export function wood(c, lonely = false) {
  fillBg(
    c,
    vgrad(c, -100, 2000, [
      [0, "#6b523b"],
      [0.32, "#604834"],
      [0.7, "#4b3c31"],
      [1, "#333c37"],
    ]),
  );
  // 宽的木皮纹理加细碎的断纹，看着是桌面，不是一排地板
  for (let i = 0; i < 12; i++) {
    const y = -70 + i * 182;
    blob(
      c,
      [
        [-80, y],
        [280, y + 14],
        [650, y - 22],
        [1160, y + 8],
        [1160, y + 94],
        [690, y + 61],
        [290, y + 116],
        [-80, y + 91],
      ],
      89100 + i,
      0.6,
    );
    paint(c, i % 3 === 0 ? "rgba(193,133,73,.045)" : "rgba(33,23,17,.055)", null);
  }
  for (let i = 0; i < 145; i++) {
    const y = hash(i * 7.37 + 4) * 2070 - 60,
      x = hash(i * 3.19 + 8) * 1260 - 100;
    const len = 48 + hash(i + 22) * 425;
    inkLine(
      c,
      [
        [x, y],
        [x + len * 0.34, y - 4 - hash(i + 3) * 7],
        [x + len * 0.72, y + 3],
        [x + len, y + 2],
      ],
      89200 + i,
      0.7 + hash(i + 7),
      i % 4 === 0 ? "rgba(206,159,108,.085)" : "rgba(29,25,19,.14)",
      0.2,
    );
  }
  for (const [x, y, rx] of [
    [124, 1739, 51],
    [828, 822, 28],
    [330, 112, 36],
  ]) {
    for (let j = 0; j < 5; j++) {
      oval(c, x, y, rx + j * 16, 7 + j * 3, 89400 + x + j, 0.45, -0.018);
      paint(c, null, j < 2 ? "rgba(29,24,18,.16)" : "rgba(169,119,77,.07)", 1.3);
    }
  }
  // 一道拼缝和几处清漆划痕
  inkLine(
    c,
    [
      [-60, 1686],
      [410, 1691],
      [1140, 1685],
    ],
    89460,
    2.3,
    "rgba(18,24,24,.25)",
    0.3,
  );
  inkLine(
    c,
    [
      [-60, 1689],
      [410, 1694],
      [1140, 1688],
    ],
    89461,
    1.3,
    "rgba(213,172,119,.10)",
    0.3,
  );
  for (let i = 0; i < 24; i++) {
    const x = hash(i * 8.3 + 1) * W,
      y = hash(i * 5.8 + 6) * H;
    inkLine(
      c,
      [
        [x, y],
        [x + 9 + hash(i) * 25, y - 2],
      ],
      89470 + i,
      1,
      "rgba(223,190,139,.10)",
      0.1,
    );
  }
  if (lonely) {
    glow(c, 60, 60, 1150, "rgba(140,165,225,.12)");
    return;
  }
  // 右上角窗外钠灯的暖光，左边一点冷光
  glow(c, 1000, 110, 1130, "rgba(250,188,107,.17)");
  glow(c, -100, 520, 790, "rgba(134,177,193,.09)");
  const light = c.createLinearGradient(1050, -200, 100, 1560);
  light.addColorStop(0, "rgba(255,206,136,.16)");
  light.addColorStop(0.38, "rgba(255,195,115,.065)");
  light.addColorStop(0.7, "rgba(247,180,95,0)");
  c.fillStyle = light;
  c.fillRect(-60, -60, 1200, 2040);
}

/** 画一张压在玻璃下的旧照片，(x, y) 是中心，rot 是转角（弧度），s 是缩放。
 * index 选第几张：0 穿睡衣，1 穿开衫，2 穿校服。 */
export function oldPhoto(c, x, y, rot, s, index) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(s, s);
  // 压在玻璃下，只露一圈窄白边，不做成浮起来的相纸
  poly(
    c,
    [
      [-75, -96],
      [74, -94],
      [75, 102],
      [-75, 104],
    ],
    89500 + index,
    0.35,
  );
  paint(c, "rgba(18,25,23,.35)", null);
  poly(
    c,
    [
      [-74, -97],
      [73, -95],
      [73, 100],
      [-74, 102],
    ],
    89504 + index,
    0.4,
  );
  paint(
    c,
    vgrad(c, -96, 103, [
      [0, "#e3d5b7"],
      [1, "#bdb79f"],
    ]),
    "#4b493c",
    1.8,
  );
  c.save();
  c.beginPath();
  c.rect(-62, -84, 124, 155);
  c.clip();
  c.fillStyle = ["#bd938f", "#8fabad", "#a6b098"][index];
  c.fillRect(-62, -84, 124, 155);
  if (index === 0) {
    for (let j = 0; j < 4; j++) {
      oval(c, -53 + j * 39, -63, 24, 38, 89512 + j, 0.4);
      paint(c, "rgba(244,215,165,.18)", null);
    }
    drawKid(c, 0, -9, 0.3, {
      who: "girl",
      outfit: "pajamas",
      body: "bust",
      eyes: "shut",
      mouth: "smile",
      blush: 0.5,
    });
  } else if (index === 1) {
    c.fillStyle = "#738e79";
    c.fillRect(-62, 42, 124, 30);
    drawKid(c, 0, -9, 0.325, {
      who: "girl",
      outfit: "cardigan",
      body: "bust",
      eyes: "happy",
      mouth: "grin",
      blush: 0.4,
    });
  } else {
    inkLine(
      c,
      [
        [-62, -48],
        [62, -48],
      ],
      89518,
      16,
      "rgba(219,220,192,.2)",
      0.2,
    );
    drawKid(c, 0, -7, 0.33, {
      who: "girl",
      outfit: "uniform",
      body: "bust",
      eyes: "open",
      mouth: "smile",
    });
  }
  const wash = c.createLinearGradient(-62, -84, 62, 72);
  wash.addColorStop(0, "rgba(241,222,183,.13)");
  wash.addColorStop(0.6, "rgba(114,100,65,.035)");
  wash.addColorStop(1, "rgba(33,48,46,.14)");
  c.fillStyle = wash;
  c.fillRect(-62, -84, 124, 155);
  for (let j = 0; j < 26; j++) {
    c.fillStyle = j % 3 ? "rgba(32,39,30,.07)" : "rgba(249,226,191,.18)";
    c.fillRect(-62 + hash(j * 4.7 + index) * 124, -84 + hash(j * 6.3 + index) * 155, 0.8, 1.3);
  }
  c.restore();
  inkLine(
    c,
    [
      [-62, -84],
      [62, -84],
      [62, 71],
    ],
    89530 + index,
    1.2,
    "rgba(25,39,35,.5)",
    0.15,
  );
  inkLine(
    c,
    [
      [-69, 87],
      [27, 87],
    ],
    89534 + index,
    0.7,
    "rgba(62,62,49,.18)",
    0.1,
  );
  // 磨损的角；最早那张还留着一条发黄的胶带
  poly(
    c,
    [
      [58, 101],
      [73, 84],
      [73, 100],
    ],
    89538 + index,
    0.15,
  );
  paint(c, "#e7dac1", "#a69e84", 0.6);
  if (index === 0) {
    poly(
      c,
      [
        [-57, -108],
        [-8, -105],
        [-6, -81],
        [-55, -83],
      ],
      89542,
      0.5,
    );
    paint(c, "rgba(210,184,126,.32)", null);
    inkLine(
      c,
      [
        [-51, -106],
        [-50, -84],
      ],
      89543,
      0.6,
      "rgba(255,232,170,.24)",
      0.1,
    );
  }
  c.restore();
}

/** 画女儿的三张旧照片。 */
export function herPhotos(c) {
  oldPhoto(c, 173, 1264, -0.115, 1.18, 0);
  oldPhoto(c, 910, 1324, 0.095, 1.18, 1);
  oldPhoto(c, 866, 226, 0.145, 1.1, 2);
}

/** 画玻璃下的东西：三张照片（o.photos 为 false 时不画）和便签。 */
export function keepsakes(c, o) {
  if (o.photos ?? true) herPhotos(c);
  note(c, o, 263, 1574, -0.05);
}

/** 画生日便签，(x, y) 是中心，rot 是转角（弧度）。字在 signs.js 里。 */
export function note(c, o, x, y, rot) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  const edge = [
    [-165, -66],
    [-96, -68],
    [-37, -65],
    [24, -68],
    [96, -66],
    [165, -67],
    [163, 68],
    [95, 67],
    [22, 70],
    [-40, 67],
    [-104, 69],
    [-166, 67],
  ];
  poly(
    c,
    edge.map(([ex, ey]) => [ex + 1, ey + 3]),
    89560,
    0.3,
  );
  paint(c, "rgba(20,27,25,.36)", null);
  poly(c, edge, 89561, 0.3);
  paint(
    c,
    vgrad(c, -68, 70, [
      [0, "#eadbb3"],
      [1, "#c8c1a4"],
    ]),
    "#7c7a63",
    1.2,
  );
  for (const ruled of [-26, 19, 56])
    inkLine(
      c,
      [
        [-150, ruled],
        [152, ruled],
      ],
      89565 + ruled,
      0.8,
      "rgba(96,132,139,.22)",
      0.1,
    );
  inkLine(
    c,
    [
      [-132, -61],
      [-133, 65],
    ],
    89568,
    1,
    "rgba(175,104,91,.24)",
    0.1,
  );
  text(c, SIGNS.birthday, 0, -16, {
    size: 38,
    room: 284,
    font: penFont(SIGNS.birthday),
    fill: "#283f56",
  });
  text(c, SIGNS.call, 0, 31, { size: 30, room: 264, font: penFont(SIGNS.call), fill: "#3c4d5b" });
  // 折痕和毛边画得很淡，两行字要看得清
  inkLine(
    c,
    [
      [72, -65],
      [69, -21],
      [74, 65],
    ],
    89569,
    0.8,
    "rgba(93,81,53,.12)",
    0.1,
  );
  poly(
    c,
    [
      [143, -66],
      [164, -66],
      [164, -44],
    ],
    89570,
    0.2,
  );
  paint(c, "#b8b396", null);
  inkLine(
    c,
    [
      [143, -66],
      [164, -44],
    ],
    89571,
    1,
    "rgba(244,236,200,.7)",
    0.1,
  );
  c.restore();
}

/** 画玻璃板：淡绿色、反光、划痕、杯印和四边。照片和便签画完再画。 */
export function glass(c) {
  c.save();
  rbox(c, 57, 63, 1057, 1850, 14, 89600, 0.3);
  c.clip();
  c.fillStyle = "rgba(83,118,111,.075)";
  c.fillRect(40, 50, 1090, 1880);
  // 窗的反光扫过木头和照片；立在玻璃上的东西画在它上面
  const g = c.createLinearGradient(60, 1780, 1120, 200);
  for (const [s, col] of [
    [0, "rgba(143,179,192,0)"],
    [0.12, "rgba(166,201,210,.01)"],
    [0.155, "rgba(178,208,216,.09)"],
    [0.181, "rgba(165,198,209,.012)"],
    [0.42, "rgba(159,190,208,0)"],
    [0.72, "rgba(226,218,181,0)"],
    [0.752, "rgba(243,227,177,.085)"],
    [0.77, "rgba(239,222,172,.015)"],
    [1, "rgba(235,217,169,0)"],
  ])
    g.addColorStop(s, col);
  c.fillStyle = g;
  c.fillRect(40, 50, 1090, 1880);
  for (let i = 0; i < 27; i++) {
    const x = hash(i * 9.4 + 5) * 1050 + 60,
      y = hash(i * 7.1 + 12) * 1770 + 80;
    inkLine(
      c,
      [
        [x, y],
        [x + 7 + hash(i * 3) * 23, y - 13],
      ],
      89610 + i,
      0.7,
      "rgba(210,230,216,.11)",
      0.05,
    );
  }
  // 一圈旧杯印，断断续续，主要露在手机右边
  for (const [a, b] of [
    [0.15, 0.87],
    [1.02, 1.6],
    [2.1, 3.0],
    [3.7, 5.15],
  ]) {
    c.beginPath();
    c.ellipse(914, 699, 112, 111, 0, a, b);
    c.strokeStyle = "rgba(28,35,27,.13)";
    c.lineWidth = 3;
    c.stroke();
  }
  c.restore();
  inkLine(
    c,
    [
      [53, 77],
      [53, 1910],
    ],
    89650,
    9,
    "rgba(13,47,43,.45)",
    0.3,
  );
  inkLine(
    c,
    [
      [59, 78],
      [59, 1907],
    ],
    89651,
    3,
    "rgba(138,188,167,.45)",
    0.2,
  );
  inkLine(
    c,
    [
      [61, 66],
      [1110, 66],
    ],
    89652,
    3,
    "rgba(201,214,172,.26)",
    0.2,
  );
  inkLine(
    c,
    [
      [62, 1913],
      [1110, 1913],
    ],
    89653,
    6,
    "rgba(8,31,29,.36)",
    0.2,
  );
  inkLine(
    c,
    [
      [64, 1908],
      [1110, 1908],
    ],
    89654,
    1.8,
    "rgba(178,204,181,.23)",
    0.2,
  );
}

/** 画左上摊开的值班本。o.log 是记录（不写用 signs.js 的 LOG）。 */
export function logBook(c, o) {
  c.save();
  c.translate(185, 509);
  c.rotate(-0.15);
  // 柔和的影子背着右上的窗落下，贴桌的边缘清楚
  for (let j = 5; j >= 0; j--) {
    rbox(c, -218 - j * 2, -251 + j, 424 + j * 4, 514 + j * 2, 6, 89700, 0.2);
    paint(c, "rgba(7,18,20,.038)", null);
  }
  poly(
    c,
    [
      [-213, -253],
      [210, -250],
      [211, 263],
      [-211, 270],
    ],
    89702,
    0.6,
  );
  paint(c, "#37473f", "#192925", 3);
  for (let j = 4; j >= 0; j--) {
    const d = j * 2;
    poly(
      c,
      [
        [-206, -249 + d],
        [205, -247 + d],
        [207, 249 + d],
        [-207, 257 + d],
      ],
      89704 + j,
      0.35,
    );
    paint(c, j % 2 ? "#ada58c" : "#c1b69b", "#7a7763", 0.9);
  }
  poly(
    c,
    [
      [-207, -254],
      [-111, -260],
      [-1, -248],
      [-1, 252],
      [-99, 243],
      [-207, 252],
    ],
    89711,
    0.5,
  );
  paint(
    c,
    vgrad(c, -254, 255, [
      [0, "#ddd1b6"],
      [0.4, "#d4c7aa"],
      [1, "#b9b39c"],
    ]),
    "#4d5246",
    1.3,
  );
  poly(
    c,
    [
      [0, -248],
      [110, -261],
      [208, -252],
      [210, 250],
      [113, 244],
      [0, 252],
    ],
    89712,
    0.5,
  );
  paint(
    c,
    vgrad(c, -255, 255, [
      [0, "#e5d9bc"],
      [0.55, "#ccc2a6"],
      [1, "#b9b29b"],
    ]),
    "#4d5246",
    1.2,
  );
  const fold = c.createLinearGradient(-31, 0, 35, 0);
  fold.addColorStop(0, "rgba(54,51,36,0)");
  fold.addColorStop(0.5, "rgba(45,45,33,.26)");
  fold.addColorStop(0.59, "rgba(245,233,196,.15)");
  fold.addColorStop(1, "rgba(54,51,36,0)");
  c.fillStyle = fold;
  c.fillRect(-31, -249, 66, 500);
  inkLine(
    c,
    [
      [0, -245],
      [-3, -1],
      [1, 250],
    ],
    89714,
    1.2,
    "rgba(48,57,44,.5)",
    0.2,
  );
  text(c, SIGNS.log, -110, -214, {
    size: 31,
    room: 180,
    font: FONT.ui,
    weight: 700,
    fill: "#3c453d",
  });
  text(c, SIGNS.patrol, 107, -214, {
    size: 19,
    room: 170,
    font: penFont(SIGNS.patrol),
    fill: "#5d675b",
  });
  text(c, SIGNS.shift, -105, -174, {
    size: 16,
    room: 160,
    font: penFont(SIGNS.shift),
    fill: "#657366",
  });
  for (let i = 0; i < 8; i++) {
    const y = -130 + i * 44;
    inkLine(
      c,
      [
        [-185, y],
        [-103, y - 2],
        [-25, y + 1],
      ],
      89720 + i,
      1,
      "rgba(91,121,116,.37)",
      0.2,
    );
    inkLine(
      c,
      [
        [25, y + 1],
        [108, y - 2],
        [188, y],
      ],
      89730 + i,
      1,
      "rgba(91,121,116,.32)",
      0.2,
    );
  }
  const entries = logEntries(o);
  entries.forEach((entry, i) => {
    text(c, entry, -108, -146 + i * 44, {
      size: 21,
      room: 176,
      font: penFont(entry),
      fill: "#435d74",
    });
  });
  text(c, "08", -108, 226, { size: 13, font: FONT.pen, fill: "#687164" });
  text(c, "09", 108, 226, { size: 13, font: FONT.pen, fill: "#687164" });
  poly(
    c,
    [
      [-207, 227],
      [-182, 253],
      [-207, 253],
    ],
    89745,
    0.2,
  );
  paint(c, "#e6dbc0", "#8c927a", 1);
  c.restore();
}

/** 本子上写哪些行：最多 8 条。 */
export const logEntries = (o) => (o.log ?? LOG).slice(0, 8);

/** 在笔自己的坐标里画笔：笔帽顶在 y = -114，笔尖在 (-2, 120)。 */
export function penBody(c) {
  rbox(c, -9, -113, 15, 202, 5, 89801, 0.2);
  paint(c, "#1d3546", "#13242c", 2);
  inkLine(
    c,
    [
      [-5, -108],
      [-5, 79],
    ],
    89802,
    2,
    "#7e9697",
    0.1,
  );
  rbox(c, -12, -114, 22, 71, 5, 89803, 0.2);
  paint(c, "#334d58", "#142932", 1.7);
  inkLine(
    c,
    [
      [7, -105],
      [10, -59],
      [6, -49],
    ],
    89804,
    3,
    "#bec4b5",
    0.1,
  );
  inkLine(
    c,
    [
      [-11, -41],
      [9, -41],
    ],
    89805,
    3,
    "#aaa992",
    0.1,
  );
  poly(
    c,
    [
      [-8, 87],
      [6, 87],
      [-1, 116],
    ],
    89806,
    0.1,
  );
  paint(c, "#b8b6a3", "#273c40", 1.2);
  inkLine(
    c,
    [
      [-1, 110],
      [-2, 120],
    ],
    89807,
    2,
    "#122b3a",
    0.1,
  );
}

/** 画放在值班本下方的笔和影子。 */
export function pen(c) {
  c.save();
  c.translate(163, 955);
  c.rotate(0.13);
  rbox(c, -14, -108, 20, 223, 7, 89800, 0.2);
  paint(c, "rgba(12,23,27,.32)", null);
  penBody(c);
  c.restore();
}

/** 俯看的搪瓷缸，里面是茶。(x, y) 是缸口中心，s 是缩放，热气随 abs 飘。
 * moonLeft 为 true 时光从左边来，影子落向右边。 */
export function cup(c, abs, moonLeft = false, x = 956, y = 554, s = 1) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  // 缸比本子和钥匙高，影子更长更软，落在背光一侧
  const sx = moonLeft ? -1 : 1;
  for (let j = 6; j >= 0; j--) {
    oval(c, sx * (-22 - j * 3), 34 + j * 3, 110 + j * 4, 112 + j * 3, 89900, 0.3);
    paint(c, "rgba(9,21,22,.026)", null);
  }
  oval(c, 0, 6, 127, 126, 89901, 0.45);
  paint(c, "#5c5140", "#383b30", 2);
  oval(c, 0, 6, 120, 119, 89902, 0.35);
  paint(c, "#78674c", null);
  for (let j = 0; j < 50; j++) {
    const a = hash(j * 8.5) * 6.28,
      r = 107 + hash(j * 4.3) * 11;
    inkLine(
      c,
      [
        [Math.cos(a) * r, 6 + Math.sin(a) * r],
        [Math.cos(a) * (r + 4), 6 + Math.sin(a) * (r + 4)],
      ],
      89905 + j,
      0.9,
      "rgba(202,164,113,.16)",
      0.1,
    );
  }
  // 红色搪瓷把手，中间是空的，能看到下面的玻璃
  c.save();
  c.translate(119, 2);
  c.rotate(-0.08);
  rbox(c, -11, -43, 57, 86, 24, 89960, 0.5);
  paint(c, null, "#293432", 15);
  rbox(c, -11, -45, 57, 86, 24, 89961, 0.4);
  paint(c, null, "#a3543c", 10);
  inkLine(
    c,
    [
      [30, -37],
      [42, -20],
      [41, 16],
    ],
    89962,
    2.5,
    "#d6b99a",
    0.3,
  );
  c.restore();
  oval(c, -1, 4, 113, 114, 89963, 0.55);
  paint(c, "#746b56", "#1b2b2d", 3.5);
  oval(c, 0, 0, 114, 112, 89964, 0.5);
  paint(
    c,
    vgrad(c, -112, 112, [
      [0, "#e1d6bb"],
      [0.6, "#c6c6ad"],
      [1, "#9eab9d"],
    ]),
    "#273732",
    2.5,
  );
  oval(c, 0, 0, 101, 99, 89965, 0.4);
  paint(c, "#a04632", "#cfad86", 1.4);
  oval(c, 0, 0, 94, 92, 89966, 0.35);
  paint(c, "#6b5940", "#e0cdb0", 3);
  c.save();
  oval(c, 0, 0, 89, 87, 89967, 0.2);
  c.clip();
  const tea = c.createRadialGradient(39, -44, 7, -9, 7, 118);
  tea.addColorStop(0, "#c19853");
  tea.addColorStop(0.5, "#8d7139");
  tea.addColorStop(1, "#353e2d");
  c.fillStyle = tea;
  c.fillRect(-100, -100, 200, 200);
  // 茶水的弧形液面、泡着的茶叶和映出的一小块窗
  c.beginPath();
  c.arc(-1, 0, 84, 0.6, 3.4);
  c.lineWidth = 3;
  c.strokeStyle = "rgba(224,194,126,.3)";
  c.stroke();
  for (let j = 0; j < 7; j++) {
    const lx = -29 + hash(j * 3.8) * 53,
      ly = 7 + hash(j * 9.3) * 38,
      a = hash(j + 8) * 4;
    oval(c, lx, ly, 10 + hash(j) * 5, 3, 89970 + j, 0.2, a);
    paint(c, j % 2 ? "#4d5b2a" : "#606c35", null);
    inkLine(
      c,
      [
        [lx - 2, ly - 2],
        [lx + 5, ly + 2],
      ],
      89980 + j,
      0.65,
      "rgba(149,157,72,.38)",
      0.1,
    );
  }
  poly(
    c,
    [
      [22, -66],
      [49, -76],
      [55, -51],
      [28, -45],
    ],
    89990,
    0.15,
  );
  paint(c, "rgba(252,223,163,.32)", null);
  inkLine(
    c,
    [
      [13, -62],
      [16, -47],
    ],
    89991,
    2,
    "rgba(255,233,180,.22)",
    0.1,
  );
  c.restore();
  c.beginPath();
  c.arc(0, 0, 107, 3.55, 5.72);
  c.lineWidth = 3;
  c.strokeStyle = "rgba(255,235,198,.65)";
  c.stroke();
  // 红边上几处掉瓷：深色的芯，浅色的边
  for (const a of [0.62, 2.4, 4.8]) {
    const px = Math.cos(a) * 103,
      py = Math.sin(a) * 101;
    oval(c, px, py, 4, 2, 90000 + a, 0.2, a);
    paint(c, "#4a5349", "#d0c5a7", 0.7);
  }
  // 很淡的热气，按全片时间飘，不能挡住茶水
  for (let j = 0; j < 3; j++) {
    const u = (abs * 0.14 + j * 0.32) % 1,
      dx = Math.sin(abs * 0.8 + j) * 7;
    c.save();
    c.globalAlpha = 0.075 * Math.sin(u * Math.PI);
    inkLine(
      c,
      [
        [15 + j * 13, -42 - u * 17],
        [5 + j * 16 + dx, -74 - u * 35],
        [25 + j * 8 - dx, -108 - u * 55],
        [12 + j * 10 + dx, -142 - u * 63],
      ],
      90010 + j,
      6,
      "#d9e0d2",
      0.3,
    );
    c.restore();
  }
  c.restore();
}

/** 画一串钥匙和皮牌。 */
export function keys(c) {
  c.save();
  c.translate(956, 1038);
  c.rotate(-0.13);
  const key = (a, len, gold, seed) => {
    c.save();
    c.rotate(a);
    const outline = [
      [-12, 29],
      [12, 29],
      [12, 45],
      [6, 49],
      [6, len - 26],
      [16, len - 26],
      [16, len - 15],
      [9, len - 15],
      [9, len - 5],
      [-7, len - 5],
      [-7, 49],
      [-12, 45],
    ];
    c.save();
    c.translate(-5, 7);
    poly(c, outline, seed, 0.25);
    paint(c, "rgba(9,22,25,.35)", null);
    c.restore();
    poly(c, outline, seed, 0.25);
    paint(c, gold ? "#a39563" : "#8eaaa9", "#334847", 1.8);
    oval(c, 0, 32, 8, 10, seed + 1, 0.2);
    paint(c, null, gold ? "#d3c38a" : "#c4d2c7", 2);
    inkLine(
      c,
      [
        [-3, 51],
        [-3, len - 12],
      ],
      seed + 2,
      1.5,
      gold ? "#d4c183" : "#d1dacb",
      0.1,
    );
    inkLine(
      c,
      [
        [3, 55],
        [3, len - 35],
      ],
      seed + 3,
      0.8,
      "#4e645c",
      0.1,
    );
    c.restore();
  };
  // 钥匙环和三把钥匙下面垫着一块旧皮牌
  c.save();
  c.translate(-28, 57);
  c.rotate(0.4);
  rbox(c, -17, -26, 34, 72, 10, 90100, 0.4);
  paint(c, "#425d62", "#243d41", 2);
  inkLine(
    c,
    [
      [-12, -14],
      [-12, 33],
      [11, 33],
      [11, -14],
    ],
    90101,
    1,
    "rgba(189,198,178,.34)",
    0.2,
  );
  text(c, "01", 0, 12, { size: 18, font: FONT.pen, fill: "#c0c9ac" });
  oval(c, 0, -18, 4, 4, 90102, 0.1);
  paint(c, "#172f33", "#b7be9e", 1);
  c.restore();
  key(-0.5, 136, true, 90110);
  key(0.04, 147, false, 90120);
  key(0.56, 122, true, 90130);
  oval(c, -3, 5, 29, 30, 90141, 0.2);
  paint(c, null, "rgba(9,25,29,.36)", 5);
  oval(c, 0, 0, 29, 30, 90142, 0.3);
  paint(c, null, "#344f53", 6);
  oval(c, 1, -1, 28, 29, 90143, 0.3);
  paint(c, null, "#a3b9b2", 3);
  c.beginPath();
  c.ellipse(1, -1, 28, 29, 0, 3.1, 5.5);
  c.strokeStyle = "#e2dabe";
  c.lineWidth = 1.8;
  c.stroke();
  c.restore();
}

/** 画手机落在玻璃上的光和影，手机本身不在这里画。lit 是屏幕光的浓淡（0 到 1），
 * resting 时加手机底下的影子，warm 用暖色光。 */
export function phoneContact(c, lit, resting, warm = false) {
  if (lit > 0) {
    c.save();
    c.globalCompositeOperation = "screen";
    // 手机边漏到玻璃上的光很少，不能染出一大片蓝（warm 时是她照片的暖光）
    c.save();
    c.translate(540, 897);
    c.rotate(0.06);
    c.scale(1, 1.8);
    glow(c, 0, 0, 362, warm ? "rgba(255,186,120,.16)" : "rgba(136,173,196,.085)", lit);
    c.restore();
    glow(c, 225, 943, 194, warm ? "rgba(255,190,130,.14)" : "rgba(143,176,193,.10)", lit);
    glow(c, 846, 994, 176, warm ? "rgba(255,190,130,.12)" : "rgba(157,184,192,.09)", lit);
    // warm：照片在屏幕上半部，光大多落在手机上方
    if (warm) {
      c.save();
      c.translate(540, 520);
      c.scale(1.25, 1);
      glow(c, 0, 0, 400, "rgba(255,165,95,.13)", lit);
      c.restore();
    }
    c.restore();
  }
  if (resting) {
    c.save();
    c.translate(540, 880);
    c.rotate(0.06);
    c.scale(0.92, 0.92);
    for (let i = 7; i >= 0; i--) {
      rbox(c, -329 - i * 2.4, -667 + i, 652 + i * 4.8, 1332 + i * 2, 90 + i * 2, 90200, 0.35);
      paint(c, "rgba(5,15,20,.032)", null);
    }
    rbox(c, -329, -661, 652, 1332, 92, 90201, 0.3);
    paint(c, "rgba(5,13,17,.31)", null);
    c.restore();
  }
}

/** 冷清版里照片和便签的位置 [x, y, 转角]：左下角，便签挨着照片。 */
export const L_PHOTO = [178, 1598, -0.12],
  L_NOTE = [330, 1762, 0.05];

/** 冷清版里搪瓷缸的 [x, y, 缩放]：右上角，离手机远。 */
export const L_CUP = [935, 185, 0.74];

/** 冷清版俯拍：冷蓝色的桌面上只有一张照片、便签和搪瓷缸，中间留给手机，周围空着。
 * 月光从左上斜铺下来；只有她的照片和手机上照片的光是暖的。 */
export function lonelyDeskTop(c, abs, o) {
  wood(c, true);
  if (o.photos ?? true) oldPhoto(c, L_PHOTO[0], L_PHOTO[1], L_PHOTO[2], 1.18, 0);
  note(c, o, L_NOTE[0], L_NOTE[1], L_NOTE[2]);
  glass(c);
  cup(c, abs, true, L_CUP[0], L_CUP[1], L_CUP[2]);
  c.save();
  c.globalCompositeOperation = "multiply";
  c.fillStyle = "rgb(150,166,206)";
  c.fillRect(-60, -60, W + 120, H + 120);
  c.globalCompositeOperation = "color";
  c.globalAlpha = 0.3;
  c.fillStyle = "#32466e";
  c.fillRect(-60, -60, W + 120, H + 120);
  c.restore();
  // 她的照片和手机上照片的光保持暖色（在调冷之后画）
  if (o.photos ?? true) {
    c.save();
    c.globalAlpha = 0.82;
    oldPhoto(c, L_PHOTO[0], L_PHOTO[1], L_PHOTO[2], 1.18, 0);
    c.restore();
  }
  phoneContact(c, Math.max(0, Math.min(1, o.phoneLight ?? 0)), o.phoneResting ?? false, true);
  // 左上方两片月光，中间隔着窗棂的影子
  lightShaft(
    c,
    [
      [383, -80],
      [200, -80],
      [911, 1890],
      [1204, 1740],
    ],
    251,
    -80,
    955,
    1840,
    "170,195,245",
    0.22,
    20,
    "desk_moon_left",
  );
  lightShaft(
    c,
    [
      [138, -80],
      [-140, -80],
      [289, 1900],
      [771, 1900],
    ],
    35,
    -80,
    563,
    1900,
    "170,195,245",
    0.27,
    24,
    "desk_moon_right",
  );
  c.save();
  c.globalCompositeOperation = "screen";
  // 缸朝月亮的那道边
  c.beginPath();
  c.arc(L_CUP[0], L_CUP[1], 108 * L_CUP[2], 3.25, 4.75);
  c.lineWidth = 4;
  c.strokeStyle = "rgba(205,222,255,.55)";
  c.stroke();
  c.restore();
  const v = c.createRadialGradient(584, 825, 290, 540, 925, 1210);
  v.addColorStop(0, "rgba(4,8,18,0)");
  v.addColorStop(0.66, "rgba(4,8,18,.08)");
  v.addColorStop(1, "rgba(4,8,18,.42)");
  c.fillStyle = v;
  c.fillRect(-60, -60, 1200, 2040);
}

/** 俯拍桌面的整幅画面。o.lonely 画冷清版；o.photos、o.pen 为 false 时不画照片、笔；
 * o.log 给值班本；o.phoneLight（0 到 1）和 o.phoneResting 给手机的光和影。 */
export function detailedDeskTop(c, abs, o = {}) {
  if (o.lonely) {
    lonelyDeskTop(c, abs, o);
    return;
  }
  wood(c);
  keepsakes(c, o);
  glass(c);
  // 同一扇暖窗的两片光，中间隔一道柔和的窗棂影。
  // 光扫过玻璃和压着的东西，立着的东西画在它上面
  lightShaft(
    c,
    [
      [697, -80],
      [880, -80],
      [169, 1890],
      [-124, 1740],
    ],
    829,
    -80,
    125,
    1840,
    "253,195,119",
    0.105,
    20,
    "desk_window_left",
  );
  lightShaft(
    c,
    [
      [942, -80],
      [1220, -80],
      [791, 1900],
      [309, 1900],
    ],
    1045,
    -80,
    517,
    1900,
    "253,195,119",
    0.135,
    24,
    "desk_window_right",
  );
  logBook(c, o);
  if (o.pen ?? true) pen(c);
  cup(c, abs);
  keys(c);
  phoneContact(c, Math.max(0, Math.min(1, o.phoneLight ?? 0)), o.phoneResting ?? false);
  // 四角压暗一点，便签和三张照片仍看得清
  const v = c.createRadialGradient(584, 825, 290, 540, 925, 1210);
  v.addColorStop(0, "rgba(8,22,28,0)");
  v.addColorStop(0.66, "rgba(8,22,28,.035)");
  v.addColorStop(1, "rgba(7,23,28,.31)");
  c.fillStyle = v;
  c.fillRect(-60, -60, 1200, 2040);
}
