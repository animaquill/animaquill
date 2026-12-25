// 她和男朋友在咖啡馆的合照。她发的动态、他手机上放大的、她房间墙上挂的，都是这一张。
import { cafeBack } from "./cafe.js";
import {
  blob,
  blurred,
  easeInOut,
  glow,
  hash,
  inkLine,
  lerp2,
  litFigure,
  onScreen,
  oval,
  paint,
  poly,
  tubePts,
  vgrad,
} from "./draw.js";
import { coffee } from "./her-bedroom.js";
import { drawHand, drawKid } from "./kid.js";
import { INK } from "./look.js";
import { phase } from "./math.js";
import { carried, through } from "./stage.js";

/** 照片按这么宽、这么高画，再放进要放的框里 */
const PHOTO = [600, 800];

/** 照片里她的头在这里 */
const HER_AT = [216, 376];

/** 照片里她有多大，单位和 drawKid 一样 */
const HER_SIZE = 0.82;

/** 照片里他的头在这里 */
const HIM_AT = [403, 336];

/** 照片里他有多大 */
const HIM_SIZE = 0.9;

/** 她的脸在照片的哪里，横竖都按 0 到 1 算：把照片放大到她的脸时用 */
export const HER_FACE = [HER_AT[0] / PHOTO[0], HER_AT[1] / PHOTO[1]];

/** 桌子挡在他们前面，手柄的框到这里为止（到头的中心下面多远，单位和 drawKid 一样） */
const TO_TABLE = 420;

/** 他搂着她，手搭在她肩上的这里 */
const HAND_ON_HER = [132, 531];

/** 没有给能拖的人时，用它在原地画 */
export const still = Object.assign((c, at, s, draw) => draw(c), {
  moved: () => false,
  middle: (at) => at,
  mood: (pose) => pose,
});

/** 他们背后：虚着的咖啡馆、一串小灯、沙发。shadow 是沙发上有没有他们的影子 */
function backdrop(c, shadow) {
  blurred(
    c,
    onScreen(c, 1.4),
    (b) => {
      b.save();
      b.scale(600 / 1080, 600 / 1080);
      cafeBack(b, 1.6);
      b.restore();
    },
    "cafe-photo-back",
  );
  glow(c, 424, 216, 350, "rgba(250,183,104,0.18)");
  // 头顶上一串小灯
  const wire = [];
  for (let i = 0; i <= 15; i++) wire.push([-30 + i * 45, 78 + Math.sin((i / 15) * Math.PI) * 36]);
  inkLine(c, wire, 86000, 1.8, "#483b37", 0.3);
  for (let i = 0; i < 8; i++) {
    const x = 15 + i * 82,
      y = 84 + Math.sin(((x + 30) / 675) * Math.PI) * 36;
    inkLine(
      c,
      [
        [x, y],
        [x, y + 11],
      ],
      86010 + i,
      1.8,
      "#423632",
      0.2,
    );
    glow(c, x, y + 16, 31, "rgba(255,221,160,0.45)");
    oval(c, x, y + 16, 3.5, 5, 86020 + i, 0.2);
    paint(c, "#ffe7bd", "#bd9962", 1);
  }
  // 沙发的靠背
  blob(
    c,
    [
      [18, 510],
      [574, 507],
      [602, 545],
      [609, 750],
      [-8, 755],
      [-8, 550],
    ],
    86040,
    0.7,
  );
  paint(
    c,
    vgrad(c, 510, 750, [
      [0, "#94634f"],
      [1, "#704435"],
    ]),
    "#3c302e",
    4,
  );
  for (let x = 50; x < 600; x += 75)
    inkLine(
      c,
      [
        [x, 521],
        [x + 2, 742],
      ],
      86050 + x,
      1.6,
      "rgba(224,166,123,0.2)",
      0.3,
    );
  inkLine(
    c,
    [
      [17, 524],
      [568, 522],
    ],
    86061,
    2.8,
    "rgba(244,193,146,0.32)",
    0.4,
  );
  if (!shadow) return;
  oval(c, 312, 694, 218, 54, 86062, 0.6);
  paint(c, "rgba(38,26,28,0.35)", null);
}

