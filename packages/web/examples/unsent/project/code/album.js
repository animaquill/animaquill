// 她相册里的照片：窗边的草莓牛奶、和朋友在奶茶店的自拍、楼顶的蓝天。自拍也是她朋友圈发的那张。
// 照片都按 600 × 860 画，再放进手机里的框。
import { standingLegs } from "./class.js";
import {
  blob,
  blurred,
  fit,
  fitLines,
  glow,
  inkLine,
  lightShaft,
  litFigure,
  onScreen,
  oval,
  paint,
  poly,
  rbox,
  ROW,
  rr,
  text,
  vgrad,
} from "./draw.js";
import { drawKid } from "./kid.js";
import { HER, INK, penFont } from "./look.js";
import { CAST, drawPerson } from "./people.js";
import { strawberryMilk } from "./props.js";
import { through } from "./stage.js";

/** 照片的宽和高 */
const PHOTO_W = 600;

const PHOTO_H = 860;

/** 自拍里她的脸在照片的哪里 */
export const SELFIE_FACE = [300, 420];

/** 她平时只露出上半身；挪开以后，桌子挡不住了，裙子和腿也画出来。 */
function drawHer(c, she, x, y, s, pose) {
  if (she.moved()) standingLegs(c, x, y, s, true);
  drawKid(c, x, y, s, pose);
}

/** 没有交给场景去拖的人和东西，照原样画。用法和 person、actor 一样。 */
const still = Object.assign((c, at, size, draw) => draw(c), {
  mood: (pose) => pose,
  moved: () => false,
});

/** 把一张照片铺满 x, y, w, h 的框，多出来的裁掉。draw 画照片，fx、fy 是裁的时候留住照片的哪里，0 到 1。 */
export function fitPhoto(c, x, y, w, h, draw, fx = 0.5, fy = 0.5) {
  const s = Math.max(w / PHOTO_W, h / PHOTO_H);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  through(c, [x, y, x + w, y + h], () => {
    c.translate(x + (w - PHOTO_W * s) * fx, y + (h - PHOTO_H * s) * fy);
    c.scale(s, s);
    draw(c);
  });
  c.restore();
}

/** 照片铺满 x, y, w, h 的框以后，照片上的 px, py 落在哪里 */
export function photoPoint(x, y, w, h, px, py, fx = 0.5, fy = 0.5) {
  const s = Math.max(w / PHOTO_W, h / PHOTO_H);
  return [x + (w - PHOTO_W * s) * fx + px * s, y + (h - PHOTO_H * s) * fy + py * s];
}

/** 比着“耶”的一只手，拳头的中心在 x, y。rot 是手指往哪边歪，0 朝上。 */
function vSign(c, x, y, s, rot, skin) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(s, s);
  for (const [dx, a] of [
    [-9, -0.2],
    [9, 0.18],
  ]) {
    c.save();
    c.translate(dx, -18);
    c.rotate(a);
    rr(c, -8, -46, 16, 50, 8);
    paint(c, skin, INK, 4);
    c.restore();
  }
  oval(c, 0, 0, 26, 24, 4500, 0.5);
  paint(c, skin, INK, 4);
  inkLine(
    c,
    [
      [-14, 6],
      [12, 4],
    ],
    4501,
    2.4,
    "rgba(150,100,60,0.45)",
  );
  c.restore();
}

/** 握着牛奶盒的手指，后面四个数和画那盒牛奶的一样，画完牛奶再画。 */
function cartonGrip(c, x, y, s, rot) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(s, s);
  oval(c, -60, 74, 16, 22, 4510, 0.4);
  paint(c, HER.skin, INK, 4 / s);
  for (let j = 0; j < 4; j++) {
    rr(c, -6 + j * 3, 32 + j * 26, 72 - j * 6, 24, 12);
    paint(c, HER.skin, INK, 4 / s);
  }
  c.restore();
}

/** 天上的一朵云，s 是大小。 */
function cloud(c, x, y, s) {
  c.fillStyle = "rgba(255,255,255,0.95)";
  for (const [dx, dy, r] of [
    [-60, 10, 34],
    [-22, -12, 44],
    [26, -4, 38],
    [62, 12, 28],
    [0, 18, 40],
  ]) {
    c.beginPath();
    c.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2);
    c.fill();
  }
}

