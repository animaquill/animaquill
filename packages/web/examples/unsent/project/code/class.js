// 今天的物理课，从他的座位往前看：教室、坐在前面的她、课桌、课本、书包。两个场景都演这堂课，画法放在这里。
import {
  blob,
  fillBg,
  fit,
  glow,
  H,
  hash,
  inkLine,
  lightShaft,
  motes,
  oval,
  paint,
  poly,
  rbox,
  rimFigure,
  rr,
  shaded,
  text,
  tubePts,
  vgrad,
  W,
} from "./draw.js";
import { drawKid } from "./kid.js";
import { FONT, HER, HIM, INK, penFont } from "./look.js";
import { paneLight, shadeAround, strawberryMilk } from "./props.js";
import { aside } from "./stage.js";

/** 课本封面上的字。她书包里露出来的那本用同一个书名 */
const TEXTBOOK = {
  title: "物理", // 书名
  volume: "高二 · 上册", // 黄色横条里的小字
};

/** 黑板上的字。写长了会缩小，不会写到黑板外面 */
const BOARD = {
  question: "第3题", // 左上角的题号
  law: "F = ma", // 右边的公式，两种角度的黑板都有
  ask: "a = ?", // 公式下面要求的数
};

/** 平时被课桌挡着、挪开以后才看得见的衣服：她的裙子和鞋袜，他的裤子和鞋 */
const BELOW = {
  skirt: "#2f3d5c",
  skirtDark: "#222c44",
  sock: "#f4f2ec",
  loafer: "#5a3a28",
  pants: "#3a3940",
  pantsDark: "#28272d",
  shoe: "#1f1d1f",
};

/** 她的肩膀离身子中线多远、在头的中心下面多远。单位和 drawKid 一样 */
const SHOULDER = [92, 192];

/** 她的胳膊伸直有多长，单位和 drawKid 一样 */
const ARM = 258;

/** 坐在他前面的她，头的中心在画面哪里 */
export const HER_SEAT = [540, 860];

/** 坐在他前面的她有多大，和 drawKid 的 s 一样 */
export const HER_SEAT_S = 1.05;

/**
 * 能拖的东西挪开以后，它上面的一点跟到了哪里：拿着它的手、伸过去的胳膊用。put 把一个画法交给那样东西，例如
 * (draw) => milk(c, at, size, draw)，一样套着一样的也行。返回的 at 把原来的点换成现在的点，back 反过来换，
 * size 是放大了几倍，turn 是转了多少（弧度）。
 */
export function track(c, put) {
  const before = c.getTransform();
  let now = before;
  aside(() => put((k) => (now = k.getTransform())));
  const m = before.inverse().multiply(now);
  const through = (t) => (p) => [t.a * p[0] + t.c * p[1] + t.e, t.b * p[0] + t.d * p[1] + t.f];
  return {
    at: through(m),
    back: through(m.inverse()),
    size: Math.hypot(m.a, m.b),
    turn: Math.atan2(m.b, m.a),
  };
}

/** 让 pose 的一只手够到 wrist，胳膊不够长就拉长。side 是 -1（画面左边）或 1，单位和 drawKid 一样 */
export function stretchArm(pose, side, wrist) {
  const [handKey, elbowKey] = side < 0 ? ["handL", "elbowL"] : ["handR", "elbowR"];
  const [x, y] = [side * SHOULDER[0], SHOULDER[1]];
  const slack = Math.max(0, ARM - Math.hypot(wrist[0] - x, wrist[1] - y));
  pose[handKey] = wrist;
  pose[elbowKey] = [(x + wrist[0]) / 2 + side * slack * 0.12, (y + wrist[1]) / 2 + slack * 0.35];
}

/**
 * 站着的腿：平时课桌挡着不画，人挪开以后先画它，再画 drawKid，衣服下摆会盖住腰。x、y、s 和 drawKid 一样，
 * girl 为真画她的裙子、长袜和皮鞋，否则画他的裤子和鞋。
 */
export function standingLegs(c, x, y, s, girl) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  for (const side of [-1, 1]) leg(c, [side * 52, 430], [side * 60, 780], girl, 3520 + side * 4);
  if (girl) skirt(c, 140, 560, 3530);
  c.restore();
}

