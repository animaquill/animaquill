// 两个主角（他和她）的画法：头、头发、五官、手、胳膊、腿和衣服，入口是最下面的 drawKid。
// 要改长相、穿着，或者加一种表情、手势、姿势时，来这里改。
import {
  blob,
  curve,
  hash,
  ik2,
  inkLine,
  lerp2,
  oval,
  paint,
  poly,
  shaded,
  tubePts,
} from "./draw.js";
import { HER, HIM, INK } from "./look.js";

// ---------------------------------------------------------------- 头的形状（坐标原点是头的中心，y 向下）
export const FACE = [
  [-60, -106],
  [-104, -74],
  [-118, -20],
  [-116, 34],
  [-104, 78],
  [-80, 106],
  [-42, 124],
  [0, 130],
  [42, 122],
  [80, 104],
  [104, 76],
  [116, 32],
  [118, -20],
  [104, -74],
  [60, -106],
  [0, -114],
];

/**
 * 他那一大团头发的外轮廓点，从左鬓角经头顶到右鬓角。
 * 一圈是不规则的小尖，右边有几绺更长、往下垂。
 */
export function mopPts() {
  const pts = [[-122, 8]];
  const N = 46;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const a = Math.PI * (0.92 + u * 1.18);
    const right = Math.cos(a) > 0;
    const rx = right ? 166 : 154,
      ry = 140;
    const outer = i % 2 === 0;
    let jag = outer ? 0.035 + hash(i * 3.7 + 2) * 0.05 : -0.012 - hash(i * 5.3 + 1) * 0.022;
    // 几处更大的发束，加上右边垂下来的长绺
    if (outer && (i === 4 || i === 10 || i === 18 || i === 30 || i === 36 || i === 40 || i === 44))
      jag += 0.06;
    let x = 6 + Math.cos(a) * rx * (1 + jag),
      y = -50 + Math.sin(a) * ry * (1 + jag);
    if (right && Math.sin(a) > -0.55) {
      const k = (Math.sin(a) + 0.55) / 0.9;
      y += (outer ? 26 : 12) * k;
      x -= (outer ? 2 : 6) * k;
    }
    pts.push([x, y]);
  }
  pts.push([150, 36], [132, 20], [122, 6]);
  return pts;
}

export const MOP = mopPts();

/** 他的刘海下沿，从右到左，发梢朝画面左边扫。 */
export const FRINGE = [
  [122, 6],
  [112, -30],
  [98, -4],
  [90, -38],
  [72, -10],
  [64, -42],
  [42, -2],
  [34, -42],
  [14, -12],
  [6, -46],
  [-18, 2],
  [-28, -40],
  [-50, -8],
  [-60, -38],
  [-82, -14],
  [-92, -36],
  [-110, -6],
  [-122, 8],
];

export const HAIR_CAP = [...MOP, ...FRINGE.slice(1, -1)];

// 头发上撒的深色短线，当质感
export const DASHES = Array.from({ length: 34 }, (_, i) => [
  -150 + hash(i * 3.17 + 1) * 310,
  -196 + hash(i * 5.31 + 2) * 170,
  -0.4 + hash(i * 7.77 + 3) * 0.8 + (hash(i * 9.1) > 0.5 ? Math.PI / 2 : 0),
]);

/** 点 (x, y) 是不是在他的发帽里面（用椭圆粗略判断），短线只画在里面。 */
export function inHairCap(x, y) {
  return ((x - 6) / 150) ** 2 + ((y + 70) / 128) ** 2 < 1 && y < -46;
}

// ---------------------------------------------------------------- 眼睛、眉毛、嘴
export const EYE_OPEN = {
  // [睁开多少, 倾斜（正数是靠鼻子的一头抬高，显得难过）]
  sleepy: [0.3, 0],
  open: [0.78, 0],
  wide: [1.08, 0],
  sad: [0.55, 1],
  tired: [0.16, 0.4],
  teary: [0.66, 1],
  angry: [0.45, -0.7],
};

/**
 * 画一只眼睛，中心在 (cx, cy)，side 是 -1（画面左边）或 1（右边）。
 * 样子看 p.eyes 和 p.look；p.who 是 "girl" 时眼睛更大、有睫毛、没有眼袋。
 */