/** 第一张：教室靠窗的座位，太阳照进来，她闭着眼把草莓牛奶贴在脸边笑。牛奶在她手里，跟着她。 */
function milkPhoto(c, she) {
  blurred(
    c,
    onScreen(c, 2),
    (b) => {
      b.fillStyle = vgrad(b, 0, PHOTO_H, [
        [0, "#f3ead6"],
        [1, "#e6d6b6"],
      ]);
      b.fillRect(0, 0, PHOTO_W, PHOTO_H);
      // 窗：天、树、白窗框
      b.save();
      b.beginPath();
      b.rect(-10, 70, 470, 560);
      b.clip();
      b.fillStyle = vgrad(b, 70, 630, [
        [0, "#9fd2f2"],
        [0.7, "#e8f5fb"],
        [1, "#fff4d8"],
      ]);
      b.fillRect(-10, 70, 470, 560);
      cloud(b, 330, 170, 0.9);
      for (let k = 0; k < 9; k++) {
        oval(
          b,
          40 + (k % 5) * 90,
          330 + Math.floor(k / 5) * 110 + (k % 2) * 30,
          90,
          70,
          4520 + k,
          1.4,
        );
        paint(b, k % 2 ? "#86bf6e" : "#a2d184", null);
      }
      b.restore();
      for (const x of [-10, 225, 460])
        inkLine(
          b,
          [
            [x, 66],
            [x, 634],
          ],
          4530 + x,
          14,
          "#f8f5ec",
          0.4,
        );
      inkLine(
        b,
        [
          [-10, 330],
          [460, 330],
        ],
        4535,
        12,
        "#f8f5ec",
        0.4,
      );
      inkLine(
        b,
        [
          [-10, 636],
          [470, 636],
        ],
        4536,
        22,
        "#d8ccb2",
        0.4,
      );
      // 右边拢起来的窗帘
      blob(
        b,
        [
          [460, 40],
          [560, 40],
          [540, 330],
          [590, 700],
          [470, 710],
          [490, 330],
        ],
        4537,
        1,
      );
      paint(b, "#cfe2c3", "rgba(60,80,60,0.5)", 3);
      for (let k = 0; k < 3; k++)
        inkLine(
          b,
          [
            [480 + k * 25, 60],
            [500 + k * 20, 350],
            [490 + k * 30, 690],
          ],
          4538 + k,
          3,
          "rgba(80,110,80,0.25)",
        );
    },
    "photoMilkBack",
  );
  // 从窗户照进来的太阳
  lightShaft(
    c,
    [
      [0, 80],
      [300, 80],
      [520, 860],
      [120, 860],
    ],
    120,
    120,
    330,
    860,
    "255,236,190",
    0.22,
    20,
    "photoMilkSun",
  );
  glow(c, 140, 260, 420, "rgba(255,240,200,0.35)");
  const gx = 270,
    gy = 420,
    gs = 1.2;
  const milk = [gx + 150 * gs, gy + 112 * gs];
  she(c, [gx, gy], gs, (h) => {
    const pose = she.mood({
      who: "girl",
      outfit: "cardigan",
      body: "bust",
      eyes: "happy",
      mouth: "smile",
      blush: 0.75,
      tilt: 0.14,
      handR: [(milk[0] + 30 - gx) / gs, (milk[1] + 95 - gy) / gs],
      bendR: -1,
      shapeR: "hidden",
      handL: [-104, 430],
      shapeL: "hidden",
    });
    litFigure(h, (k) => drawHer(k, she, gx, gy, gs, pose), {
      shade: 0.08,
      shadeCol: "rgb(90,60,40)",
      lights: [{ x: 120, y: 260, r: 520, rgb: "255,232,190", a: 0.22 }],
      rim: { ux: -1, uy: -0.4, rgb: "255,240,205", a: 0.55, width: 5 },
    });
    strawberryMilk(h, milk[0], milk[1], 0.95, 0.16, 4540);
    cartonGrip(h, milk[0], milk[1], 0.95, 0.16);
  });
  // 前面的课桌：本子和红笔
  poly(
    c,
    [
      [-20, 740],
      [620, 730],
      [640, 880],
      [-40, 880],
    ],
    4541,
    0.8,
  );
  paint(
    c,
    vgrad(c, 730, 880, [
      [0, "#ddb074"],
      [1, "#b98a52"],
    ]),
    INK,
    5,
  );
  inkLine(
    c,
    [
      [-20, 744],
      [620, 734],
    ],
    4542,
    4,
    "rgba(255,240,205,0.6)",
  );
  poly(
    c,
    [
      [60, 770],
      [270, 760],
      [282, 880],
      [50, 880],
    ],
    4543,
    0.6,
  );
  paint(c, "#fbfaf2", INK, 4);
  for (let k = 0; k < 3; k++)
    inkLine(
      c,
      [
        [70, 800 + k * 26],
        [264, 792 + k * 26],
      ],
      4544 + k,
      1.6,
      "rgba(90,120,170,0.35)",
    );
  inkLine(
    c,
    [
      [330, 800],
      [470, 770],
    ],
    4548,
    8,
    "#e8524a",
  );
  // 照片四边暗一点
  const v = c.createRadialGradient(300, 430, 260, 300, 430, 620);
  v.addColorStop(0, "rgba(80,50,30,0)");
  v.addColorStop(1, "rgba(80,50,30,0.22)");
  c.fillStyle = v;
  c.fillRect(0, 0, PHOTO_W, PHOTO_H);
}