/** 一条腿和脚上的鞋，从胯 hip 直直地到脚踝 ankle */
function leg(c, hip, ankle, girl, seed) {
  const middle = [(hip[0] + ankle[0]) / 2, (hip[1] + ankle[1]) / 2];
  const widths = girl ? [64, 52, 44] : [86, 72, 62];
  shaded(
    c,
    () => blob(c, tubePts([hip, middle, ankle], widths, true, true), seed, 1.2),
    girl ? HER.skin : BELOW.pants,
    () => {
      const inner = [hip, middle, ankle].map(([x, y]) => [x + 16, y]);
      blob(
        c,
        tubePts(
          inner,
          widths.map((w) => w * 0.5),
          true,
          true,
        ),
        seed + 1,
        1,
      );
      paint(c, girl ? "rgba(214,160,110,0.3)" : BELOW.pantsDark, null);
    },
    INK,
    5,
  );
  if (girl) {
    const top = [ankle[0], ankle[1] - (ankle[1] - middle[1]) * 0.75];
    blob(c, tubePts([top, ankle], [50, 46], true, true), seed + 2, 1);
    paint(c, BELOW.sock, INK, 4.5);
  }
  const [x, y] = [ankle[0], ankle[1] + 21];
  blob(
    c,
    [
      [x - 38, y - 16],
      [x, y - 24],
      [x + 38, y - 16],
      [x + 46, y + 9],
      [x + 28, y + 22],
      [x - 28, y + 22],
      [x - 46, y + 9],
    ],
    seed + 3,
    0.9,
  );
  paint(c, girl ? BELOW.loafer : BELOW.shoe, INK, 4.5);
}

/** 她的裙子：腰在 420，下摆在 hem，下摆每边宽 flare */
function skirt(c, flare, hem, seed) {
  shaded(
    c,
    () =>
      poly(
        c,
        [
          [-112, 420],
          [112, 420],
          [flare, hem],
          [0, hem + 8],
          [-flare, hem],
        ],
        seed,
        1.2,
      ),
    BELOW.skirt,
    () => {
      blob(
        c,
        [
          [40, 420],
          [130, 420],
          [160, hem + 20],
          [60, hem + 20],
        ],
        seed + 1,
        1,
      );
      paint(c, BELOW.skirtDark, null);
      for (let i = -3; i <= 3; i++)
        inkLine(
          c,
          [
            [i * 26, 432],
            [(i * flare) / 3.4, hem],
          ],
          seed + 2 + i,
          2.2,
          "rgba(0,0,0,0.35)",
        );
    },
    INK,
    5.5,
  );
}

/** 她坐下以后铺在椅面上的裙子。x、y、s 和 drawKid 一样 */
function lapSkirt(c, x, y, s) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  skirt(c, 146, 512, 3550);
  c.restore();
}

/** 一盒草莓牛奶，milk 是它的对象。x、y、s、rot、seed 和 strawberryMilk 一样 */
export function milkCarton(c, milk, x, y, s, rot, seed) {
  onCarton(c, milk, x, y, s, (k) => strawberryMilk(k, x, y, s, rot, seed));
}

/** 画跟着牛奶盒走的东西，比如握着它的手指 */
export function onCarton(c, milk, x, y, s, draw) {
  milk(c, [x + 4 * s, y - 40 * s], [150 * s, 330 * s], draw);
}

/**
 * 坐在他前面一排的她，连着她的椅子和课本：两个场景里是同一个画面。pose 是 drawKid 的姿势。
 * cover 是举起来挡脸的课本，{ x, y, rot }，不给就没举。more(c) 画在最上面，也跟着她走。胳膊肘支出去了，
 * left 写她的框左边到哪里，见 person。
 */
export function herInFront(c, { she, book }, pose, { cover, more, left = -200 } = {}) {
  const [x, y] = HER_SEAT;
  const s = HER_SEAT_S;
  she(
    c,
    HER_SEAT,
    s,
    (k) => {
      const away = she.moved();
      if (cover && (away || book.moved())) holdBook(k, book, pose, cover);
      if (away) chairSeat(k, x, y, s);
      const girl = (g) => {
        if (away) lapSkirt(g, x, y, s);
        drawKid(g, x, y, s, pose);
      };
      rimFigure(k, girl, -1, -0.4, "rgb(255,236,200)", 0.6, 6);
      chairBack(k, x, y + 300 * s, s, away);
      if (cover) {
        textbook(k, book, cover.x, cover.y, s, cover.rot);
        bookFingers(k, book, cover.x, cover.y, s, cover.rot);
      }
      more?.(k);
    },
    [left, -165, 200, 440],
  );
}

/** 课本或者她被挪开了，两条胳膊伸到课本的两边（平时全被课本挡着）：改 pose */
function holdBook(c, book, pose, { x, y, rot }) {
  const s = HER_SEAT_S;
  const now = track(c, (draw) => onBook(c, book, x, y, s, draw));
  for (const side of [-1, 1]) {
    const [bx, by] = [side * 140, 84];
    const edge = now.at([
      x + s * (bx * Math.cos(rot) - by * Math.sin(rot)),
      y + s * (bx * Math.sin(rot) + by * Math.cos(rot)),
    ]);
    stretchArm(pose, side, [(edge[0] - HER_SEAT[0]) / s, (edge[1] - HER_SEAT[1]) / s]);
  }
}

/** 画课本，或者跟着课本走的东西 */
function onBook(c, book, x, y, s, draw) {
  book(c, [x, y], [360 * s, 410 * s], draw);
}

/**
 * 从他眼睛里看他自己的课桌：摊开的笔记本，空白处画着一朵小向日葵，和她的发夹一样；左边是给她买的草莓牛奶，
 * 右边是他握着笔的手。milk、hand 是牛奶和手的对象。
 */
