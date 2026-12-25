// 她速写本里的一页页画：每页一个月，画的都是他。加一页、换一页的画，只改下面的 PAGES。
import { blob, filtered, inkLine, oval, paint, poly, rbox, shaded, text } from "./draw.js";
import { drawKid } from "./kid.js";
import { FONT, INK } from "./look.js";
import { markPoint } from "./marks.js";
import { phoneBack } from "./phoneui.js";
import { mapleLeaf } from "./story.js";
import { beatAt, EV } from "./timing.js";

/** 画在他旁边的几个字。 */
const HAHA = "哈";

const ZZZ = "Z";

/** 一页纸的宽高。画一页用的坐标：左上角是 0, 0。 */
export const PAGE_W = 600;

export const PAGE_H = 800;

/** 线圈本上的他只画到上半身，两手垂着，手不画。 */
const AT_REST = { body: "bust", arms: "down", shapeL: "hidden", shapeR: "hidden" };

/**
 * 她画过的每一页，翻开封面以后按这里的先后一页页翻。加一页：在 PAGES 里加一项，写上
 *   month      左上角的月份
 *   at         全片的第几秒翻到它：比前一页晚，比照片那页（EV.photoPage）早
 *   x, y, s    他的头在哪里、多大
 *   pose       他的姿势，见 drawKid
 *   behind、front  他身后、身前还画了什么，是下面的函数，没有就不写
 *   lockScreen     她手机的锁屏用这一页，只写在一页上
 */
export const PAGES = [
  {
    month: "3月",
    at: EV.twist,
    x: 340,
    y: 360,
    s: 1.0,
    pose: { ...AT_REST, eyes: "sleepy", look: [-0.85, 0], brows: "flat", mouth: "flat" },
    behind: classroomWindow,
  },
  {
    month: "4月",
    at: beatAt(66),
    x: 300,
    y: 410,
    s: 1.0,
    pose: { ...AT_REST, eyes: "shut", brows: "flat", mouth: "flat", tilt: 0.38 },
    front: snoring,
  },
  {
    month: "5月",
    at: beatAt(67),
    x: 330,
    y: 330,
    s: 0.92,
    pose: { ...AT_REST, eyes: "happy", mouth: "smile", look: [-0.3, 0.8], tilt: 0.1 },
    front: (c) => blackCat(c, 150, 600, 1.3, 9450),
  },
  {
    month: "6月",
    at: beatAt(68),
    x: 300,
    y: 390,
    s: 0.95,
    pose: { ...AT_REST, eyes: "open", look: [0, -0.5], brows: "sad", mouth: "flat" },
    behind: rain,
    front: umbrella,
  },
  {
    month: "7月",
    at: beatAt(69),
    x: 300,
    y: 370,
    s: 1.0,
    pose: { ...AT_REST, eyes: "sleepy", brows: "worried", mouth: "grin" },
    front: awkwardLaugh,
  },
  {
    month: "8月",
    at: beatAt(70),
    x: 290,
    y: 360,
    s: 1.0,
    pose: { ...AT_REST, eyes: "happy", mouth: "smile", tilt: -0.07 },
    front: popsicle,
    lockScreen: true,
  },
  {
    month: "9月",
    at: beatAt(71),
    x: 300,
    y: 360,
    s: 1.0,
    pose: {
      body: "bust",
      arms: "phone",
      shapeL: "hidden",
      shapeR: "hidden",
      eyes: "open",
      look: [0, 0.8],
      mouth: "smile",
      blush: 0.7,
      grip: (c) => phoneBack(c, 0, 320, 120, 230, 0.03),
    },
  },
];

/** 她手机的锁屏是第几页（从 0 数） */
export const LOCK_SCREEN_PAGE = Math.max(
  PAGES.findIndex(({ lockScreen }) => lockScreen),
  0,
);

/** 他身后的窗框，和玻璃上几道淡淡的反光 */
function classroomWindow(c) {
  for (const [a, b] of [
    [
      [40, 110],
      [40, 560],
    ],
    [
      [40, 110],
      [190, 110],
    ],
    [
      [190, 110],
      [190, 560],
    ],
    [
      [115, 110],
      [115, 560],
    ],
    [
      [40, 330],
      [190, 330],
    ],
  ])
    inkLine(c, [a, b], 9401 + a[0] + b[1], 3, "#555");
  for (let k = 0; k < 7; k++)
    inkLine(
      c,
      [
        [50 + k * 18, 130],
        [60 + k * 18, 300],
      ],
      9410 + k,
      1.4,
      "rgba(80,80,90,0.4)",
    );
}

/** 打瞌睡的字，越飘越小 */
function snoring(c) {
  text(c, ZZZ, 462, 236, { size: 70, font: FONT.marker, fill: "#444" });
  text(c, ZZZ, 520, 168, { size: 52, font: FONT.marker, fill: "#444" });
  text(c, ZZZ, 560, 116, { size: 36, font: FONT.marker, fill: "#444" });
}