export function eye(ctx, cx, cy, side, p, seed) {
  const st = p.eyes ?? "sleepy";
  const lw = 5;
  if (st === "shut" || st === "happy") {
    if (st === "shut") {
      // 闭着、往下垂（睡着或难过）：浅浅的 U 形，外眼角带睫毛
      inkLine(
        ctx,
        [
          [cx - 28, cy + 2],
          [cx - 6, cy + 10],
          [cx + 18, cy + 8],
          [cx + 30, cy + 2],
        ].map(([x, y]) => [cx + (x - cx) * side, y]),
        seed,
        lw,
      );
      inkLine(
        ctx,
        [
          [cx + 22 * side, cy + 6],
          [cx + 32 * side, cy + 14],
        ],
        seed + 1,
        3,
      );
      inkLine(
        ctx,
        [
          [cx + 12 * side, cy + 9],
          [cx + 18 * side, cy + 18],
        ],
        seed + 2,
        3,
      );
    } else {
      inkLine(
        ctx,
        [
          [cx - 28, cy + 10],
          [cx, cy - 8],
          [cx + 28, cy + 10],
        ],
        seed,
        lw,
      );
    }
    inkLine(
      ctx,
      [
        [cx - 20, cy + 30],
        [cx, cy + 34],
        [cx + 18, cy + 29],
      ],
      seed + 3,
      2.2,
      "#b39a84",
    );
    return;
  }
  const girl = p.who === "girl";
  const [open, slant0] = (girl ? EYE_OPEN_G : EYE_OPEN)[st] ?? EYE_OPEN.sleepy;
  const slant = slant0 * 7; // 靠鼻子一头抬高多少
  const look = p.look ?? [0, 0];
  const w = 31;
  const inner = cx - w * side, // 内眼角（靠鼻子）
    outer = cx + w * side;
  const upTop = cy - 22 * open;
  // 眼睛的开口：下眼皮和上眼皮两条曲线
  const lower = [
    [outer, cy + 4],
    [cx + 14 * side, cy + 14],
    [cx - 12 * side, cy + 15],
    [inner, cy + 4],
  ];
  const upper = [
    [inner, cy + 3 - slant * 0.3],
    [cx - 14 * side, upTop - slant * 0.9],
    [cx + 12 * side, upTop + slant * 0.4],
    [outer, cy + 3],
  ];
  const region = () => blob(ctx, [...lower, ...upper], seed, 0.7);
  ctx.save();
  region();
  ctx.fillStyle = HIM.eyeWhite;
  ctx.fill();
  ctx.clip();
  // 眼珠、瞳孔和高光
  const ir = girl ? 17.5 : st === "wide" ? 15 : 16;
  const ix = cx + look[0] * 10,
    iy = cy + 4 + look[1] * 5 + (st === "wide" ? -3 : 0);
  ctx.fillStyle = HIM.iris;
  ctx.beginPath();
  ctx.arc(ix, iy, ir, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = HIM.irisLight;
  ctx.beginPath();
  ctx.arc(ix, iy + 4, ir * 0.72, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(ix, iy, ir * 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(ix - 5, iy - 6, st === "teary" ? 6 : 4.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ix + 5, iy + 5, st === "teary" ? 3.2 : 2, 0, Math.PI * 2);
  ctx.fill();
  if (st === "teary") {
    // 下眼皮上积着的眼泪
    ctx.fillStyle = "rgba(170,220,255,0.55)";
    ctx.fillRect(cx - 40, cy + 8, 80, 12);
  }
  // 上眼皮投下的影子
  ctx.fillStyle = "rgba(120,96,70,0.22)";
  curve(
    ctx,
    upper.map(([x, y]) => [x, y + 7]),
    seed + 4,
    0.6,
  );
  ctx.lineWidth = 10;
  ctx.strokeStyle = "rgba(120,96,70,0.22)";
  ctx.stroke();
  ctx.restore();
  // 眼皮：上面的线粗，外眼角带一点睫毛；下面的线细
  curve(ctx, upper, seed + 1, 0.7);
  paint(ctx, null, INK, lw + 0.8);
  inkLine(
    ctx,
    [
      [outer - 1 * side, cy + 3],
      [outer + 8 * side, cy + 6],
    ],
    seed + 2,
    3.4,
  );
  inkLine(ctx, [lerp2(lower[0], lower[1], 0.1), lower[1], lower[2]], seed + 3, 2.4);
  // 上眼皮上方的褶子，让他看着没睡醒；一直都画，眼睛睁大时跟着往上
  inkLine(
    ctx,
    [
      [cx - 22 * side, Math.min(cy - 10, upTop - 6) - slant * 0.9],
      [cx + 2 * side, Math.min(cy - 13, upTop - 9) - slant * 0.4],
      [cx + 26 * side, cy - 6],
    ],
    seed + 5,
    2.4,
    "#b08a5e",
  );
  if (girl) {
    // 从外眼角挑出去的睫毛
    for (let k = 0; k < 2; k++) {
      const q = lerp2(upper[2], upper[3], 0.55 + k * 0.4);
      inkLine(ctx, [q, [q[0] + (7 + k * 3) * side, q[1] - 8 + k * 3]], seed + 7 + k, 3.2);
    }
    return;
  }
  // 眼袋（只有他有）
  inkLine(
    ctx,
    [
      [cx - 20 * side, cy + 26],
      [cx - 2 * side, cy + 31],
      [cx + 18 * side, cy + 26],
    ],
    seed + 6,
    2.2,
    "#b39a84",
  );
}

/**
 * 画一条眉毛，中心在 (cx, cy)，side 是 -1（画面左边）或 1（右边）。
 * 没给 p.brows 时按 p.eyes 配：难过、含泪配难过眉，睁大配抬眉，生气配怒眉。
 */
export function brow(ctx, cx, cy, side, p, seed) {
  const st =
    p.brows ??
    (p.eyes === "sad" || p.eyes === "teary"
      ? "sad"
      : p.eyes === "wide"
        ? "up"
        : p.eyes === "angry"
          ? "angry"
          : "flat");
  // 靠鼻子一头、外面一头的高低
  const [yi, yo] =
    st === "sad"
      ? [-10, 6]
      : st === "worried"
        ? [-6, 2]
        : st === "angry"
          ? [8, -8]
          : st === "up"
            ? [-12, -10]
            : [0, -2];
  const inner = [cx - 22 * side, cy + yi],
    outer = [cx + 22 * side, cy + yo];
  curve(ctx, [inner, [cx, (inner[1] + outer[1]) / 2 - 4], outer], seed, 0.8);
  ctx.lineCap = "round";
  ctx.strokeStyle = p.who === "girl" ? HER.brow : HIM.hairDark;
  ctx.lineWidth = p.who === "girl" ? 5 : 7;
  ctx.stroke();
}

/** 画嘴，样子看 p.mouth。mx 是嘴中心的横坐标，纵坐标固定在头中心下面 100。 */
export function mouth(ctx, p, seed, mx) {
  const m = p.mouth ?? "frown";
  const x = mx,
    y = 100;
  switch (m) {
    case "frown":
      inkLine(
        ctx,
        [
          [x - 15, y + 5],
          [x, y - 2],
          [x + 15, y + 5],
        ],
        seed,
        4,
      );
      break;
    case "flat":
      inkLine(
        ctx,
        [
          [x - 13, y + 1],
          [x + 13, y],
        ],
        seed,
        4,
      );
      break;
    case "wobble":
      inkLine(
        ctx,
        [
          [x - 20, y + 4],
          [x - 10, y - 2],
          [x, y + 3],
          [x + 10, y - 2],
          [x + 20, y + 4],
        ],
        seed,
        3.6,
      );
      break;
    case "bite":
      inkLine(
        ctx,
        [
          [x - 16, y + 2],
          [x, y - 1],
          [x + 16, y + 2],
        ],
        seed,
        4,
      );
      inkLine(
        ctx,
        [
          [x - 8, y + 6],
          [x, y + 9],
          [x + 8, y + 6],
        ],
        seed + 1,
        2.4,
        "#a47a5c",
      );
      break;
    case "smile":
      inkLine(
        ctx,
        [
          [x - 22, y - 4],
          [x - 8, y + 6],
          [x + 8, y + 6],
          [x + 22, y - 4],
        ],
        seed,
        4.4,
      );
      inkLine(
        ctx,
        [
          [x - 25, y - 7],
          [x - 21, y - 1],
        ],
        seed + 1,
        2.4,
      );
      inkLine(
        ctx,
        [
          [x + 25, y - 7],
          [x + 21, y - 1],
        ],
        seed + 2,
        2.4,
      );
      break;
    case "o":
      oval(ctx, x, y + 2, 9, 12, seed, 0.6);
      paint(ctx, "#6b2c2c", INK, 3.6);
      break;
    case "grin":
    case "laugh": {
      const big = m === "laugh";
      const pts = [
        [x - 28, y - 6],
        [x, y - 2],
        [x + 28, y - 6],
        [x + 20, y + (big ? 26 : 14)],
        [x, y + (big ? 32 : 20)],
        [x - 20, y + (big ? 26 : 14)],
      ];
      blob(ctx, pts, seed, 0.9);
      paint(ctx, "#5e2228", null);
      ctx.save();
      blob(ctx, pts, seed, 0.9);
      ctx.clip();
      oval(ctx, x, y + (big ? 32 : 20), 16, 10, seed + 5, 0.6);
      paint(ctx, "#e46d6d", null);
      ctx.fillStyle = "#fffaf0";
      ctx.fillRect(x - 30, y - 14, 60, 11);
      ctx.restore();
      blob(ctx, pts, seed, 0.9);
      paint(ctx, null, INK, 4);
      break;
    }
  }
}

// ---------------------------------------------------------------- 头
/** 他头发上的纹理：分绺的线、高光和短线。 */
export function hairTexture(ctx, seed) {
  // 从刘海的凹处往上的短分绺
  for (let i = 1; i < FRINGE.length - 1; i += 2) {
    const [vx, vy] = FRINGE[i];
    inkLine(
      ctx,
      [
        [vx - 2, vy + 2],
        [vx + 4, vy - 26],
        [vx + 14, vy - 50],
      ],
      seed + i,
      2.6,
      HIM.hairDark,
    );
  }
  // 头两侧的发绺，顺着头发的走向朝外
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * (i < 4 ? 1.02 + i * 0.1 : 1.6 + (i - 4) * 0.11);
    const r0 = 104,
      r1 = 146;
    inkLine(
      ctx,
      [
        [6 + Math.cos(a) * r0, -52 + Math.sin(a) * r0],
        [6 + (Math.cos(a + 0.05) * (r0 + r1)) / 2, -52 + (Math.sin(a + 0.05) * (r0 + r1)) / 2],
        [6 + Math.cos(a + 0.12) * r1, -52 + Math.sin(a + 0.12) * r1],
      ],
      seed + 20 + i,
      2.4,
      HIM.hairDark,
    );
  }
  // 受光的左侧有一道高光
  ctx.save();
  ctx.globalAlpha *= 0.85;
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (1.18 + i * 0.07);
    const r = 112 + (i % 2) * 10;
    const x = 6 + Math.cos(a) * r,
      y = -52 + Math.sin(a) * r;
    inkLine(
      ctx,
      [
        [x - 6, y + 10],
        [x, y],
        [x + 10, y - 6],
      ],
      seed + 40 + i,
      4,
      HIM.hairLight,
    );
  }
  ctx.restore();
  ctx.lineCap = "round";
  ctx.strokeStyle = HIM.hairDark;
  ctx.lineWidth = 3.2;
  for (const [x, y, a] of DASHES) {
    if (!inHairCap(x, y)) continue;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 5);
    ctx.stroke();
  }
}