export function hisDesk(c, abs, { milk, hand }) {
  const top = [
    [-140, 1330],
    [1220, 1318],
    [1320, 2000],
    [-240, 2000],
  ];
  shaded(
    c,
    () => poly(c, top, 3700, 1.4),
    "#d9a96c",
    () => {
      // 木纹
      for (let k = 0; k < 9; k++)
        inkLine(
          c,
          [
            [-160, 1370 + k * 70],
            [400, 1366 + k * 70 + 8],
            [1260, 1362 + k * 70 - 4],
          ],
          3701 + k,
          2.2,
          "rgba(130,85,40,0.22)",
          1.2,
        );
      // 桌子前沿的亮边
      inkLine(
        c,
        [
          [-140, 1336],
          [1220, 1324],
        ],
        3710,
        6,
        "rgba(255,236,200,0.6)",
      );
    },
    INK,
    6,
  );
  // 笔袋和橡皮
  c.save();
  c.translate(860, 1470);
  c.rotate(0.12);
  rbox(c, -120, -36, 240, 72, 30, 3711, 0.8);
  paint(c, "#5d8fc9", INK, 5);
  inkLine(
    c,
    [
      [-100, -4],
      [100, -8],
    ],
    3712,
    3,
    "#3d6fae",
  );
  c.restore();
  rbox(c, 660, 1370, 70, 40, 8, 3713, 0.6);
  paint(c, "#f4a6b4", INK, 4);
  // 笔记本：两页、横线、向日葵
  poly(
    c,
    [
      [330, 1430],
      [800, 1420],
      [850, 1760],
      [290, 1776],
    ],
    3703,
    1.2,
  );
  paint(c, "#fbfaf2", INK, 5);
  inkLine(
    c,
    [
      [565, 1424],
      [570, 1768],
    ],
    3704,
    3,
    "#c8c1ae",
  );
  for (let i = 0; i < 6; i++) {
    inkLine(
      c,
      [
        [340 - i * 6, 1480 + i * 46],
        [550, 1476 + i * 46],
      ],
      3705 + i,
      2,
      "rgba(90,120,170,0.35)",
    );
    inkLine(
      c,
      [
        [585, 1474 + i * 46],
        [795 + i * 8, 1470 + i * 46],
      ],
      3720 + i,
      2,
      "rgba(90,120,170,0.35)",
    );
  }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    inkLine(
      c,
      [
        [450 + Math.cos(a) * 24, 1600 + Math.sin(a) * 19],
        [450 + Math.cos(a) * 46, 1600 + Math.sin(a) * 36],
      ],
      3730 + k,
      3.5,
      "#d9a020",
    );
  }
  oval(c, 450, 1600, 20, 16, 3740, 0.6);
  paint(c, "#8a5a2a", INK, 2.5);
  inkLine(
    c,
    [
      [380, 1680],
      [520, 1676],
    ],
    3741,
    2.5,
    "rgba(90,120,170,0.5)",
  );
  milkCarton(c, milk, 150, 1530, 0.78, -0.06, 3742);
  writingHand(c, abs, hand);
  // 照在桌上的窗格
  paneLight(
    c,
    [
      [-60, 1360],
      [480, 1350],
      [700, 1960],
      [-60, 1980],
    ],
    "255,232,180",
    0.2,
    10,
    "deskPanes",
  );
}

/** 他握着笔的右手：袖子从右下角伸进来，手挪到哪里，袖子跟到哪里 */
function writingHand(c, abs, hand) {
  const sway = Math.sin(abs * 3) * 4;
  const rest = [800 + sway, 1660];
  const put = (draw) => hand(c, [rest[0] - 46, rest[1] - 46], [230, 230], draw);
  const now = track(c, put);
  const wrist = now.at(rest);
  // 离手越近的地方跟得越多，肩膀那头不动
  const along = ([x, y], k) => [x + (wrist[0] - rest[0]) * k, y + (wrist[1] - rest[1]) * k];
  const sleeve = [[1200, 2080], along([980, 1830], 0.5), wrist];
  blob(c, tubePts(sleeve, [124, 112, 100 * now.size], false, true), 3743, 1.2);
  paint(c, HIM.hoodie, INK, 6);
  inkLine(c, [along([1100, 1990], 0.25), along([990, 1850], 0.5)], 3744, 14, HIM.hoodieDark);
  inkLine(c, [along([880, 1745], 0.8), along([842, 1705], 0.9)], 3747, 20, HIM.hoodieDark);
  put((k) => {
    const pen = [
      [688 + sway, 1556],
      [790 + sway, 1644],
    ];
    inkLine(k, pen, 3745, 10, INK);
    inkLine(k, pen, 3745, 6, "#3d6fd1");
    roundHand(k, rest[0] - 6, rest[1] - 6, 46, 3746);
  });
}