/** 蹲着的小黑猫，x, y 是它头的中心 */
function blackCat(c, x, y, s, seed) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  inkLine(
    c,
    [
      [30, 54],
      [62, 40],
      [70, 6],
    ],
    seed,
    7,
    "#2a2a30",
    0.6,
  );
  oval(c, 0, 46, 36, 30, seed + 1, 1);
  paint(c, "#2a2a30", INK, 3);
  for (const side of [-1, 1]) {
    poly(
      c,
      [
        [side * 26, -10],
        [side * 24, -42],
        [side * 6, -24],
      ],
      seed + 2 + side,
      0.6,
    );
    paint(c, "#2a2a30", INK, 3);
  }
  oval(c, 0, 0, 30, 26, seed + 4, 1);
  paint(c, "#2a2a30", INK, 3);
  for (const side of [-1, 1]) {
    oval(c, side * 11, -2, 5, 6, seed + 5 + side, 0.3);
    paint(c, "#f4f0d0", null);
  }
  c.restore();
}

/** 铺满一页的斜雨丝 */
function rain(c) {
  for (let k = 0; k < 22; k++) {
    const x = (k * 97) % 620,
      y = 60 + ((k * 151) % 700);
    inkLine(
      c,
      [
        [x, y],
        [x - 14, y + 40],
      ],
      9430 + k,
      1.6,
      "rgba(90,100,120,0.55)",
    );
  }
}

/** 他撑的伞：伞面高过头发，伞柄从脸旁边下来，不挡脸 */
function umbrella(c) {
  inkLine(
    c,
    [
      [300, 92],
      [452, 214],
      [452, 600],
    ],
    9461,
    6,
    "#444",
    0.6,
  );
  shaded(
    c,
    () =>
      blob(
        c,
        [
          [40, 196],
          [96, 104],
          [300, 52],
          [504, 104],
          [560, 196],
          [480, 176],
          [400, 198],
          [300, 174],
          [200, 198],
          [120, 176],
        ],
        9460,
        2,
      ),
    "#7aa6c9",
    () => {
      for (const x of [120, 200, 300, 400, 480])
        inkLine(
          c,
          [
            [300, 58],
            [x, 190],
          ],
          9462 + x,
          2.4,
          "rgba(30,40,60,0.45)",
        );
    },
    INK,
    4.5,
  );
  inkLine(
    c,
    [
      [452, 600],
      [452, 628],
      [430, 640],
    ],
    9463,
    6,
    "#444",
    0.4,
  );
}

/** 尴尬地笑：头边一滴汗，两旁各一个笑声的字 */
function awkwardLaugh(c) {
  blob(
    c,
    [
      [470, 240],
      [484, 266],
      [482, 282],
      [470, 290],
      [458, 282],
      [456, 266],
    ],
    9470,
    0.6,
  );
  paint(c, "#bfe6ff", INK, 3);
  text(c, HAHA, 90, 220, { size: 44, font: FONT.cn, fill: "#666" });
  text(c, HAHA, 520, 300, { size: 40, font: FONT.cn, fill: "#666" });
}

/** 一根冰棍 */
function popsicle(c) {
  shaded(c, () => rbox(c, 404, 430, 64, 96, 28, 9480, 0.8), "#f29bb6", null, INK, 4);
  inkLine(
    c,
    [
      [436, 524],
      [436, 590],
    ],
    9481,
    9,
    "#c9a274",
  );
}

/** 第 i 页的画，这时还是彩色的 */
function drawing(c, i) {
  const { x, y, s, pose, behind, front } = PAGES[i];
  behind?.(c);
  drawKid(c, x, y, s, pose);
  front?.(c);
  // 绕着人一圈散开的铅笔短线
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    inkLine(
      c,
      [
        [x + Math.cos(a) * 250, y + Math.sin(a) * 260],
        [x + Math.cos(a + 0.12) * 262, y + Math.sin(a + 0.12) * 270],
      ],
      9490 + k * 3 + i,
      1.4,
      "rgba(90,90,100,0.35)",
    );
  }
}

/** 一张空白的纸。seed 不同，纸边抖得不同。 */
export function paper(c, seed) {
  shaded(
    c,
    () => rbox(c, 0, 0, PAGE_W, PAGE_H, 6, seed, 0.6),
    "#fbf6ea",
    () => {
      c.fillStyle = "rgba(180,160,120,0.12)";
      for (let k = 0; k < 40; k++) c.fillRect((k * 131) % PAGE_W, (k * 197) % PAGE_H, 2, 2);
      const g = c.createLinearGradient(0, 0, 0, PAGE_H);
      g.addColorStop(0, "rgba(255,255,255,0.3)");
      g.addColorStop(1, "rgba(160,130,90,0.12)");
      c.fillStyle = g;
      c.fillRect(0, 0, PAGE_W, PAGE_H);
    },
    "rgba(70,62,52,0.55)",
    2.2,
  );
}

/** 画好的第 i 页（从 0 数），坐标从纸的左上角算起 */
export function sketchPage(c, i) {
  paper(c, 9500 + i);
  // 彩色的画去掉颜色、提亮，再叠到纸上，看起来就是铅笔画的
  filtered(
    c,
    "grayscale(1) brightness(1.42) contrast(1.15)",
    (k) => drawing(k, i),
    "sketch",
    0.95,
    "multiply",
  );
  // 整页只有胎记有颜色，她画成一片小红枫叶
  const { month, x, y, s, pose } = PAGES[i];
  const [lx, ly] = markPoint(x, y, s, pose);
  mapleLeaf(c, lx, ly, 34 * s, -0.35 + (pose.tilt ?? 0), 9520 + i, 1, "#e2483f", 2.5);
  text(c, month, 50, 66, {
    size: 54,
    font: FONT.pen,
    fill: "rgba(70,70,84,0.85)",
    align: "left",
  });
}