/** 桌上的一杯奶茶，x 是杯子的中间。color 是奶茶的颜色，straw 是吸管的颜色。 */
function milkTea(c, x, color, straw) {
  rbox(c, x - 34, 650, 68, 100, 10, 4593 + x, 0.4);
  paint(c, "rgba(255,255,255,0.35)", INK, 4);
  rbox(c, x - 30, 676, 60, 70, 8, 4594 + x, 0.3);
  paint(c, color, null);
  const line = [
    [x + 8, 652],
    [x + 16, 600],
  ];
  inkLine(c, line, 4595 + x, 6, INK);
  inkLine(c, line, 4596 + x, 3, straw);
}

/** 桌上三杯奶茶，从左到右：放在哪里、奶茶和吸管的颜色。中间那杯草莓的是她的。 */
const TEAS = [
  [150, "#e8c99a", "#5d8fc9"],
  [300, "#f7b6c8", "#ff6f8f"],
  [450, "#d8b48a", "#5d8fc9"],
];

/**
 * 第二张：晚上在奶茶店，三个人头挨着头自拍。小美在左边举着手机（胳膊伸出左下角），她在中间，小琪在右边。
 * 能拖的由场景建好传进来，没传的照原样画：she 是她，mei、qi 是两个朋友，teas 是三杯奶茶（和 TEAS 一样的次序）。
 * sign 是店里霓虹灯的字。
 */