/** 他们前面的桌子：餐巾、两杯咖啡、一把勺子 */
function table(c) {
  poly(
    c,
    [
      [-30, 727],
      [630, 716],
      [654, 810],
      [-38, 814],
    ],
    86200,
    0.7,
  );
  paint(
    c,
    vgrad(c, 716, 815, [
      [0, "#b98a62"],
      [1, "#8c6148"],
    ]),
    "#48372f",
    4,
  );
  inkLine(
    c,
    [
      [-15, 737],
      [611, 727],
    ],
    86201,
    2.4,
    "rgba(240,194,142,0.5)",
    0.4,
  );
  for (let i = 0; i < 4; i++)
    inkLine(
      c,
      [
        [-20, 753 + i * 18],
        [208, 749 + i * 18],
        [628, 741 + i * 18],
      ],
      86210 + i,
      1.2,
      "rgba(70,43,29,0.24)",
      0.5,
    );
  // 餐巾和两杯咖啡
  poly(
    c,
    [
      [313, 748],
      [420, 741],
      [429, 791],
      [319, 795],
    ],
    86220,
    0.4,
  );
  paint(c, "#d9c9ab", "#8a7159", 1.5);
  inkLine(
    c,
    [
      [322, 757],
      [411, 749],
      [419, 784],
    ],
    86221,
    1.1,
    "rgba(255,245,222,0.6)",
    0.3,
  );
  coffee(c, 158, 738, 0.62, "#ede0c7");
  coffee(c, 421, 742, 0.6, "#9fbab0");
  // 奶泡和勺子
  oval(c, 158, 723, 15, 6, 86230, 0.1);
  paint(c, "#d0aa81", null);
  inkLine(
    c,
    [
      [149, 722],
      [158, 725],
      [165, 721],
    ],
    86231,
    1.8,
    "#f5e5bc",
    0.15,
  );
  inkLine(
    c,
    [
      [479, 750],
      [507, 766],
    ],
    86232,
    3.2,
    "#bcbbb1",
    0.15,
  );
  oval(c, 510, 768, 7, 4, 86233, 0.2, 0.45);
  paint(c, "#dfd5c1", "#8e887e", 1.4);
}

/** 站起来看得见的下半身：裤子和鞋。单位和 drawKid 一样，0, 0 是头的中心 */
function legs(c, [x, y], s, trousers, seed) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  for (const side of [-1, 1]) {
    const leg = [
      [48 * side, 425],
      [54 * side, 600],
      [58 * side, 772],
    ];
    oval(c, 68 * side, 792, 44, 24, seed + 5 + side, 0.8);
    paint(c, "#e9e4da", INK, 5);
    blob(c, tubePts(leg, [84, 74, 64]), seed + side, 1.2);
    paint(c, trousers, INK, 5.5);
  }
  c.restore();
}

/** 他搂着她的那边肩膀，单位和 drawKid 一样，0, 0 是他的头 */
const HIS_SHOULDER = [-100, 192];

/** 搂着她时胳膊肘在这里 */
const HIS_ELBOW = [-198, 160];

/** 他的胳膊最远伸这么长 */
const HIS_REACH = 280;

/** 不搂着她时，胳膊垂在身边 */
const ARM_DOWN = { hand: [-116, 407], elbow: [-132, 298] };

/** 照片上的一点，换成他的单位（和 drawKid 一样，0, 0 是他的头） */
const fromHim = ([x, y]) => [(x - HIM_AT[0]) / HIM_SIZE, (y - HIM_AT[1]) / HIM_SIZE];

/**
 * 他搂着她的那条胳膊：她的肩膀 onHer 挪到哪里，手就跟到哪里，够不着了慢慢垂下来。view 是照片的坐标系，now 是他挪过
 * 以后的。返回手 hand、胳膊肘 elbow（单位和 drawKid 一样）；holds 是手真的搭在她肩上，turn 是这时手转了多少。
 */
function hug(onHer, view, now) {
  const p = now.inverse().multiply(view).transformPoint({ x: onHer[0], y: onHer[1] });
  const fromShoulder = ([x, y]) => [x - HIS_SHOULDER[0], y - HIS_SHOULDER[1]];
  const [ax, ay] = fromShoulder(fromHim(HAND_ON_HER)),
    [bx, by] = fromShoulder(fromHim([p.x, p.y])),
    [ex, ey] = fromShoulder(HIS_ELBOW);
  const far = Math.max(1, Math.hypot(bx, by));
  // 太远、太近、跑到他另一边，都搂不住
  const drop = easeInOut(
    Math.max(phase(far, HIS_REACH, 420), 1 - phase(far, 50, 110), phase(bx, -60, 40)),
  );
  // 整条胳膊跟着手转、跟着伸长
  const stretch = Math.min(1, HIS_REACH / far) / (ax * ax + ay * ay);
  const cos = (ax * bx + ay * by) * stretch,
    sin = (ax * by - ay * bx) * stretch;
  const reached = ([x, y]) => [
    HIS_SHOULDER[0] + x * cos - y * sin,
    HIS_SHOULDER[1] + x * sin + y * cos,
  ];
  return {
    hand: lerp2(reached([ax, ay]), ARM_DOWN.hand, drop),
    elbow: lerp2(reached([ex, ey]), ARM_DOWN.elbow, drop),
    holds: drop === 0,
    turn: Math.atan2(sin, cos),
  };
}