/** 袖口露出来的一只圆拳头，中心在 x, y，半径 r */
export function roundHand(c, x, y, r, seed, skin = HIM.skin) {
  oval(c, x, y, r, r * 0.94, seed, 1);
  paint(c, skin, INK, 6);
  c.save();
  oval(c, x, y, r, r * 0.94, seed, 1);
  c.clip();
  oval(c, x + r * 0.45, y + r * 0.4, r * 0.75, r * 0.7, seed + 1, 1);
  paint(c, "rgba(196,140,90,0.3)", null);
  c.restore();
}

/** 她敞着口的书包，物理课本露出半截，拉链上挂着一颗草莓。bag 是书包的对象，(x, y) 是书包的中间 */
export function herBag(c, bag, x, y, s, rot = -0.05) {
  bag(c, [x, y - 24 * s], [280 * s, 336 * s], (k) => openBag(k, x, y, s, rot));
}

/** 书包本身 */
function openBag(c, x, y, s, rot) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(s, s);
  rbox(c, -130, -70, 260, 200, 46, 3812, 1);
  paint(c, "#2b3966", INK, 5);
  c.save();
  c.translate(10, -70);
  c.rotate(0.1);
  rbox(c, -92, -96, 184, 120, 6, 3813, 0.8);
  paint(c, "#5d8fc9", INK, 4.5);
  rbox(c, -92, -96, 184, 22, 4, 3814, 0.6);
  paint(c, "#e8524a", INK, 3);
  const { title } = TEXTBOOK;
  text(c, title, 0, -38, { size: fit(c, title, 40, 168), font: FONT.cn, fill: "#fff" });
  c.restore();
  shaded(
    c,
    () => rbox(c, -136, -40, 272, 180, 44, 3815, 1),
    "#34477a",
    () => {
      oval(c, 70, 110, 140, 90, 3816, 1);
      paint(c, "rgba(0,0,0,0.18)", null);
    },
    INK,
    5,
  );
  rbox(c, -86, 30, 172, 96, 26, 3817, 0.8);
  paint(c, "#2b3966", INK, 4);
  inkLine(
    c,
    [
      [-120, -30],
      [120, -32],
    ],
    3818,
    3,
    "#c9d2e6",
  );
  // 拉链上的草莓挂件
  inkLine(
    c,
    [
      [96, -30],
      [100, 10],
    ],
    3819,
    2.5,
    INK,
  );
  blob(
    c,
    [
      [86, 12],
      [100, 6],
      [114, 12],
      [110, 34],
      [100, 42],
      [90, 34],
    ],
    3820,
    0.6,
  );
  paint(c, "#ff4d6a", INK, 3);
  c.restore();
}

/** 正对镜头的课桌，画在坐着的人前面。(x, y) 是桌面的中间，items(ctx) 画桌上的东西，坐标从桌面中间算 */
export function deskFront(ctx, x, y, s, seed = 3560, items) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  // 桌腿
  inkLine(
    ctx,
    [
      [-230, 30],
      [-236, 420],
    ],
    seed,
    12,
    "#5a5a62",
  );
  inkLine(
    ctx,
    [
      [230, 30],
      [236, 420],
    ],
    seed + 1,
    12,
    "#5a5a62",
  );
  // 前挡板和桌面
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-250, 20],
          [250, 20],
          [244, 230],
          [-244, 230],
        ],
        seed + 2,
        1.2,
      ),
    "#c99a62",
    () => {
      poly(
        ctx,
        [
          [-250, 20],
          [250, 20],
          [250, 60],
          [-250, 60],
        ],
        seed + 3,
        1,
      );
      paint(ctx, "rgba(0,0,0,0.15)", null);
    },
    INK,
    5.5,
  );
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-270, -40],
          [270, -40],
          [262, 24],
          [-262, 24],
        ],
        seed + 4,
        1.2,
      ),
    "#e2b679",
    () => {
      inkLine(
        ctx,
        [
          [-240, -14],
          [240, -18],
        ],
        seed + 5,
        2.4,
        "rgba(120,80,40,0.35)",
      );
    },
    INK,
    5.5,
  );
  items?.(ctx);
  ctx.restore();
}

/** 立着的物理课本，封面朝镜头。book 是课本的对象，(x, y) 是封面的中间 */
function textbook(c, book, x, y, s, rot) {
  onBook(c, book, x, y, s, (k) => bookCover(k, x, y, s, rot, 3660));
}