/** 画正面的头，连头发和脸上的东西；p.who 是 "girl" 时画她的。坐标原点是没挪过的头中心。 */
export function headFront(ctx, p, seed) {
  if (p.who === "girl") {
    ctx.save();
    ctx.translate(p.headX ?? 0, p.headY ?? 0);
    ctx.rotate(p.tilt ?? 0);
    girlHeadFront(ctx, p, seed);
    ctx.restore();
    return;
  }
  const turn = p.turn ?? 0;
  const fx = turn * 20; // 五官跟着转头平移
  ctx.save();
  ctx.translate(p.headX ?? 0, p.headY ?? 0);
  ctx.rotate(p.tilt ?? 0);
  // 后面那层头发
  poly(ctx, MOP, seed + 70, 1.4);
  paint(ctx, HIM.hairDark, INK, 6);
  // 耳朵（转头时远的那只藏进去一点）
  for (const side of [-1, 1]) {
    const ex = side * (116 - (side * turn > 0 ? 8 : 0)) + fx * 0.2;
    oval(ctx, ex, 34, 17, 26, seed + side * 2, 0.9);
    paint(ctx, HIM.skin, INK, 4.5);
    inkLine(
      ctx,
      [
        [ex - side * 2, 22],
        [ex + side * 6, 32],
        [ex - side * 1, 46],
      ],
      seed + side * 3,
      2.4,
      HIM.skinDeep,
    );
  }
  // 脸和阴影
  shaded(
    ctx,
    () => blob(ctx, FACE, seed + 5, 1.1),
    HIM.skin,
    () => {
      // 背光一侧下巴的阴影
      blob(
        ctx,
        [
          [60, 130],
          [104, 80],
          [124, 20],
          [140, 90],
          [80, 150],
        ],
        seed + 6,
        1,
      );
      paint(ctx, "rgba(214,170,110,0.35)", null);
      // 刘海在额头上的影子（贴着刘海下沿的一条锯齿）
      poly(
        ctx,
        [...FRINGE.map(([x, y]) => [x + 5, y + 14]), [-200, -200], [200, -200]],
        seed + 7,
        1,
      );
      ctx.fillStyle = "rgba(196,150,96,0.38)";
      ctx.fill();
    },
    INK,
    5.5,
  );
  if (p.blush) {
    ctx.save();
    ctx.globalAlpha *= p.blush;
    for (const side of [-1, 1]) {
      oval(ctx, side * 70 + fx, 76, 22, 12, seed + 8 + side, 0.8);
      paint(ctx, "rgba(240,120,120,0.45)", null);
      for (let k = 0; k < 3; k++)
        inkLine(
          ctx,
          [
            [side * 70 + fx - 12 + k * 9, 72],
            [side * 70 + fx - 16 + k * 9, 82],
          ],
          seed + 9 + k,
          2,
          "rgba(220,90,90,0.7)",
        );
    }
    ctx.restore();
  }
  brow(ctx, -50 + fx, 6, -1, p, seed + 12);
  brow(ctx, 50 + fx, 6, 1, p, seed + 13);
  eye(ctx, -50 + fx, 36, -1, p, seed + 10);
  eye(ctx, 50 + fx, 36, 1, p, seed + 20);
  // 鼻子：一个小弯钩加影子
  oval(ctx, 14 + fx * 1.2, 70, 9, 6, seed + 29, 0.5);
  paint(ctx, "rgba(205,160,105,0.45)", null);
  inkLine(
    ctx,
    [
      [4 + fx * 1.2, 52],
      [14 + fx * 1.2, 66],
      [5 + fx * 1.2, 72],
    ],
    seed + 30,
    3.4,
  );
  mouth(ctx, p, seed + 31, 6 + fx * 1.1);
  if (p.tears) {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, p.tears * 1.6);
    for (const side of [-1, 1]) {
      const len = 24 + p.tears * 64;
      const x0 = side * 46 + fx;
      curve(
        ctx,
        [
          [x0, 50],
          [x0 + side * 4, 50 + len * 0.5],
          [x0 - side * 1, 50 + len],
        ],
        seed + side * 5,
        0.8,
      );
      paint(ctx, null, "#9fd8ff", 7);
      oval(ctx, x0, 54 + len, 5, 7, seed + side * 6, 0.4);
      paint(ctx, "#bfe6ff", null);
    }
    ctx.restore();
  }
  // 前面的头发
  shaded(
    ctx,
    () => poly(ctx, HAIR_CAP, seed + 71, 1.4),
    HIM.hair,
    () => hairTexture(ctx, seed + 72),
    INK,
    5.5,
  );
  ctx.restore();
}