/** 他们俩：她笑得很开心，他从后面搂着她的肩。down 是手柄的框到头的中心下面多远 */
function pair(c, her, him, down) {
  const apart = her.moved() || him.moved();
  // 她挪开以后，肩膀在照片的哪里
  const onHer = carried(c, her, her.middle(HER_AT, HER_SIZE, down), HAND_ON_HER);
  const view = c.getTransform();
  const holding = { hand: fromHim(HAND_ON_HER), elbow: HIS_ELBOW, holds: true, turn: 0 };
  him(
    c,
    HIM_AT,
    HIM_SIZE,
    (k) => {
      if (him.moved()) legs(k, HIM_AT, HIM_SIZE, "#3a3940", 86160);
      const arm = apart ? hug(onHer, view, k.getTransform()) : holding;
      drawKid(
        k,
        ...HIM_AT,
        HIM_SIZE,
        him.mood({
          who: "boy",
          outfit: "hoodie",
          hair: "mop",
          body: "bust",
          eyes: "happy",
          mouth: "smile",
          blush: 0.3,
          turn: -0.16,
          tilt: -0.05,
          headX: 0,
          headY: 0,
          arms: "custom",
          // 搭在她肩上的手，等她画完再画
          handL: arm.hand,
          elbowL: arm.elbow,
          shapeL: arm.holds ? "hidden" : "relax",
          handR: [116, 407],
          elbowR: [132, 298],
          shapeR: "relax",
          seed: 86100,
        }),
      );
    },
    down,
  );
  her(
    c,
    HER_AT,
    HER_SIZE,
    (k) => {
      if (her.moved()) legs(k, HER_AT, HER_SIZE, "#2f3d5c", 86170);
      drawKid(
        k,
        ...HER_AT,
        HER_SIZE,
        her.mood({
          who: "girl",
          outfit: "cardigan",
          body: "bust",
          eyes: "happy",
          mouth: "laugh",
          tilt: 0.09,
          blush: 0.48,
          arms: "custom",
          handL: [-98, 405],
          elbowL: [-124, 300],
          handR: [97, 398],
          elbowR: [117, 304],
          shapeL: "relax",
          shapeR: "relax",
          seed: 86120,
        }),
      );
    },
    down,
  );
  him(
    c,
    HIM_AT,
    HIM_SIZE,
    (k) => {
      const arm = apart ? hug(onHer, view, k.getTransform()) : holding;
      if (!arm.holds) return;
      const [x, y] = apart
        ? [HIM_AT[0] + arm.hand[0] * HIM_SIZE, HIM_AT[1] + arm.hand[1] * HIM_SIZE]
        : HAND_ON_HER;
      drawHand(k, x, y, 0.58, 1.18 + arm.turn, "relax", true, 86140);
    },
    down,
  );
  her(c, HER_AT, HER_SIZE, knit, down);
}

/** 她开衫肩上的褶子和织纹 */
function knit(c) {
  inkLine(
    c,
    [
      [142, 549],
      [161, 557],
      [174, 553],
    ],
    86141,
    1.8,
    "rgba(112,83,59,0.36)",
    0.25,
  );
  for (let i = 0; i < 14; i++) {
    const x = HER_AT[0] - 42 + hash(i * 5.3) * 83,
      y = HER_AT[1] + 192 + hash(i * 7.1) * 112;
    inkLine(
      c,
      [
        [x - 1, y],
        [x + 1, y + 3],
      ],
      86150 + i,
      0.8,
      "rgba(159,127,90,0.17)",
      0.1,
    );
  }
}

/**
 * 把合照画进左上角在 x, y、宽 w 高 h 的框里，框的比例不一样就裁掉多出来的。her、him 是场景里建的 person，给了就能
 * 单独拖她和他、换表情；不给就在原地画。镜头里只看得见他们的头时，down 写 170，手柄的框只套住头。
 */
export function cafeCouplePhoto(c, x, y, w, h, { her = still, him = still, down = TO_TABLE } = {}) {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  through(c, [x, y, x + w, y + h], () => cafePhoto(c, [x, y, w, h], her, him, down));
  c.restore();
}

/** 合照里的东西，画在 [左, 上, 宽, 高] 这个框里 */
function cafePhoto(c, [x, y, w, h], her, him, down) {
  const scale = Math.max(w / PHOTO[0], h / PHOTO[1]);
  c.translate(x + (w - PHOTO[0] * scale) / 2, y + (h - PHOTO[1] * scale) / 2);
  c.scale(scale, scale);
  backdrop(c, !(her.moved() && him.moved()));
  litFigure(c, (p) => pair(p, her, him, down), {
    shade: 0.09,
    shadeCol: "rgb(61,39,34)",
    lights: [
      { x: 433, y: 212, r: 510, rgb: "255,213,156", a: 0.2 },
      { x: 76, y: 288, r: 280, rgb: "151,190,209", a: 0.06 },
    ],
    rim: { ux: 0.6, uy: -1, rgb: "255,210,147", a: 0.25, width: 4 },
  });
  table(c);
  const shade = c.createRadialGradient(305, 390, 165, 305, 410, 520);
  shade.addColorStop(0, "rgba(54,28,16,0)");
  shade.addColorStop(1, "rgba(30,21,25,0.28)");
  c.fillStyle = shade;
  c.fillRect(0, 0, ...PHOTO);
}