/** 课本的封面和书页 */
function bookCover(ctx, x, y, s, rot, seed) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(s, s);
  // 上边和右边露出来的书页
  poly(
    ctx,
    [
      [-148, -198],
      [162, -202],
      [166, 194],
      [-144, 198],
    ],
    seed,
    0.8,
  );
  paint(ctx, "#fbfaf2", INK, 4);
  inkLine(
    ctx,
    [
      [150, -190],
      [154, 188],
    ],
    seed + 1,
    2,
    "#c9c2b0",
  );
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-160, -190],
          [150, -194],
          [154, 190],
          [-156, 194],
        ],
        seed + 2,
        1,
      ),
    "#7fb2d9",
    () => {
      // 书脊和黄色横条
      poly(
        ctx,
        [
          [-160, -190],
          [-126, -191],
          [-122, 194],
          [-156, 194],
        ],
        seed + 3,
        0.6,
      );
      paint(ctx, "#5f93bd", null);
      poly(
        ctx,
        [
          [-110, 30],
          [154, 28],
          [154, 84],
          [-110, 86],
        ],
        seed + 4,
        0.6,
      );
      paint(ctx, "#f2c14e", null);
    },
    INK,
    5,
  );
  const { title, volume } = TEXTBOOK;
  text(ctx, title, 22, -80, {
    size: fit(ctx, title, 96, 236),
    font: FONT.cn,
    fill: "#fff",
    stroke: "#2c4f6e",
    lw: 9,
  });
  text(ctx, volume, 22, 57, {
    size: fit(ctx, volume, 28, 212),
    font: FONT.cn,
    fill: "#2c4f6e",
  });
  for (let k = 0; k < 3; k++) {
    oval(ctx, 22, 140, 50, 16, seed + 5 + k, 0.5, (k * Math.PI) / 3);
    paint(ctx, null, "rgba(255,255,255,0.85)", 2.5);
  }
  oval(ctx, 22, 140, 7, 7, seed + 9, 0.3);
  paint(ctx, "#fff", null);
  ctx.restore();
}

/** 她捏着课本两边的手指，跟着课本走。x、y、s、rot 和 textbook 一样 */
function bookFingers(c, book, x, y, s, rot) {
  onBook(c, book, x, y, s, (k) => {
    k.save();
    k.translate(x, y);
    k.rotate(rot);
    k.scale(s, s);
    for (const side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        rr(k, side < 0 ? -176 : 136, 18 + i * 31, 40, 27, 13);
        paint(k, HER.skin, INK, 3.5);
      }
    k.restore();
  });
}

/** 阳光里飘着的灰，n 粒：从 x0, y0 起宽 w、高 h 的一块里，一边落一边往右飘 */
function dust(ctx, abs, x0, y0, w, h, seed, n) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let k = 0; k < n; k++) {
    const u = hash(seed + k * 3.3),
      v = (hash(seed + k * 7.1) + abs * (0.03 + hash(seed + k) * 0.03)) % 1;
    const px = x0 + u * w + v * h * 0.15 + Math.sin(abs * 0.7 + k) * 6,
      py = y0 + v * h;
    ctx.globalAlpha = Math.sin(v * Math.PI) * 0.7;
    ctx.fillStyle = "#fffbe8";
    ctx.beginPath();
    ctx.arc(px, py, 2 + hash(seed + k * 5) * 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 正对黑板的教室：黑板、挂钟、地板，早上的太阳从左边的窗照进来 */
export function classroom(ctx, abs) {
  fillBg(
    ctx,
    vgrad(ctx, 0, 1100, [
      [0, "#ece0c3"],
      [1, "#ddcfae"],
    ]),
  );
  // 黑板上面的挂钟
  oval(ctx, 940, 222, 50, 50, 78, 1);
  paint(ctx, "#fbf7ee", INK, 5);
  inkLine(
    ctx,
    [
      [940, 222],
      [940, 190],
    ],
    77,
    4,
  );
  inkLine(
    ctx,
    [
      [940, 222],
      [964, 232],
    ],
    76,
    4,
  );
  // 黑板：木框、没擦干净的板面、粉笔写的几行字和斜面图，下面的槽里放着粉笔和板擦
  rbox(ctx, 74, 284, 932, 452, 10, 75, 1.5);
  paint(ctx, "#8a6a44", INK, 7);
  shaded(
    ctx,
    () => rbox(ctx, 90, 300, 900, 420, 8, 80, 2),
    "#2f4a3c",
    () => {
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      for (let i = 0; i < 6; i++) {
        oval(
          ctx,
          160 + hash(i * 2.2) * 760,
          340 + hash(i * 3.3) * 330,
          90,
          30,
          100 + i,
          3,
          hash(i) * 0.6,
        );
        ctx.fill();
      }
    },
    INK,
    6,
  );
  ctx.save();
  ctx.globalAlpha = 0.75;
  inkLine(
    ctx,
    [
      [150, 380],
      [420, 372],
    ],
    81,
    5,
    "#e8efe8",
  );
  inkLine(
    ctx,
    [
      [150, 450],
      [600, 446],
    ],
    82,
    5,
    "#e8efe8",
  );
  inkLine(
    ctx,
    [
      [150, 520],
      [330, 516],
    ],
    83,
    5,
    "#e8efe8",
  );
  poly(
    ctx,
    [
      [660, 650],
      [940, 650],
      [940, 480],
    ],
    86,
    1,
  );
  paint(ctx, null, "#e8efe8", 4);
  poly(
    ctx,
    [
      [790, 562],
      [836, 534],
      [856, 570],
      [810, 598],
    ],
    87,
    0.8,
  );
  paint(ctx, null, "#e8efe8", 4);
  text(ctx, BOARD.law, 790, 420, {
    size: fit(ctx, BOARD.law, 46, 340, FONT.en),
    font: FONT.en,
    fill: "#e8efe8",
  });
  ctx.restore();
  rbox(ctx, 120, 722, 840, 20, 4, 88, 1);
  paint(ctx, "#8a6a44", INK, 4);
  for (const [x, col] of [
    [300, "#ffffff"],
    [334, "#ffd84a"],
    [368, "#ff9cc3"],
  ]) {
    rbox(ctx, x, 710, 24, 12, 3, 89 + x, 0.4);
    paint(ctx, col, INK, 2);
  }
  rbox(ctx, 760, 702, 92, 24, 4, 92, 0.6);
  paint(ctx, "#4b5b7a", INK, 3);
  // 地板
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-40, 1080],
          [W + 40, 1070],
          [W + 40, H + 40],
          [-40, H + 40],
        ],
        84,
        2,
      ),
    "#b99a6c",
    () => {
      for (let i = -6; i <= 6; i++)
        inkLine(
          ctx,
          [
            [540 + i * 70, 1080],
            [540 + i * 300, H + 40],
          ],
          93 + i,
          2.4,
          "#a5865a",
        );
    },
    INK,
    6,
  );
  // 从左边的窗斜进来的一束光，地上的窗格；屋子右边在暗处
  lightShaft(
    ctx,
    [
      [-80, 100],
      [230, 100],
      [480, 1090],
      [-80, 1090],
    ],
    60,
    100,
    330,
    1400,
    "255,236,190",
    0.2,
    26,
    "shaft",
  );
  paneLight(
    ctx,
    [
      [-60, 1092],
      [250, 1092],
      [470, 1520],
      [-60, 1520],
    ],
    "255,232,180",
    0.22,
    6,
    "panes",
  );
  shadeAround(
    ctx,
    "58,38,24",
    0.22,
    [
      [40, 520, 720],
      [120, 1300, 560],
    ],
    "shade",
  );
  dust(ctx, abs, 0, 160, 420, 900, 400, 14);
}