/** 画背面的头（后脑勺和耳朵）；p.who 是 "girl" 时画她的。 */
export function headBack(ctx, p, seed) {
  if (p.who === "girl") {
    ctx.save();
    ctx.translate(p.headX ?? 0, p.headY ?? 0);
    ctx.rotate(p.tilt ?? 0);
    girlBackHead(ctx, seed);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.translate(p.headX ?? 0, p.headY ?? 0);
  ctx.rotate(p.tilt ?? 0);
  for (const side of [-1, 1]) {
    oval(ctx, side * 114, 36, 17, 26, seed + side * 2, 0.9);
    paint(ctx, HIM.skin, INK, 4.5);
  }
  // 头发下面露出的后颈
  blob(
    ctx,
    [
      [-60, 60],
      [60, 60],
      [56, 140],
      [-56, 140],
    ],
    seed + 4,
    1,
  );
  paint(ctx, HIM.skinShade, INK, 5);
  // 从后面看，头发是一整团，颈后有尖
  const back = [
    ...MOP.slice(0, -2),
    [126, 40],
    [100, 70],
    [76, 60],
    [52, 92],
    [24, 70],
    [0, 100],
    [-26, 72],
    [-52, 96],
    [-80, 62],
    [-106, 72],
  ];
  shaded(
    ctx,
    () => poly(ctx, back, seed + 70, 1.4),
    HIM.hair,
    () => {
      for (let i = 0; i < 7; i++) {
        const x = -120 + i * 40;
        inkLine(
          ctx,
          [
            [x * 0.3, -170],
            [x * 0.75, -60],
            [x, 50],
          ],
          seed + 80 + i,
          2.6,
          HIM.hairDark,
        );
      }
      ctx.strokeStyle = HIM.hairDark;
      ctx.lineWidth = 3.2;
      for (const [x, y, a] of DASHES) {
        ctx.beginPath();
        ctx.moveTo(x, y + 80);
        ctx.lineTo(x + Math.cos(a) * 9, y + 80 + Math.sin(a) * 5);
        ctx.stroke();
      }
    },
    INK,
    5.5,
  );
  ctx.restore();
}

// ---------------------------------------------------------------- 手
/**
 * 画一只手。w 是手腕位置，ang 是手指朝向（弧度，0 朝右，正数往下转），mirror 为真时拇指换到另一边（画面左边那只手用）。
 * shape："relax" 放松、"fist" 握拳、"hold" 捏着东西、"open" 张开、"hidden" 不画。skin 是肤色。
 */
export function hand(ctx, w, ang, shape, mirror, seed, skin = HIM.skin) {
  if (shape === "hidden") return;
  ctx.save();
  ctx.translate(w[0], w[1]);
  ctx.rotate(ang);
  if (mirror) ctx.scale(1, -1);
  const draw = (pts, sd) => {
    blob(ctx, pts, sd, 0.8);
  };
  if (shape === "open") {
    // 手掌和手指
    const fingers = [0, 1, 2, 3].map((i) => {
      const a = (i - 1.5) * 0.2;
      const len = [44, 50, 48, 38][i];
      const bx = 50,
        by = -18 + i * 12;
      return [
        [bx, by - 6],
        [bx + Math.cos(a) * len, by - 6 + Math.sin(a) * len],
        [bx + Math.cos(a) * (len + 6), by + Math.sin(a) * (len + 6)],
        [bx + Math.cos(a) * len, by + 6 + Math.sin(a) * len],
        [bx, by + 6],
      ];
    });
    const palm = [
      [-6, -24],
      [30, -28],
      [56, -22],
      [60, 26],
      [30, 30],
      [-6, 22],
    ];
    const thumb = [
      [10, -20],
      [30, -44],
      [48, -56],
      [56, -48],
      [40, -26],
      [26, -12],
    ];
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 9;
    for (const f of [...fingers, palm, thumb]) {
      draw(f, seed++);
      ctx.stroke();
    }
    ctx.fillStyle = skin;
    seed -= 6;
    for (const f of [...fingers, palm, thumb]) {
      draw(f, seed++);
      ctx.fill();
    }
    inkLine(
      ctx,
      [
        [48, -14],
        [54, 0],
        [50, 16],
      ],
      seed + 9,
      2,
      HIM.skinDeep,
    );
  } else {
    // relax、fist、hold：看得到手背，手指蜷起来
    const curl = shape === "relax" ? 0.4 : 1;
    const palm = [
      [-6, -24],
      [26, -30],
      [50, -26],
      [62 - 6 * curl, -10],
      [64 - 6 * curl, 14],
      [48, 30],
      [20, 30],
      [-6, 22],
    ];
    const thumb =
      shape === "hold"
        ? [
            [16, -22],
            [40, -40],
            [58, -38],
            [54, -24],
            [34, -14],
          ]
        : [
            [14, -22],
            [36, -34],
            [54, -28],
            [48, -16],
            [30, -10],
          ];
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 9;
    draw(palm, seed);
    ctx.stroke();
    draw(thumb, seed + 1);
    ctx.stroke();
    ctx.fillStyle = skin;
    draw(palm, seed);
    ctx.fill();
    draw(thumb, seed + 1);
    ctx.fill();
    // 指节和指缝
    for (let i = 0; i < 3; i++) {
      const y = -10 + i * 13;
      inkLine(
        ctx,
        [
          [46 - 4 * curl, y],
          [60 - 6 * curl, y + 2],
        ],
        seed + 3 + i,
        2.4,
        "#a8865c",
      );
    }
    inkLine(
      ctx,
      [
        [30, -12],
        [42, -18],
      ],
      seed + 7,
      2,
      "#a8865c",
    );
  }
  ctx.restore();
}

// ---------------------------------------------------------------- 胳膊和腿
/** 在相邻两点之间补中点，让胳膊和腿在关节处弯得圆。 */
export function sub(pts) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) out.push(pts[i], lerp2(pts[i], pts[i + 1], 0.5));
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * 按姿势算两只手臂，返回 [画面左, 画面右]：手腕位置 wrist、肘弯向 bend、手形 shape。
 * 先取 p.arms 的预设，再用 handL、shapeL、bendL、elbowL 这几个字段（右手是 R）覆盖。
 */
export function armSpecs(p) {
  const a = p.arms ?? "down";
  let L = { wrist: [-120, 432], bend: -1, shape: "relax" },
    R = { wrist: [120, 432], bend: 1, shape: "relax" };
  if (a === "phone") {
    L = { wrist: [-58, 330], bend: -1, shape: "hold" };
    R = { wrist: [58, 330], bend: 1, shape: "hold" };
  } else if (a === "pockets") {
    L = { wrist: [-66, 372], bend: -1, shape: "hidden" };
    R = { wrist: [66, 372], bend: 1, shape: "hidden" };
  }
  if (p.handL) L = { ...L, wrist: p.handL };
  if (p.handR) R = { ...R, wrist: p.handR };
  if (p.shapeL) L = { ...L, shape: p.shapeL };
  if (p.shapeR) R = { ...R, shape: p.shapeR };
  if (p.bendL) L = { ...L, bend: p.bendL };
  if (p.bendR) R = { ...R, bend: p.bendR };
  if (p.elbowL) L = { ...L, elbow: p.elbowL };
  if (p.elbowR) R = { ...R, elbow: p.elbowR };
  return [L, R];
}

/**
 * 画一只袖子和袖口。shoulder 是肩的位置，spec 是 armSpecs 给的一项，side 是 -1（画面左）或 1（右）。
 * 返回手腕位置和前臂方向，接着用来画手。
 */
export function sleeveArm(ctx, shoulder, spec, side, p, seed) {
  const girl = p.who === "girl";
  const col = girl ? HER.cardigan : HIM.hoodie,
    dk = girl ? HER.cardiganDark : HIM.hoodieDark;
  const [elbow, wrist] = spec.elbow
    ? [spec.elbow, spec.wrist]
    : ik2(shoulder, spec.wrist, girl ? 134 : 142, girl ? 128 : 134, spec.bend);
  // 袖子在手腕前一点停住，后面接袖口
  const cuffStart = lerp2(elbow, wrist, 0.86);
  const spine = sub([shoulder, elbow, cuffStart]);
  const widths = girl ? [54, 50, 46, 43, 40] : [60, 56, 52, 48, 45];
  shaded(
    ctx,
    () => blob(ctx, tubePts(spine, widths, true, false), seed, 1.1),
    col,
    () => {
      // 沿外侧的阴影
      const off = tubePts(
        spine.map(([x, y]) => [x + 16 * side, y + 4]),
        widths.map((w) => w * 0.7),
        true,
        false,
      );
      blob(ctx, off, seed + 1, 1);
      paint(ctx, dk, null);
    },
    INK,
    5.5,
  );
  // 肘部的褶子
  inkLine(
    ctx,
    [
      lerp2(elbow, shoulder, 0.12).map((v, i) => v + (i ? -6 : 4 * side)),
      [elbow[0] - 4 * side, elbow[1]],
      lerp2(elbow, cuffStart, 0.14),
    ],
    seed + 3,
    2.6,
    dk,
  );
  // 罗纹袖口
  const cuff = tubePts([cuffStart, wrist], [48, 44], false, false);
  shaded(
    ctx,
    () => poly(ctx, cuff, seed + 4, 0.8),
    dk,
    () => {
      for (let k = 1; k < 5; k++) {
        const q = lerp2(cuffStart, wrist, 0.5);
        const ang = Math.atan2(wrist[1] - cuffStart[1], wrist[0] - cuffStart[0]) + Math.PI / 2;
        const d = (k - 2.5) * 10;
        inkLine(
          ctx,
          [
            [
              q[0] + Math.cos(ang) * d - 8 * Math.cos(ang - Math.PI / 2),
              q[1] + Math.sin(ang) * d - 8 * Math.sin(ang - Math.PI / 2),
            ],
            [
              q[0] + Math.cos(ang) * d + 8 * Math.cos(ang - Math.PI / 2),
              q[1] + Math.sin(ang) * d + 8 * Math.sin(ang - Math.PI / 2),
            ],
          ],
          seed + 5 + k,
          1.6,
          "rgba(0,0,0,0.35)",
        );
      }
    },
    INK,
    4.5,
  );
  return { wrist, ang: Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]) };
}