export function selfiePhoto(
  c,
  { she = still, mei = still, qi = still, teas = [still, still, still], sign = "甜甜奶茶" } = {},
) {
  blurred(
    c,
    onScreen(c, 2.2),
    (b) => {
      b.fillStyle = vgrad(b, 0, PHOTO_H, [
        [0, "#5a3b3c"],
        [0.5, "#7b4f45"],
        [1, "#4a3236"],
      ]);
      b.fillRect(0, 0, PHOTO_W, PHOTO_H);
      // 右边架子上的杯子和罐子，左边的菜单板
      for (const y of [210, 330]) {
        inkLine(
          b,
          [
            [380, y],
            [620, y],
          ],
          4550 + y,
          10,
          "#3a2622",
          0.3,
        );
        for (let k = 0; k < 4; k++) {
          rbox(b, 396 + k * 52, y - 54, 36, 50, 8, 4555 + y + k, 0.3);
          paint(b, ["#f2b8c6", "#f7e1b5", "#bfe0d4", "#f2b8c6"][k], "#3a2622", 2);
        }
      }
      rbox(b, 30, 120, 210, 250, 12, 4570, 0.5);
      paint(b, "#2e2a2c", "#1e1a1c", 6);
      for (let k = 0; k < 5; k++)
        inkLine(
          b,
          [
            [56, 170 + k * 40],
            [150 + (k % 3) * 20, 168 + k * 40],
          ],
          4571 + k,
          4,
          "rgba(255,240,220,0.6)",
        );
      // 店名的霓虹灯，右边不碰到右上角的“2/4”。字多了往左占到墙边，再折行，下面不碰到架子上的杯子
      b.save();
      b.shadowColor = "rgba(255,110,160,0.9)";
      b.shadowBlur = 24;
      const font = penFont(sign);
      const long = fit(b, sign, 54, 330, font) < 40;
      const middle = long ? 245 : 300;
      const { size, rows } = fitLines(b, sign, 54, [long ? 440 : 330, 72], font);
      rows.forEach((row, i) =>
        text(b, row, middle, 90 + i * ROW * size, { size, font, fill: "#ffd0e0" }),
      );
      b.restore();
      // 一串小灯
      for (let k = 0; k < 9; k++) {
        const x = 20 + k * 72,
          y = 34 + Math.sin(k * 0.8) * 10;
        glow(b, x, y, 40, "rgba(255,214,150,0.55)");
        oval(b, x, y, 5, 7, 4580 + k, 0.2);
        paint(b, "#ffe7bd", null);
      }
    },
    "photoSelfieBack",
  );
  glow(c, 300, 140, 520, "rgba(255,200,140,0.3)");
  glow(c, 300, 60, 260, "rgba(255,120,170,0.18)");
  const [fx, fy] = SELFIE_FACE;
  const warm = {
    shade: 0.06,
    shadeCol: "rgb(70,40,40)",
    lights: [{ x: 300, y: 120, r: 560, rgb: "255,210,160", a: 0.2 }],
    rim: { ux: 0.2, uy: -1, rgb: "255,190,210", a: 0.45, width: 5 },
  };
  const meiPose = mei.mood({
    ...CAST.mei,
    face: "laugh",
    body: mei.moved() ? "full" : "bust",
    arms: "down",
    tilt: 0.18,
  });
  const qiPose = qi.mood({
    ...CAST.qi,
    face: "smile",
    body: qi.moved() ? "full" : "bust",
    arms: "down",
    tilt: -0.16,
  });
  const herPose = she.mood({
    who: "girl",
    outfit: "cardigan",
    body: "bust",
    eyes: "happy",
    mouth: "grin",
    blush: 0.6,
    handL: [-150, 190],
    bendL: 1,
    shapeL: "hidden",
    handR: [100, 430],
    shapeR: "hidden",
  });
  const asMei = (k, draw) => mei(k, [96, 400], 0.9, draw);
  const asQi = (k, draw) => qi(k, [506, 410], 0.88, draw);
  const asHer = (k, draw) => she(k, [fx, fy], 0.98, draw);
  // 三个人一起打光，挨着的地方才没有光边
  litFigure(
    c,
    (k) => {
      asMei(k, (d) => drawPerson(d, 96, 400, 0.9, meiPose));
      asQi(k, (d) => drawPerson(d, 506, 410, 0.88, qiPose));
      asHer(k, (d) => drawHer(d, she, fx, fy, 0.98, herPose));
    },
    warm,
  );
  // 小美举着手机的胳膊
  asMei(c, (d) => {
    blob(
      d,
      [
        [-60, 900],
        [40, 610],
        [110, 600],
        [60, 900],
      ],
      4590,
      1,
    );
    paint(d, CAST.mei.top, INK, 5);
  });
  asHer(c, (d) => vSign(d, fx - 150 * 0.98, fy + 170 * 0.98, 1.05, -0.2, HER.skin));
  asQi(c, (d) => vSign(d, 588, 500, 1.0, 0.3, CAST.qi.skin));
  // 前面的桌子
  poly(
    c,
    [
      [-20, 730],
      [620, 722],
      [640, 880],
      [-40, 880],
    ],
    4591,
    0.8,
  );
  paint(
    c,
    vgrad(c, 722, 880, [
      [0, "#c9946a"],
      [1, "#8c6148"],
    ]),
    INK,
    5,
  );
  inkLine(
    c,
    [
      [-20, 734],
      [620, 726],
    ],
    4592,
    4,
    "rgba(255,220,180,0.55)",
  );
  TEAS.forEach(([x, color, straw], i) =>
    teas[i](c, [x, 675], [80, 165], (d) => milkTea(d, x, color, straw)),
  );
  const v = c.createRadialGradient(300, 420, 260, 300, 420, 640);
  v.addColorStop(0, "rgba(40,20,20,0)");
  v.addColorStop(1, "rgba(40,20,20,0.3)");
  c.fillStyle = v;
  c.fillRect(0, 0, PHOTO_W, PHOTO_H);
}