/** 坐在前面的同学的背影：头发、蓝肩膀的校服、椅背和课桌的两个角。hair 是头发的颜色，girl 为真时头发到肩 */
function backStudent(c, x, y, s, hair, seed, girl = false) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  // 课桌的两个角，中间被身子挡住
  poly(
    c,
    [
      [-210, 150],
      [210, 150],
      [230, 190],
      [-230, 190],
    ],
    seed,
    0.8,
  );
  paint(c, "#c99a62", INK, 4);
  // 肩膀和背
  blob(
    c,
    [
      [-120, 70],
      [-60, 30],
      [60, 30],
      [120, 70],
      [140, 260],
      [-140, 260],
    ],
    seed + 1,
    1,
  );
  paint(c, "#f2f2ee", INK, 5);
  blob(
    c,
    [
      [-120, 70],
      [-60, 30],
      [-40, 60],
      [-110, 120],
    ],
    seed + 2,
    0.6,
  );
  paint(c, "#3d6fae", null);
  blob(
    c,
    [
      [120, 70],
      [60, 30],
      [40, 60],
      [110, 120],
    ],
    seed + 3,
    0.6,
  );
  paint(c, "#3d6fae", null);
  // 头
  oval(c, 0, -30, 68, 74, seed + 4, 1.2);
  paint(c, hair, INK, 5);
  if (girl) {
    blob(
      c,
      [
        [-62, 0],
        [-70, 70],
        [70, 70],
        [62, 0],
      ],
      seed + 5,
      1,
    );
    paint(c, hair, INK, 4);
  }
  inkLine(
    c,
    [
      [-30, -70],
      [-10, -30],
      [20, -60],
    ],
    seed + 6,
    3,
    "rgba(255,255,255,0.18)",
  );
  // 椅背
  rbox(c, -150, 200, 300, 56, 12, seed + 7, 0.8);
  paint(c, "#b98a55", INK, 4);
  c.restore();
}

/**
 * 从他的座位往前看的教室：写着物理题的黑板、左边一排窗、斜照进来的太阳、前两排同学的背影。
 * 中间空着，留给她。students 为假时同学都走了，只剩桌椅。画在人后面，要虚掉。
 */