/** 按 p.legs 和 p.walk 算两只脚踝的位置，返回 [画面左, 画面右]。 */
export function legSpecs(p) {
  const mode = p.legs ?? "stand";
  const ph = p.walk ?? 0;
  let L = [-62, 780],
    R = [62, 780];
  if (mode === "walk" || mode === "run") {
    // 正面看走路：往前的脚落得更靠下（离镜头近），另一只抬起来
    const run = mode === "run";
    const lift = run ? 120 : 46;
    L = [
      -52 - Math.sin(ph) * (run ? 14 : 6),
      780 + Math.sin(ph) * (run ? 26 : 14) - Math.max(0, -Math.cos(ph)) * lift,
    ];
    R = [
      52 - Math.sin(ph) * (run ? 14 : 6),
      780 - Math.sin(ph) * (run ? 26 : 14) - Math.max(0, Math.cos(ph)) * lift,
    ];
  } else if (mode === "sit") {
    L = [-80, 690];
    R = [80, 690];
  }
  return [L, R];
}

/** 画他的一条腿：裤腿和球鞋。hip、ankle 是胯和脚踝，side 是 -1 或 1。 */
export function pantsLeg(ctx, hip, ankle, side, p, seed) {
  const mode = p.legs ?? "stand";
  let knee;
  if (mode === "sit") knee = [hip[0] + side * 30, hip[1] + 120];
  else [knee] = ik2(hip, ankle, 172, 168, side);
  const spine = sub([hip, knee, ankle]);
  const widths = [86, 80, 72, 66, 62];
  shaded(
    ctx,
    () => blob(ctx, tubePts(spine, widths, true, true), seed, 1.2),
    HIM.pants,
    () => {
      const off = tubePts(
        spine.map(([x, y]) => [x + 18 * side, y]),
        widths.map((w) => w * 0.6),
        true,
        true,
      );
      blob(ctx, off, seed + 1, 1);
      paint(ctx, HIM.pantsDark, null);
    },
    INK,
    5.5,
  );
  // 膝盖的褶子
  inkLine(
    ctx,
    [
      [knee[0] - 16, knee[1] - 4],
      [knee[0], knee[1] + 4],
      [knee[0] + 14, knee[1] - 2],
    ],
    seed + 2,
    2.4,
    HIM.pantsDark,
  );
  // 球鞋（正面）
  ctx.save();
  ctx.translate(ankle[0] + side * 6, ankle[1] + 22);
  const shoe = [
    [-40, -18],
    [0, -26],
    [40, -18],
    [50, 10],
    [30, 24],
    [-30, 24],
    [-50, 10],
  ];
  shaded(
    ctx,
    () => blob(ctx, shoe, seed + 3, 1),
    HIM.shoe,
    () => {
      ctx.fillStyle = HIM.sole;
      ctx.fillRect(-60, 12, 120, 20);
    },
    INK,
    5,
  );
  inkLine(
    ctx,
    [
      [-12, -14],
      [12, -14],
    ],
    seed + 4,
    2.4,
    "#bdb8ad",
  );
  inkLine(
    ctx,
    [
      [-10, -4],
      [10, -4],
    ],
    seed + 5,
    2.4,
    "#bdb8ad",
  );
  ctx.restore();
}

// ---------------------------------------------------------------- 上身
export const TORSO = [
  [-64, 150],
  [-104, 168],
  [-122, 214],
  [-122, 320],
  [-118, 432],
  [-56, 440],
  [0, 442],
  [56, 440],
  [118, 432],
  [122, 320],
  [122, 214],
  [104, 168],
  [64, 150],
  [0, 158],
];

/** 他正面的上身：帽衫，兜帽垂在脖子后面。 */
export function torsoFront(ctx, p, seed) {
  const dk = HIM.hoodieDark;
  // 垂在脖子后面的兜帽
  blob(
    ctx,
    [
      [-110, 168],
      [-96, 126],
      [-50, 108],
      [0, 112],
      [50, 108],
      [96, 126],
      [110, 168],
      [0, 196],
    ],
    seed,
    1.3,
  );
  paint(ctx, dk, INK, 5.5);
  shaded(
    ctx,
    () => blob(ctx, TORSO, seed + 1, 1.3),
    HIM.hoodie,
    () => {
      // 右侧和胸口下面的硬边阴影
      blob(
        ctx,
        [
          [60, 150],
          [140, 170],
          [150, 460],
          [70, 460],
          [90, 330],
          [70, 220],
        ],
        seed + 2,
        1.5,
      );
      paint(ctx, dk, null);
      // 下摆的罗纹边
      poly(
        ctx,
        [
          [-150, 410],
          [150, 410],
          [150, 470],
          [-150, 470],
        ],
        seed + 3,
        1,
      );
      paint(ctx, dk, null);
      inkLine(
        ctx,
        [
          [-134, 412],
          [0, 418],
          [134, 412],
        ],
        seed + 4,
        3.5,
      );
      for (let i = -6; i <= 6; i++)
        inkLine(
          ctx,
          [
            [i * 20, 418],
            [i * 20, 438],
          ],
          seed + 5 + i,
          1.6,
          "rgba(0,0,0,0.3)",
        );
      // 肚子上的大口袋和衣褶
      const pocket = [
        [-78, 324],
        [78, 324],
        [96, 412],
        [-96, 412],
      ];
      poly(ctx, pocket, seed + 6, 1);
      paint(ctx, null, INK, 3.6);
      inkLine(
        ctx,
        [
          [-78, 326],
          [-98, 362],
          [-96, 410],
        ],
        seed + 7,
        3,
        dk,
      );
      inkLine(
        ctx,
        [
          [78, 326],
          [98, 362],
          [96, 410],
        ],
        seed + 8,
        3,
        dk,
      );
      inkLine(
        ctx,
        [
          [-120, 220],
          [-96, 246],
          [-90, 280],
        ],
        seed + 9,
        2.4,
        dk,
      );
      inkLine(
        ctx,
        [
          [-40, 300],
          [-10, 308],
          [20, 302],
        ],
        seed + 10,
        2.2,
        dk,
      );
    },
    INK,
    6,
  );
  // T 恤领口和帽绳
  blob(
    ctx,
    [
      [-44, 150],
      [0, 162],
      [44, 150],
      [30, 176],
      [0, 184],
      [-30, 176],
    ],
    seed + 12,
    1,
  );
  paint(ctx, HIM.tee, INK, 4);
  for (const side of [-1, 1]) {
    const sway = Math.sin((p.walk ?? 0) + side) * 4;
    inkLine(
      ctx,
      [
        [side * 30, 178],
        [side * 32 + sway, 230],
        [side * 30 + sway * 1.5, 262],
      ],
      seed + 13 + side,
      4.4,
      "#f2efe6",
    );
    inkLine(
      ctx,
      [
        [side * 30, 178],
        [side * 32 + sway, 230],
        [side * 30 + sway * 1.5, 262],
      ],
      seed + 13 + side,
      1.4,
      "rgba(0,0,0,0.25)",
    );
    blob(
      ctx,
      [
        [side * 30 + sway * 1.5 - 4, 260],
        [side * 30 + sway * 1.5 + 4, 260],
        [side * 30 + sway * 1.5 + 4, 276],
        [side * 30 + sway * 1.5 - 4, 276],
      ],
      seed + 16 + side,
      0.4,
    );
    paint(ctx, "#cfd3d6", INK, 2.2);
  }
}