/** 第三张：蓝天底下的楼顶，她靠着栏杆，偏过头看远处。身后的操场和教学楼很小，虚着。 */
function roofPhoto(c, she) {
  blurred(
    c,
    onScreen(c, 2),
    (b) => {
      b.fillStyle = vgrad(b, 0, PHOTO_H, [
        [0, "#5fb0ea"],
        [0.6, "#a9dcf7"],
        [1, "#e7f6fb"],
      ]);
      b.fillRect(0, 0, PHOTO_W, PHOTO_H);
      cloud(b, 150, 170, 1.6);
      cloud(b, 470, 120, 1.1);
      cloud(b, 520, 330, 0.8);
      // 楼下：草地、红色的跑道、一排树，右边是教学楼
      b.fillStyle = "#8fc27a";
      b.fillRect(0, 550, PHOTO_W, PHOTO_H - 550);
      b.fillStyle = "#d1745a";
      b.fillRect(0, 630, PHOTO_W, 75);
      for (let k = 0; k < 8; k++) {
        oval(b, 20 + k * 80, 560 + (k % 2) * 14, 48, 34, 4602 + k, 1.2);
        paint(b, k % 2 ? "#5f9c58" : "#73b066", null);
      }
      rbox(b, 380, 470, 230, 110, 4, 4610, 0.5);
      paint(b, "#efe7d6", "rgba(80,80,90,0.5)", 3);
      for (let k = 0; k < 6; k++) {
        rbox(b, 394 + k * 36, 492, 24, 20, 2, 4611 + k, 0.2);
        paint(b, "#9cc6e6", null);
      }
    },
    "photoRoofBack",
  );
  glow(c, 560, 60, 380, "rgba(255,250,220,0.6)");
  const at = [300, 420],
    s = 1.18;
  she(c, at, s, (h) => {
    const pose = she.mood({
      who: "girl",
      outfit: "cardigan",
      body: "bust",
      eyes: "open",
      look: [-0.75, -0.1],
      mouth: "smile",
      blush: 0.4,
      turn: -0.45,
      tilt: 0.05,
    });
    litFigure(h, (k) => drawHer(k, she, ...at, s, pose), {
      shade: 0.05,
      shadeCol: "rgb(40,60,90)",
      lights: [{ x: 560, y: 60, r: 600, rgb: "255,248,225", a: 0.18 }],
      rim: { ux: 0.8, uy: -0.6, rgb: "255,250,230", a: 0.6, width: 5 },
    });
  });
  // 她身前的矮墙，上沿一道绿栏杆
  const top = 738;
  const wall = [
    [-20, top + 12],
    [620, top],
    [620, 880],
    [-20, 880],
  ];
  poly(c, wall, 4620, 0.6);
  const concrete = vgrad(c, top, 880, [
    [0, "#e6e0d2"],
    [1, "#bdb5a4"],
  ]);
  paint(c, concrete, INK, 5);
  const across = (down, seed, width, color) => {
    const line = [
      [-20, top + down + 6],
      [620, top + down - 6],
    ];
    inkLine(c, line, seed, width, color, 0.3);
  };
  for (let k = 0; k < 3; k++) across(56 + k * 40, 4621 + k, 1.6, "rgba(120,110,95,0.25)");
  across(0, 4626, 20, INK);
  across(0, 4627, 14, "#5aa07c");
  across(-4, 4628, 3, "rgba(255,255,255,0.55)");
}

/** 她个人主页的相册，头像之前的三张，给 profileScreen 的 photos 用。cast 是 selfiePhoto 收的那些。 */
export const herAlbum = (cast) => [
  (c) => milkPhoto(c, cast.she),
  (c) => selfiePhoto(c, cast),
  (c) => roofPhoto(c, cast.she),
];