export function classFromSeat(c, abs, students = true) {
  fillBg(
    c,
    vgrad(c, 0, H, [
      [0, "#efe6cf"],
      [0.6, "#e6dbbd"],
      [1, "#d9c9a4"],
    ]),
  );
  // 天花板和灯
  poly(
    c,
    [
      [-60, -60],
      [1140, -60],
      [1140, 160],
      [-60, 175],
    ],
    84000,
    1.2,
  );
  paint(c, "#f6f2e6", INK, 5);
  for (const [a, b] of [
    [220, 470],
    [640, 890],
  ])
    inkLine(
      c,
      [
        [a, 92],
        [b, 90],
      ],
      84001 + a,
      12,
      "#fffbe8",
    );
  // 左墙上的两扇窗，近大远小：天、窗外的树、白窗框、拢起来的窗帘
  const wins = [
    [-70, 120],
    [130, 300],
  ];
  wins.forEach(([x0, x1], i) => {
    const t0 = 180 + i * 50,
      t1 = 230 + i * 44,
      b0 = 1090 - i * 50,
      b1 = 1040 - i * 44;
    const q = [
      [x0, t0],
      [x1, t1],
      [x1, b1],
      [x0, b0],
    ];
    poly(c, q, 84010 + i, 0.8);
    paint(
      c,
      vgrad(c, t0, b0, [
        [0, "#bfe2f5"],
        [0.6, "#e6f4fa"],
        [1, "#fff6dc"],
      ]),
      INK,
      5,
    );
    c.save();
    poly(c, q, 84010 + i, 0.8);
    c.clip();
    for (let k = 0; k < 6; k++) {
      oval(
        c,
        x0 + (x1 - x0) * (0.2 + 0.15 * k),
        t0 + 120 + (k % 3) * 70,
        70,
        56,
        84020 + i * 10 + k,
        1.4,
      );
      paint(c, k % 2 ? "#8fc27a" : "#a7d18b", null);
    }
    c.fillStyle = "rgba(255,255,255,0.35)";
    c.fillRect(x0, t0, x1 - x0, b0 - t0);
    c.restore();
    inkLine(
      c,
      [
        [(x0 + x1) / 2, (t0 + t1) / 2],
        [(x0 + x1) / 2, (b0 + b1) / 2],
      ],
      84030 + i,
      7,
      "#f4f2ea",
    );
    inkLine(
      c,
      [
        [x0, t0 + (b0 - t0) * 0.42],
        [x1, t1 + (b1 - t1) * 0.42],
      ],
      84032 + i,
      7,
      "#f4f2ea",
    );
    // 拢在一边的窗帘
    blob(
      c,
      [
        [x1 - 10, t1 - 10],
        [x1 + 34, t1 - 6],
        [x1 + 26, (t1 + b1) / 2],
        [x1 + 40, b1 + 20],
        [x1 - 4, b1 + 24],
        [x1 + 6, (t1 + b1) / 2],
      ],
      84034 + i,
      1,
    );
    paint(c, "#cfe0c4", INK, 3.5);
  });
  // 黑板，粉笔写的斜面题
  rbox(c, 300, 290, 720, 460, 12, 84040, 1);
  paint(c, "#8a6844", INK, 6);
  rbox(c, 320, 310, 680, 420, 6, 84041, 0.8);
  paint(c, "#2f4a3c", INK, 4);
  const chalk = "rgba(238,242,234,0.88)";
  poly(
    c,
    [
      [380, 680],
      [660, 680],
      [380, 510],
    ],
    84042,
    0.8,
  );
  paint(c, null, chalk, 4);
  c.save();
  c.translate(520, 600);
  c.rotate(Math.atan2(170, 280));
  poly(
    c,
    [
      [-38, -56],
      [38, -56],
      [38, 0],
      [-38, 0],
    ],
    84043,
    0.8,
  );
  paint(c, null, chalk, 3.5);
  c.restore();
  const write = (words, x, y, size, room, family) =>
    text(c, words, x, y, {
      size: fit(c, words, size, room, family),
      font: family,
      fill: chalk,
    });
  write(BOARD.question, 440, 370, 40, 210, penFont(BOARD.question));
  write(BOARD.law, 860, 440, 60, 260, FONT.marker);
  write(BOARD.ask, 850, 545, 52, 270, FONT.marker);
  inkLine(
    c,
    [
      [770, 600],
      [950, 596],
    ],
    84044,
    3,
    chalk,
  );
  rbox(c, 310, 742, 700, 18, 4, 84045, 0.8);
  paint(c, "#7a5a3a", INK, 4);
  // 黑板上面的挂钟和小红旗
  oval(c, 660, 222, 40, 40, 84046, 0.8);
  paint(c, "#fbfaf4", INK, 4);
  inkLine(
    c,
    [
      [660, 222],
      [660, 196],
    ],
    84047,
    4,
    INK,
  );
  inkLine(
    c,
    [
      [660, 222],
      [680, 230],
    ],
    84048,
    4,
    INK,
  );
  poly(
    c,
    [
      [930, 200],
      [1010, 210],
      [1000, 260],
      [928, 252],
    ],
    84049,
    0.8,
  );
  paint(c, "#e8524a", INK, 3);
  // 右墙上的布告栏，钉着几张纸
  poly(
    c,
    [
      [1030, 360],
      [1140, 340],
      [1140, 780],
      [1030, 760],
    ],
    84050,
    0.8,
  );
  paint(c, "#c9a77a", INK, 4);
  for (let k = 0; k < 4; k++) {
    poly(
      c,
      [
        [1045, 380 + k * 95],
        [1110, 372 + k * 95],
        [1110, 440 + k * 95],
        [1045, 448 + k * 95],
      ],
      84051 + k,
      0.6,
    );
    paint(c, ["#fff4c8", "#d8ecff", "#ffe0e8", "#e6f6dc"][k], INK, 2.5);
  }
  // 往黑板那头收拢的地板
  poly(
    c,
    [
      [-60, 1120],
      [1140, 1110],
      [1140, 2000],
      [-60, 2000],
    ],
    84060,
    1,
  );
  paint(c, "#c8a676", INK, 5);
  for (let k = -6; k < 12; k++)
    inkLine(
      c,
      [
        [560 + (k - 3) * 40, 1115],
        [560 + (k - 3) * 240, 2000],
      ],
      84061 + k,
      2,
      "rgba(110,80,40,0.25)",
      0.5,
    );
  // 前两排的同学；放学以后只剩桌椅
  if (students) {
    backStudent(c, 230, 1000, 0.36, "#2a2220", 84100);
    backStudent(c, 850, 990, 0.34, "#3a2a20", 84110, true);
    backStudent(c, 470, 960, 0.3, "#1f1a18", 84120);
    backStudent(c, 90, 1150, 0.5, "#2c221c", 84130, true);
    backStudent(c, 990, 1140, 0.5, "#241c18", 84140);
  } else
    for (const [x, y, sc] of [
      [230, 1100, 0.36],
      [850, 1090, 0.34],
      [90, 1250, 0.5],
      [990, 1240, 0.5],
    ]) {
      c.save();
      c.translate(x, y);
      c.scale(sc, sc);
      poly(
        c,
        [
          [-210, 0],
          [210, 0],
          [230, 50],
          [-230, 50],
        ],
        84160 + x,
        0.8,
      );
      paint(c, "#c99a62", INK, 4);
      rbox(c, -150, 60, 300, 56, 12, 84170 + x, 0.8);
      paint(c, "#b98a55", INK, 4);
      c.restore();
    }
  // 从窗户斜进来的太阳：两束光、地上的窗格、飘着的灰
  lightShaft(
    c,
    [
      [0, 230],
      [300, 300],
      [1040, 1500],
      [520, 1640],
    ],
    150,
    300,
    800,
    1600,
    "255,232,180",
    0.22,
    34,
    "classA",
  );
  lightShaft(
    c,
    [
      [0, 640],
      [240, 660],
      [820, 1820],
      [420, 1900],
    ],
    120,
    660,
    640,
    1850,
    "255,232,180",
    0.14,
    30,
    "classB",
  );
  paneLight(
    c,
    [
      [260, 1180],
      [700, 1190],
      [980, 1700],
      [380, 1680],
    ],
    "255,226,170",
    0.22,
    8,
    "classPanes",
  );
  glow(c, 60, 560, 700, "rgba(255,244,210,0.35)");
  motes(c, abs, 420, 900, 380, 520, 26, 84150, "255,240,205", 0.55, 2.6);
  // 屋子最右边暗一点
  const sh = c.createLinearGradient(700, 0, 1140, 0);
  sh.addColorStop(0, "rgba(90,70,40,0)");
  sh.addColorStop(1, "rgba(90,70,40,0.16)");
  c.fillStyle = sh;
  c.fillRect(700, 0, 440, H);
}