/** 他背面的上身：帽衫，背后铺着兜帽。 */
export function torsoBack(ctx, seed) {
  const dk = HIM.hoodieDark;
  shaded(
    ctx,
    () => blob(ctx, TORSO, seed + 1, 1.3),
    HIM.hoodie,
    () => {
      blob(
        ctx,
        [
          [60, 150],
          [140, 170],
          [150, 460],
          [80, 460],
          [96, 300],
        ],
        seed + 2,
        1.5,
      );
      paint(ctx, dk, null);
      poly(
        ctx,
        [
          [-150, 410],
          [150, 410],
          [150, 470],
          [-150, 470],
        ],
        seed + 3,
        1,
      );
      paint(ctx, dk, null);
      inkLine(
        ctx,
        [
          [-134, 412],
          [0, 418],
          [134, 412],
        ],
        seed + 4,
        3.5,
      );
    },
    INK,
    6,
  );
  // 兜帽平铺在上背
  shaded(
    ctx,
    () =>
      blob(
        ctx,
        [
          [-96, 150],
          [-60, 132],
          [0, 128],
          [60, 132],
          [96, 150],
          [86, 250],
          [0, 290],
          [-86, 250],
        ],
        seed + 5,
        1.3,
      ),
    HIM.hoodie,
    () => {
      blob(
        ctx,
        [
          [-70, 160],
          [0, 150],
          [70, 160],
          [60, 236],
          [0, 266],
          [-60, 236],
        ],
        seed + 6,
        1,
      );
      paint(ctx, dk, null);
    },
    INK,
    5.5,
  );
}

// ---------------------------------------------------------------- 她（who: "girl"）
// 她的脸：用他的脸型收窄一点，下巴短一点
export const FACE_G = FACE.map(([x, y]) => [x * 0.95, y < 60 ? y : y - (y - 60) * 0.06]);

/** 她的短发：从头顶到下巴，发尾微微外翘 */
export const BOB_BACK = [
  [0, -152],
  [94, -134],
  [136, -80],
  [150, -12],
  [148, 56],
  [142, 100],
  [156, 128],
  [118, 128],
  [94, 112],
  [56, 122],
  [0, 128],
  [-56, 122],
  [-94, 112],
  [-118, 128],
  [-156, 128],
  [-142, 100],
  [-148, 56],
  [-150, -12],
  [-136, -80],
  [-94, -134],
];

/** 她的刘海下沿（从右到左），在眉毛上面的浅波浪 */
export const BANGS_EDGE = [
  [130, -28],
  [112, -10],
  [92, -16],
  [70, -4],
  [48, -12],
  [24, -2],
  [0, -10],
  [-24, -2],
  [-48, -12],
  [-72, -4],
  [-96, -14],
  [-116, -12],
  [-132, -30],
];

export const BANGS = [
  [-132, -30],
  [-140, -86],
  [-98, -136],
  [0, -156],
  [98, -136],
  [140, -86],
  [130, -28],
  ...BANGS_EDGE.slice(1, -1),
];

export const LOCK_L = [
  [-128, -48],
  [-150, 20],
  [-146, 92],
  [-136, 124],
  [-112, 104],
  [-104, 40],
  [-108, -16],
];

export const EYE_OPEN_G = {
  sleepy: [0.5, 0],
  open: [0.92, 0],
  wide: [1.15, 0],
  sad: [0.7, 1],
  tired: [0.4, 0.4],
  teary: [0.8, 1],
  angry: [0.6, -0.7],
};

/** 她的向日葵发夹，中心在 (x, y)，s 是大小倍数。 */
export function sunflowerClip(ctx, x, y, s, seed) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    blob(
      ctx,
      [
        [0, -10],
        [9, -26],
        [0, -38],
        [-9, -26],
      ],
      seed + i,
      0.6,
    );
    paint(ctx, HER.clip, INK, 3);
    ctx.restore();
  }
  oval(ctx, 0, 0, 13, 13, seed + 9, 0.6);
  paint(ctx, HER.clipHeart, INK, 3);
  for (let i = 0; i < 4; i++) {
    oval(ctx, -4 + (i % 2) * 8, -4 + Math.floor(i / 2) * 8, 1.8, 1.8, seed + 10 + i, 0.2);
    paint(ctx, "#3a2414", null);
  }
  ctx.restore();
}

/** 她脸后面的那层头发。 */
export function girlHairBack(ctx, seed) {
  shaded(
    ctx,
    () => blob(ctx, BOB_BACK, seed, 1.3),
    HER.hairDark,
    () => {
      for (const side of [-1, 1])
        inkLine(
          ctx,
          [
            [side * 120, 0],
            [side * 136, 70],
            [side * 140, 118],
          ],
          seed + 2 + side,
          2.4,
          "rgba(0,0,0,0.35)",
        );
    },
    INK,
    5.5,
  );
}

/** 她脸前面的头发：两侧发绺、刘海和高光。 */
export function girlHairFront(ctx, seed) {
  // 两边贴着脸颊的发绺
  for (const side of [-1, 1]) {
    const pts = LOCK_L.map(([x, y]) => [x * side, y]);
    shaded(
      ctx,
      () => blob(ctx, pts, seed + 10 + side, 1),
      HER.hair,
      () => {
        inkLine(
          ctx,
          [
            [side * 124, -20],
            [side * 134, 50],
            [side * 128, 110],
          ],
          seed + 12 + side,
          2.2,
          HER.hairDark,
        );
      },
      INK,
      5,
    );
  }
  // 头顶和刘海
  shaded(
    ctx,
    () => blob(ctx, BANGS, seed + 20, 1.0),
    HER.hair,
    () => {
      // 从头顶分到刘海的几道发丝，不画到边
      for (let i = 0; i < 5; i++) {
        const x = -84 + i * 42;
        inkLine(
          ctx,
          [
            [x * 0.25, -148],
            [x * 0.75, -84],
            [x + 4, -22],
          ],
          seed + 21 + i,
          2,
          HER.hairDark,
        );
      }
      // 头顶带小缺口的月牙形高光
      ctx.save();
      ctx.globalAlpha *= 0.8;
      const outer = [],
        inner = [];
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI * (1.2 + i * 0.05);
        outer.push([Math.cos(a) * 118, -46 + Math.sin(a) * 104]);
        inner.push([
          Math.cos(a) * (i % 3 === 1 ? 94 : 104),
          -46 + Math.sin(a) * (i % 3 === 1 ? 84 : 92),
        ]);
      }
      blob(ctx, [...outer, ...inner.toReversed()], seed + 30, 0.6);
      paint(ctx, HER.hairLight, null);
      ctx.restore();
    },
    INK,
    5.5,
  );
  sunflowerClip(ctx, -98, -66, 0.92, seed + 40);
}

/** 她的后脑勺（背面视角），连后颈和发夹。 */
export function girlBackHead(ctx, seed) {
  blob(
    ctx,
    [
      [-50, 60],
      [50, 60],
      [46, 140],
      [-46, 140],
    ],
    seed + 4,
    1,
  );
  paint(ctx, HER.skinShade, INK, 5);
  const back = [
    ...BOB_BACK.slice(0, 8),
    [100, 132],
    [60, 140],
    [20, 134],
    [-20, 140],
    [-60, 134],
    [-100, 140],
    ...BOB_BACK.slice(13),
  ];
  shaded(
    ctx,
    () => blob(ctx, back, seed + 5, 1.3),
    HER.hair,
    () => {
      for (let i = 0; i < 7; i++) {
        const x = -120 + i * 40;
        inkLine(
          ctx,
          [
            [x * 0.2, -150],
            [x * 0.8, -40],
            [x, 120],
          ],
          seed + 6 + i,
          2.2,
          HER.hairDark,
        );
      }
      ctx.save();
      ctx.globalAlpha *= 0.8;
      inkLine(
        ctx,
        [
          [-90, -100],
          [-40, -124],
          [10, -128],
          [60, -118],
        ],
        seed + 20,
        7,
        HER.hairLight,
      );
      ctx.restore();
    },
    INK,
    5.5,
  );
  sunflowerClip(ctx, 110, -60, 0.92, seed + 40);
}

/** 她正面的头：头发、脸、腮红、雀斑、五官和眼泪。腮红一直有一点，p.blush 超过 0.85 时头两边冒热气。 */
export function girlHeadFront(ctx, p, seed) {
  const turn = p.turn ?? 0;
  const fx = turn * 20;
  girlHairBack(ctx, seed + 70);
  shaded(
    ctx,
    () => blob(ctx, FACE_G, seed + 5, 1.1),
    HER.skin,
    () => {
      blob(
        ctx,
        [
          [56, 130],
          [100, 80],
          [118, 20],
          [134, 90],
          [76, 150],
        ],
        seed + 6,
        1,
      );
      paint(ctx, "rgba(214,160,110,0.28)", null);
      poly(
        ctx,
        [...BANGS_EDGE.map(([x, y]) => [x + 4, y + 13]), [-200, -200], [200, -200]],
        seed + 7,
        1,
      );
      ctx.fillStyle = "rgba(190,140,100,0.32)";
      ctx.fill();
    },
    INK,
    5.5,
  );
  const blush = Math.max(0.35, p.blush ?? 0);
  ctx.save();
  ctx.globalAlpha *= Math.min(1, blush);
  for (const side of [-1, 1]) {
    oval(ctx, side * 66 + fx, 80, 22, 12, seed + 8 + side, 0.8);
    paint(ctx, "rgba(245,120,135,0.5)", null);
    if (blush > 0.6)
      for (let k = 0; k < 3; k++)
        inkLine(
          ctx,
          [
            [side * 66 + fx - 12 + k * 9, 75],
            [side * 66 + fx - 16 + k * 9, 85],
          ],
          seed + 9 + k,
          2,
          "rgba(225,85,100,0.75)",
        );
  }
  ctx.restore();
  for (const side of [-1, 1])
    for (let k = 0; k < 3; k++) {
      oval(ctx, side * (44 + k * 9) + fx, 64 + (k % 2) * 6, 2.2, 2.2, seed + 50 + k + side, 0.2);
      paint(ctx, "rgba(160,100,60,0.55)", null);
    }
  brow(ctx, -48 + fx, 10, -1, p, seed + 12);
  brow(ctx, 48 + fx, 10, 1, p, seed + 13);
  eye(ctx, -48 + fx, 38, -1, p, seed + 10);
  eye(ctx, 48 + fx, 38, 1, p, seed + 20);
  inkLine(
    ctx,
    [
      [8 + fx * 1.2, 62],
      [13 + fx * 1.2, 70],
      [7 + fx * 1.2, 73],
    ],
    seed + 30,
    3,
  );
  mouth(ctx, p, seed + 31, 4 + fx * 1.1);
  if (p.tears) {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, p.tears * 1.6);
    for (const side of [-1, 1]) {
      const len = 24 + p.tears * 64;
      const x0 = side * 44 + fx;
      curve(
        ctx,
        [
          [x0, 54],
          [x0 + side * 4, 54 + len * 0.5],
          [x0 - side * 1, 54 + len],
        ],
        seed + side * 5,
        0.8,
      );
      paint(ctx, null, "#9fd8ff", 7);
      oval(ctx, x0, 58 + len, 5, 7, seed + side * 6, 0.4);
      paint(ctx, "#bfe6ff", null);
    }
    ctx.restore();
  }
  girlHairFront(ctx, seed + 80);
  if (p.blush > 0.85) {
    // 害羞到冒热气
    ctx.save();
    ctx.globalAlpha *= Math.min(1, (p.blush - 0.85) * 6);
    for (const side of [-1, 1]) {
      inkLine(
        ctx,
        [
          [side * 150, -110],
          [side * 168, -134],
          [side * 156, -156],
          [side * 174, -180],
        ],
        seed + 60 + side,
        4,
        "rgba(255,255,255,0.9)",
      );
    }
    ctx.restore();
  }
}

/** 她正面的上身：开衫配衬衫。 */
export function girlTorsoFront(ctx, seed) {
  const dk = HER.cardiganDark;
  const torso = TORSO.map(([x, y]) => [x * 0.9, y]);
  // 开衫里面的衬衫
  blob(
    ctx,
    [
      [-60, 150],
      [60, 150],
      [70, 300],
      [-70, 300],
    ],
    seed,
    1,
  );
  paint(ctx, HER.blouse, INK, 4.5);
  shaded(
    ctx,
    () => blob(ctx, torso, seed + 1, 1.3),
    HER.cardigan,
    () => {
      blob(
        ctx,
        [
          [54, 150],
          [130, 170],
          [140, 460],
          [66, 460],
          [82, 330],
          [64, 220],
        ],
        seed + 2,
        1.5,
      );
      paint(ctx, dk, null);
      // 敞开的前襟、罗纹下摆
      poly(
        ctx,
        [
          [-28, 150],
          [28, 150],
          [10, 300],
          [-10, 300],
        ],
        seed + 31,
        0.8,
      );
      paint(ctx, HER.blouse, null);
      inkLine(
        ctx,
        [
          [-28, 150],
          [-8, 300],
          [-6, 430],
        ],
        seed + 32,
        3.5,
      );
      inkLine(
        ctx,
        [
          [28, 150],
          [8, 300],
          [6, 430],
        ],
        seed + 33,
        3.5,
      );
      poly(
        ctx,
        [
          [-150, 410],
          [150, 410],
          [150, 470],
          [-150, 470],
        ],
        seed + 34,
        1,
      );
      paint(ctx, dk, null);
      inkLine(
        ctx,
        [
          [-124, 412],
          [0, 418],
          [124, 412],
        ],
        seed + 35,
        3.2,
      );
    },
    INK,
    6,
  );
  // 衬衫圆领和开衫扣子
  for (const side of [-1, 1]) {
    blob(
      ctx,
      [
        [side * 4, 150],
        [side * 50, 146],
        [side * 56, 176],
        [side * 20, 186],
      ],
      seed + 40 + side,
      0.8,
    );
    paint(ctx, HER.blouse, INK, 4);
  }
  for (let k = 0; k < 3; k++) {
    oval(ctx, -14, 330 + k * 34, 5, 5, seed + 44 + k, 0.3);
    paint(ctx, "#8a6a44", INK, 2.2);
  }
}

/** 她背面的上身，穿着开衫。 */
export function girlTorsoBack(ctx, seed) {
  const dk = HER.cardiganDark;
  const torso = TORSO.map(([x, y]) => [x * 0.9, y]);
  shaded(
    ctx,
    () => blob(ctx, torso, seed + 1, 1.3),
    HER.cardigan,
    () => {
      blob(
        ctx,
        [
          [54, 150],
          [130, 170],
          [140, 460],
          [70, 460],
          [86, 300],
        ],
        seed + 2,
        1.5,
      );
      paint(ctx, dk, null);
      poly(
        ctx,
        [
          [-150, 410],
          [150, 410],
          [150, 470],
          [-150, 470],
        ],
        seed + 3,
        1,
      );
      paint(ctx, dk, null);
    },
    INK,
    6,
  );
}