/** 她的椅背，画在她背后。(x, y) 是最上面那根横木的中间；whole 为真时后腿一直画到地上，平时他的课桌挡着 */
function chairBack(c, x, y, s, whole) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  for (const px of [-150, 150]) {
    rbox(c, px - 14, 0, 28, whole ? 490 : 220, 8, 84200 + px, 0.6);
    paint(c, "#a67a48", INK, 4);
  }
  rbox(c, -175, -10, 350, 74, 16, 84203, 0.8);
  paint(
    c,
    vgrad(c, -10, 64, [
      [0, "#c99a62"],
      [1, "#a67a48"],
    ]),
    INK,
    5,
  );
  inkLine(
    c,
    [
      [-150, 8],
      [150, 4],
    ],
    84204,
    3,
    "rgba(255,236,200,0.5)",
  );
  inkLine(
    c,
    [
      [-140, 40],
      [120, 44],
    ],
    84205,
    2,
    "rgba(110,70,30,0.35)",
  );
  c.restore();
}

/** 从背后看，椅子的两条前腿、她垂在椅子前面的小腿，和椅面。她被挪开以后才看得见。x、y、s 和 drawKid 一样 */
function chairSeat(c, x, y, s) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  for (const px of [-124, 124]) {
    rbox(c, px - 11, 500, 22, 210, 7, 84210 + px, 0.6);
    paint(c, "#8f683c", INK, 4);
  }
  for (const side of [-1, 1]) leg(c, [side * 48, 480], [side * 52, 716], true, 3540 + side * 4);
  rbox(c, -160, 486, 320, 40, 12, 84213, 0.8);
  paint(c, "#b98a55", INK, 4.5);
  c.restore();
}