/** 画她的一条腿：小腿、长袜和皮鞋。 */
export function girlLeg(ctx, hip, ankle, side, p, seed) {
  const mode = p.legs ?? "stand";
  let knee;
  if (mode === "sit") knee = [hip[0] + side * 26, hip[1] + 120];
  else [knee] = ik2(hip, ankle, 172, 168, side);
  const spine = sub([hip, knee, ankle]);
  const widths = [64, 58, 52, 48, 44];
  shaded(
    ctx,
    () => blob(ctx, tubePts(spine, widths, true, true), seed, 1.2),
    HER.skin,
    () => {
      blob(
        ctx,
        tubePts(
          spine.map(([x, y]) => [x + 12 * side, y]),
          widths.map((w) => w * 0.5),
          true,
          true,
        ),
        seed + 1,
        1,
      );
      paint(ctx, "rgba(214,160,110,0.3)", null);
    },
    INK,
    5,
  );
  const sockTop = lerp2(knee, ankle, 0.25);
  blob(ctx, tubePts([sockTop, ankle], [50, 46], true, true), seed + 2, 1);
  paint(ctx, HER.sock, INK, 4.5);
  ctx.save();
  ctx.translate(ankle[0] + side * 4, ankle[1] + 20);
  blob(
    ctx,
    [
      [-34, -14],
      [0, -22],
      [34, -14],
      [42, 8],
      [26, 20],
      [-26, 20],
      [-42, 8],
    ],
    seed + 4,
    0.9,
  );
  paint(ctx, HER.loafer, INK, 4.5);
  ctx.restore();
}

/** 她的裙子；坐着时下摆高一些、张开一些。 */
export function girlSkirt(ctx, p, seed) {
  const sitting = p.legs === "sit";
  const hem = sitting ? 520 : 560;
  const flare = sitting ? 150 : 140;
  const pts = [
    [-112, 420],
    [112, 420],
    [flare, hem],
    [0, hem + 8],
    [-flare, hem],
  ];
  shaded(
    ctx,
    () => poly(ctx, pts, seed, 1.2),
    HER.skirt,
    () => {
      blob(
        ctx,
        [
          [40, 420],
          [130, 420],
          [160, hem + 20],
          [60, hem + 20],
        ],
        seed + 1,
        1,
      );
      paint(ctx, HER.skirtDark, null);
      for (let i = -3; i <= 3; i++)
        inkLine(
          ctx,
          [
            [i * 26, 432],
            [i * (flare / 3.4), hem],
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

/** 单独画一只他肤色的手：手腕在 (x, y)，s 是大小；其余同 hand。 */
export function drawHand(ctx, x, y, s, ang, shape, mirror, seed) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  hand(ctx, [0, 0], ang, shape, mirror, seed);
  ctx.restore();
}

// ---------------------------------------------------------------- 入口
/**
 * 画一个主角。(x, y) 是头的中心，s 是大小倍数。下文的长度都是乘 s 之前的单位，原点在头中心，y 向下：
 * 脸约宽 236、高 244，站着的脚底约在 y = 826。“左”“右”都指画面上的左右，背面视角也一样。
 *
 * p 是姿势对象，字段都可以不给。
 *
 * 谁、画多少
 *   字段       能取的值（第一个是默认）          意思
 *   who        不给 | "girl"                     他，穿帽衫 | 她，穿开衫配裙子
 *   body       "bust" | "full" | "head"          半身 | 全身（才画腿和裙子） | 只画头
 *   view       不给 | "back"                     正面 | 背面
 *   seed       数字，默认 11                     手绘线条抖动的种子，换一个线条略有不同
 *
 * 表情（正面才看得到）
 *   eyes       默认 "sleepy"                     半睁
 *              "open" | "wide"                   睁开 | 睁大
 *              "shut" | "happy"                  闭着 | 笑眯成弧
 *              "sad" | "teary" | "tired" | "angry"  难过 | 含泪 | 快睁不开 | 生气
 *   brows      不给（按 eyes 配） | "flat"       自动 | 平
 *              "up" | "sad" | "worried" | "angry"   抬起 | 难过 | 担心 | 生气
 *   mouth      "frown" | "flat" | "wobble"       嘴角向下 | 抿直 | 发抖
 *              "bite" | "smile" | "o"            咬唇 | 微笑 | 小圆口
 *              "grin" | "laugh"                  露牙笑 | 大笑
 *   look       [x, y]，约 -1 到 1，默认 [0, 0]   眼珠看向哪边，x 正是右，y 正是下
 *   blush      0 到 1                            脸红。她至少 0.35，超过 0.6 有斜线，超过 0.85 冒热气
 *   tears      0 到 1                            眼泪：越大越明显、流得越长
 *
 * 头
 *   turn       约 -1 到 1，默认 0                五官左右平移，像转头；正数向右
 *   tilt       弧度，默认 0                      歪头，正数顺时针
 *   headX      长度，默认 0                      只把头左右挪
 *   headY      长度，默认 0                      只把头上下挪，正数向下
 *
 * 胳膊和手
 *   arms       "down"                            垂在身侧（"custom" 也一样，手的位置由下面几个定）
 *              "phone" | "pockets"               两手在胸前拿手机 | 插兜（不画手）
 *   handL/R    [x, y]                            指定手腕位置，盖过 arms
 *   shapeL/R   "relax" | "fist" | "hold"         放松 | 握拳 | 捏着东西
 *              "open" | "hidden"                 张开 | 不画手
 *              （不给时用 arms 预设的手形；背面视角除 "hidden" 外都画成放松）
 *   bendL/R    1 | -1                            肘往哪边弯，不给时用 arms 预设的
 *   elbowL/R   [x, y]                            直接指定肘的位置
 *
 * 腿（body 是 "full" 时）
 *   legs       "stand" | "walk" | "run" | "sit"  站 | 走 | 跑 | 坐椅子
 *   walk       弧度，默认 0                      走和跑的步子走到哪，加 2π 是左右各一步。
 *                                                他的帽绳也跟着它摆
 *
 * 手里拿的东西（body 不是 "head" 时）
 *   grip       (ctx) => {}，在上面说的单位里画，画在袖子前面、手后面
 */
export function drawKid(ctx, x, y, s, p = {}) {
  const seed = p.seed ?? 11;
  const body = p.body ?? "bust";
  const back = p.view === "back";
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  if (body !== "head") {
    const girl = p.who === "girl";
    if (body === "full") {
      const [la, ra] = legSpecs(p);
      if (girl) {
        girlLeg(ctx, [-50, 430], la, -1, p, seed + 200);
        girlLeg(ctx, [50, 430], ra, 1, p, seed + 210);
      } else {
        pantsLeg(ctx, [-54, 430], la, -1, p, seed + 200);
        pantsLeg(ctx, [54, 430], ra, 1, p, seed + 210);
      }
    }
    // 脖子
    const [top, bottom] = girl ? [30, 34] : [36, 40];
    blob(
      ctx,
      [
        [-top, 96],
        [top, 96],
        [bottom, 168],
        [-bottom, 168],
      ],
      seed + 220,
      1,
    );
    paint(ctx, girl ? HER.skinShade : HIM.skinShade, INK, 5);
    if (girl) {
      if (body === "full") girlSkirt(ctx, p, seed + 225);
      if (back) girlTorsoBack(ctx, seed + 230);
      else girlTorsoFront(ctx, seed + 230);
    } else if (back) torsoBack(ctx, seed + 230);
    else torsoFront(ctx, p, seed + 230);
    const [L, R] = armSpecs(p);
    const sx = girl ? 92 : 100;
    const al = sleeveArm(ctx, [-sx, 192], L, -1, p, seed + 260);
    const ar = sleeveArm(ctx, [sx, 192], R, 1, p, seed + 270);
    p.grip?.(ctx);
    const skin = girl ? HER.skin : HIM.skin;
    // 从背后看，拇指在另一边
    const shape = (arm) => (back && arm.shape !== "hidden" ? "relax" : arm.shape);
    hand(ctx, al.wrist, al.ang, shape(L), !back, seed + 280, skin);
    hand(ctx, ar.wrist, ar.ang, shape(R), back, seed + 290, skin);
  }
  if (back) headBack(ctx, p, seed);
  else headFront(ctx, p, seed);
  ctx.restore();
}
