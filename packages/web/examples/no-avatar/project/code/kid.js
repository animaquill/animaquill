// 主角的画法：她和男生的头、头发、表情、手、胳膊、腿和衣服。要改他们的长相、表情、姿势时来这里，入口是 drawKid。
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

/** 他头发的外轮廓，整团画在脸后面。 */
export const HIS_HAIR_OUTLINE = mopPts();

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

/** 他盖在脸前面的头发：上面是同一条外轮廓，下面到刘海为止，露出脸。 */
export const HIS_HAIR_FRONT = [...HIS_HAIR_OUTLINE, ...FRINGE.slice(1, -1)];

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

// ---------------------------------------------------------------- 短发（hair: "short"）
/** 短发的外轮廓点：贴着头的圆顶加细碎的尖，从左鬓角到右鬓角。jagScale 是尖的大小倍数。 */
export function shortPts(jagScale = 1) {
  const pts = [[-124, 8]];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const a = Math.PI * (0.95 + (i / N) * 1.1);
    const right = Math.cos(a) > 0;
    const outer = i % 2 === 0;
    let jag = outer ? 0.018 + hash(i * 4.1 + 7) * 0.024 : -0.008 - hash(i * 6.7 + 3) * 0.012;
    if (outer && (i === 12 || i === 20 || i === 26)) jag += 0.022; // 头顶几撮翘一点
    jag *= jagScale;
    pts.push([
      2 + Math.cos(a) * (right ? 138 : 134) * (1 + jag),
      -46 + Math.sin(a) * 118 * (1 + jag),
    ]);
  }
  pts.push([124, 8]);
  return pts;
}

/** 短发的外轮廓，整团画在脸后面。 */
export const SHORT_HAIR_OUTLINE = shortPts();

/** 短发的刘海下沿（从右到左），发梢高过眉毛，露出额头。 */
export const SHORT_FRINGE = [
  [124, 8],
  [116, -20],
  [104, -10],
  [94, -36],
  [78, -22],
  [68, -46],
  [48, -26],
  [38, -50],
  [20, -30],
  [10, -52],
  [-10, -30],
  [-22, -50],
  [-42, -28],
  [-54, -48],
  [-74, -26],
  [-86, -44],
  [-104, -18],
  [-114, -30],
  [-124, 8],
];

/** 短发盖在脸前面的部分：外轮廓往下，到短发的刘海为止。 */
export const SHORT_HAIR_FRONT = [...SHORT_HAIR_OUTLINE, ...SHORT_FRINGE.slice(1, -1)];

// ---------------------------------------------------------------- 眼睛、眉毛、嘴
/** 他每种眼神的 [睁开多少, 倾斜]。倾斜是正数时靠鼻子的一头抬高，显得难过。 */
export const EYE_OPEN = {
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
  const [open, slant0] = (girl ? HER_EYE_OPEN : EYE_OPEN)[st] ?? EYE_OPEN.sleepy;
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
    case "laugh":
    case "open":
    case "shout": {
      const big = m === "laugh" || m === "shout";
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
      if (m === "grin" || m === "laugh") {
        ctx.fillStyle = "#fffaf0";
        ctx.fillRect(x - 30, y - 14, 60, 11);
      }
      ctx.restore();
      blob(ctx, pts, seed, 0.9);
      paint(ctx, null, INK, 4);
      break;
    }
  }
}

// ---------------------------------------------------------------- 头
/** 他头发上的纹理：分绺的线、高光和短线。wet 是 0 到 1 的湿度，越湿高光越淡。 */
export function hairTexture(ctx, seed, wet) {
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
  ctx.globalAlpha *= 0.85 - wet * 0.3;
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

/**
 * 画正面的头，原点是头的中心；p.who 是 "girl" 画她，否则画男生。p.headX、p.headY 挪位置，p.tilt 是歪头弧度，
 * p.turn 让五官左右偏（1 大约 20），p.blush 是脸红 0 到 1。
 */
export function headFront(ctx, p, seed) {
  if (p.who === "girl") {
    ctx.save();
    ctx.translate(p.headX ?? 0, p.headY ?? 0);
    ctx.rotate(p.tilt ?? 0);
    girlHeadFront(ctx, p, seed);
    ctx.restore();
    return;
  }
  const wet = p.wet ?? 0;
  const turn = p.turn ?? 0;
  const fx = turn * 20; // 转头时五官跟着平移
  ctx.save();
  ctx.translate(p.headX ?? 0, p.headY ?? 0);
  ctx.rotate(p.tilt ?? 0);
  const short = p.hair === "short";
  const outline = short ? SHORT_HAIR_OUTLINE : HIS_HAIR_OUTLINE;
  const front = short ? SHORT_HAIR_FRONT : HIS_HAIR_FRONT;
  const fringe = short ? SHORT_FRINGE : FRINGE;
  const texture = () => hairTexture(ctx, seed + 72, wet);

  poly(ctx, outline, seed + 70, 1.4);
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
  // 脸和明暗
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
      // 刘海在额头上的影子
      poly(
        ctx,
        [...fringe.map(([x, y]) => [x + 5, y + 14]), [-200, -200], [200, -200]],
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
  // 鼻子和它的影子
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
  // 前面的头发和刘海
  shaded(ctx, () => poly(ctx, front, seed + 71, 1.4), HIM.hair, texture, INK, 5.5);
  ctx.restore();
}

// ---------------------------------------------------------------- 手
/**
 * 画一只手。w 是手腕位置，ang 是手指朝向（弧度，0 朝右，正数往下转），mirror 为真时拇指换到另一边（画面左边那只手用）。
 * shape："relax" 放松、"fist" 握拳、"hold" 捏着东西、"flat" 五指并拢伸平、"open" 张开、"hidden" 不画。skin 是肤色。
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
  if (shape === "open" || shape === "flat") {
    // 手掌和手指（flat 是手指并拢，用来抚摸）
    const spread = shape === "open" ? 1 : 0.25;
    const fingers = [0, 1, 2, 3].map((i) => {
      const a = (i - 1.5) * 0.2 * spread;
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
  } else if (a === "carry") {
    L = { wrist: [-40, 318], bend: -1, shape: "flat" };
    R = { wrist: [70, 300], bend: 1, shape: "flat" };
  } else if (a === "reach") {
    R = { wrist: [260, 360], bend: 1, shape: "flat" };
  } else if (a === "face") {
    L = { wrist: [-44, 160], bend: -1, shape: "flat" };
    R = { wrist: [44, 160], bend: 1, shape: "flat" };
  } else if (a === "table") {
    L = { wrist: [-92, 396], bend: -1, shape: "flat" };
    R = { wrist: [92, 396], bend: 1, shape: "flat" };
  } else if (a === "swing") {
    L = { wrist: [-150, 110], bend: -1, shape: "hold" };
    R = { wrist: [150, 110], bend: 1, shape: "hold" };
  } else if (a === "up") {
    L = { wrist: [-196, -150], bend: 1, shape: "open" };
    R = { wrist: [196, -150], bend: -1, shape: "open" };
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

/** 画一条带袖口的胳膊（不含手）。spec 来自 armSpecs，side 是 -1（画面左）或 1（右）。返回手腕位置和小臂朝向（弧度）。 */
export function sleeveArm(ctx, shoulder, spec, side, p, seed) {
  const girl = p.who === "girl";
  const uni = p.outfit === "uniform";
  const [gc, gd, gcuff] = girlSleeve(p);
  const col = girl ? gc : uni ? HIM.uniBlue : HIM.hoodie,
    dk = girl ? gd : uni ? HIM.uniBlueDk : HIM.hoodieDark;
  const [elbow, wrist] = spec.elbow
    ? [spec.elbow, spec.wrist]
    : ik2(shoulder, spec.wrist, girl ? 134 : 142, girl ? 128 : 134, spec.bend);
  // 袖管在手腕前一点收住，后面接袖口
  const cuffStart = lerp2(elbow, wrist, 0.86);
  const spine = sub([shoulder, elbow, cuffStart]);
  const widths = girl ? [54, 50, 46, 43, 40] : [60, 56, 52, 48, 45];
  shaded(
    ctx,
    () => blob(ctx, tubePts(spine, widths, true, false), seed, 1.1),
    col,
    () => {
      // 沿外侧的暗面
      const off = tubePts(
        spine.map(([x, y]) => [x + 16 * side, y + 4]),
        widths.map((w) => w * 0.7),
        true,
        false,
      );
      blob(ctx, off, seed + 1, 1);
      paint(ctx, dk, null);
      if (uni) {
        // 校服袖子外侧的白条
        const stripe = spine.map(([x, y]) => [x + 15 * side, y + 2]);
        curve(ctx, stripe, seed + 2, 0.8);
        paint(ctx, null, HIM.uni, 9);
      }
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
    girl ? gcuff : dk,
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

/** 按 p.legs（站、"sit"、"sitFloor"、"kneel"）给出两只脚踝的位置，返回 [画面左, 画面右, bend]。 */
export function legSpecs(p) {
  const mode = p.legs ?? "stand";

  let L = [-62, 780],
    R = [62, 780];
  let bend = 1;
  if (mode === "sit") {
    L = [-80, 690];
    R = [80, 690];
  } else if (mode === "sitFloor") {
    L = [-72, 566];
    R = [72, 566];
    bend = -1;
  } else if (mode === "kneel") {
    L = [-70, 650];
    R = [70, 650];
  }
  return [L, R, bend];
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

/** 校服上衣的正面：白身子、蓝色肩片带白边、拉链、校徽、罗纹下摆和立领。坐标以头中心为原点。 */
export function uniformFront(ctx, seed) {
  shaded(
    ctx,
    () => blob(ctx, TORSO, seed + 1, 1.3),
    HIM.uni,
    () => {
      // 右侧和胸下的硬边阴影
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
      paint(ctx, HIM.uniSh, null);
      // 肩上的蓝色拼片，下沿滚白边
      poly(
        ctx,
        [
          [-160, 120],
          [160, 120],
          [160, 222],
          [80, 236],
          [0, 240],
          [-80, 236],
          [-160, 222],
        ],
        seed + 3,
        1,
      );
      paint(ctx, HIM.uniBlue, null);
      blob(
        ctx,
        [
          [60, 150],
          [160, 160],
          [160, 226],
          [80, 236],
        ],
        seed + 4,
        1,
      );
      paint(ctx, HIM.uniBlueDk, null);
      inkLine(
        ctx,
        [
          [-150, 226],
          [-80, 240],
          [0, 244],
          [80, 240],
          [150, 226],
        ],
        seed + 5,
        5,
        HIM.uni,
      );
      inkLine(
        ctx,
        [
          [-150, 232],
          [-80, 246],
          [0, 250],
          [80, 246],
          [150, 232],
        ],
        seed + 6,
        1.8,
        "rgba(0,0,0,0.3)",
      );
      // 下摆的罗纹边
      poly(
        ctx,
        [
          [-150, 410],
          [150, 410],
          [150, 470],
          [-150, 470],
        ],
        seed + 7,
        1,
      );
      paint(ctx, HIM.uniBlue, null);
      inkLine(
        ctx,
        [
          [-134, 412],
          [0, 418],
          [134, 412],
        ],
        seed + 8,
        3.5,
      );
      for (let i = -6; i <= 6; i++)
        inkLine(
          ctx,
          [
            [i * 20, 418],
            [i * 20, 438],
          ],
          seed + 9 + i,
          1.6,
          "rgba(0,0,0,0.3)",
        );
      // 拉链和左胸的小校徽
      inkLine(
        ctx,
        [
          [0, 176],
          [2, 300],
          [0, 412],
        ],
        seed + 20,
        3,
        "#8b919c",
      );
      for (let y = 186; y < 404; y += 14)
        inkLine(
          ctx,
          [
            [-4, y],
            [4, y],
          ],
          seed + 21 + y,
          1.4,
          "#8b919c",
        );
      blob(
        ctx,
        [
          [52, 270],
          [84, 270],
          [84, 292],
          [68, 306],
          [52, 292],
        ],
        seed + 22,
        0.6,
      );
      paint(ctx, HIM.uniBlue, INK, 2.4);
      inkLine(
        ctx,
        [
          [60, 282],
          [76, 282],
        ],
        seed + 23,
        2,
        HIM.uni,
      );
      // 衣褶
      inkLine(
        ctx,
        [
          [-120, 260],
          [-96, 284],
          [-92, 316],
        ],
        seed + 24,
        2.2,
        HIM.uniSh,
      );
      inkLine(
        ctx,
        [
          [-40, 330],
          [-12, 338],
          [18, 332],
        ],
        seed + 25,
        2,
        HIM.uniSh,
      );
    },
    INK,
    6,
  );
  // 立领和拉链头
  blob(
    ctx,
    [
      [-76, 140],
      [0, 156],
      [76, 140],
      [80, 178],
      [0, 194],
      [-80, 178],
    ],
    seed + 26,
    1,
  );
  paint(ctx, HIM.uniBlue, INK, 5);
  inkLine(
    ctx,
    [
      [-72, 146],
      [0, 162],
      [72, 146],
    ],
    seed + 27,
    2.4,
    HIM.uni,
  );
  blob(
    ctx,
    [
      [-5, 186],
      [5, 186],
      [6, 212],
      [-6, 212],
    ],
    seed + 28,
    0.4,
  );
  paint(ctx, "#c9ced6", INK, 2.2);
}

/** 男生的上身正面：p.outfit 是 "uniform" 穿校服，否则是帽衫。p.hood 为真时不画垂在脖子后面的帽子。 */
export function torsoFront(ctx, p, seed) {
  if (p.outfit === "uniform") return uniformFront(ctx, seed);
  const col = HIM.hoodie,
    dk = HIM.hoodieDark;
  if (!p.hood) {
    // 垂在脖子后面的帽子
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
  }
  shaded(
    ctx,
    () => blob(ctx, TORSO, seed + 1, 1.3),
    col,
    () => {
      // 右侧和胸下的硬边阴影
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

      // 胸前的大口袋和衣褶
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

  // 里面 T 恤的领口和帽绳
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

/** 她头顶连着刘海的那一片，盖在额头上，下沿是 BANGS_EDGE。 */
export const HER_BANGS = [
  [-132, -30],
  [-140, -86],
  [-98, -136],
  [0, -156],
  [98, -136],
  [140, -86],
  [130, -28],
  ...BANGS_EDGE.slice(1, -1),
];

/** 她贴着脸颊垂下来的一绺头发，画面左边的；右边那绺左右翻过来画。 */
export const HER_SIDE_LOCK = [
  [-128, -48],
  [-150, 20],
  [-146, 92],
  [-136, 124],
  [-112, 104],
  [-104, 40],
  [-108, -16],
];

/** 她每种眼神的 [睁开多少, 倾斜]，意思同 EYE_OPEN，都比他睁得大一点。 */
export const HER_EYE_OPEN = {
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

/** 她脸前面的头发：两侧发绺、刘海和高光；p.clip 为 false 时不戴发夹。 */
export function girlHairFront(ctx, p, seed) {
  // 两边贴着脸颊的发绺
  for (const side of [-1, 1]) {
    const pts = HER_SIDE_LOCK.map(([x, y]) => [x * side, y]);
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
    () => blob(ctx, HER_BANGS, seed + 20, 1.0),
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
  if (p.clip !== false) sunflowerClip(ctx, -98, -66, 0.92, seed + 40);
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
  if (p.freckles !== false) {
    for (const side of [-1, 1])
      for (let k = 0; k < 3; k++) {
        oval(ctx, side * (44 + k * 9) + fx, 64 + (k % 2) * 6, 2.2, 2.2, seed + 50 + k + side, 0.2);
        paint(ctx, "rgba(160,100,60,0.55)", null);
      }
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
  girlHairFront(ctx, p, seed + 80);
  if ((p.blush ?? 0) > 0.85) {
    // 害羞到冒热气
    ctx.save();
    ctx.globalAlpha *= (p.blush ?? 0) - 0.85 > 0 ? Math.min(1, ((p.blush ?? 0) - 0.85) * 6) : 0;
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

/** 她的上身正面：p.outfit 是 "uniform" 校服、"cardigan" 开衫配衬衫，不给就是睡衣。 */
export function girlTorsoFront(ctx, p, seed) {
  if (p.outfit === "uniform") {
    // 和男生同款的校服，窄一点
    ctx.save();
    ctx.scale(0.9, 1);
    uniformFront(ctx, seed);
    ctx.restore();
    return;
  }
  const pj = p.outfit !== "cardigan";
  const col = pj ? HER.pajamas : HER.cardigan,
    dk = pj ? HER.pajamasDark : HER.cardiganDark;
  const torso = TORSO.map(([x, y]) => [x * 0.9, y]);
  if (!pj) {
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
  }
  shaded(
    ctx,
    () => blob(ctx, torso, seed + 1, 1.3),
    col,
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
      if (pj) {
        // 睡衣上的小爱心
        for (let i = 0; i < 14; i++) {
          const hx = -90 + (i % 5) * 45 + (Math.floor(i / 5) % 2) * 22,
            hy = 220 + Math.floor(i / 5) * 70;
          blob(
            ctx,
            [
              [hx, hy + 3],
              [hx - 6, hy - 3],
              [hx - 9, hy + 1],
              [hx, hy + 10],
              [hx + 9, hy + 1],
              [hx + 6, hy - 3],
            ],
            seed + 10 + i,
            0.3,
          );
          paint(ctx, "rgba(255,255,255,0.75)", null);
        }
        inkLine(
          ctx,
          [
            [0, 172],
            [2, 300],
            [0, 430],
          ],
          seed + 30,
          2.4,
          dk,
        );
      } else {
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
      }
    },
    INK,
    6,
  );
  if (pj) {
    // 带滚边的翻领和扣子
    for (const side of [-1, 1]) {
      poly(
        ctx,
        [
          [side * 8, 158],
          [side * 60, 146],
          [side * 78, 176],
          [side * 30, 212],
        ],
        seed + 40 + side,
        0.8,
      );
      paint(ctx, HER.pajamasTrim, INK, 4);
    }
    for (let k = 0; k < 3; k++) {
      oval(ctx, 6, 250 + k * 60, 6, 6, seed + 44 + k, 0.3);
      paint(ctx, HER.pajamasTrim, INK, 2.4);
    }
  } else {
    // 衬衫的圆领和开衫的扣子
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
}

/** 按她穿的衣服返回袖子的三个颜色：[主色, 暗处, 袖口]。 */
export function girlSleeve(p) {
  if (p.outfit === "uniform") return [HIM.uniBlue, HIM.uniBlueDk, HIM.uniBlueDk];
  return p.outfit === "cardigan"
    ? [HER.cardigan, HER.cardiganDark, HER.cardiganDark]
    : [HER.pajamas, HER.pajamasDark, HER.pajamasTrim];
}

/** 画她的一条腿和袜子，从胯 hip 到脚踝 ankle，side 是 -1（画面左）或 1（右）。膝盖位置看 p.legs。 */
export function girlLeg(ctx, hip, ankle, side, p, seed) {
  const mode = p.legs ?? "stand";

  let knee;
  if (mode === "sit") knee = [hip[0] + side * 26, hip[1] + 120];
  else if (mode === "sitFloor") knee = [hip[0] + side * 40, hip[1] - 70];
  else if (mode === "kneel") knee = [hip[0] + side * 14, ankle[1] - 10];
  else [knee] = ik2(hip, ankle, 172, 168, side);
  const spine = sub([hip, knee, ankle]);
  {
    const uni = p.outfit === "uniform";
    const widths = [80, 72, 64, 58, 56];
    shaded(
      ctx,
      () => blob(ctx, tubePts(spine, widths, true, true), seed, 1.2),
      uni ? "#2b3550" : HER.pajamas,
      () => {
        blob(
          ctx,
          tubePts(
            spine.map(([x, y]) => [x + 16 * side, y]),
            widths.map((w) => w * 0.55),
            true,
            true,
          ),
          seed + 1,
          1,
        );
        paint(ctx, uni ? "#1f2740" : HER.pajamasDark, null);
      },
      INK,
      5.5,
    );
    // 袜子
    oval(ctx, ankle[0] + side * 4, ankle[1] + 18, 34, 22, seed + 3, 0.8);
    paint(ctx, "#f7e4ea", INK, 4.5);
    return;
  }
}

// ---------------------------------------------------------------- 给别处用的
/** 单独画一只手（特写用）：手腕在 (x, y)，s 是大小，ang 是手指朝向（弧度）；shape、mirror 同 hand，girl 为真时用她的肤色。 */
export function drawHand(ctx, x, y, s, ang, shape, mirror = false, seed = 1900, girl = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  hand(ctx, [0, 0], ang, shape, mirror, seed, girl ? HER.skin : HIM.skin);
  ctx.restore();
}

// ---------------------------------------------------------------- 入口
/**
 * 画一个主角，都是正面。(x, y) 是头的中心，s 是大小倍数。下文的长度都是乘 s 之前的单位，原点在头中心，y 向下：
 * 脸约宽 236、高 244，她站着的脚底约在 y = 820。“左”“右”都指画面上的左右。
 *
 * p 是姿势对象，字段都可以不给。
 *
 * 谁、画多少
 *   字段       能取的值（第一个是默认）          意思
 *   who        不给 | "girl"                     他 | 她
 *   outfit     不给 | "uniform"                  他穿帽衫，她穿睡衣 | 校服
 *              "cardigan"                        开衫配衬衫，只有她有
 *   body       "bust" | "full" | "head"          半身 | 全身（腿只有她有，他和半身一样） | 只画头
 *   view       不给 | "back"                     画手 | 不画手，别的还是正面
 *   seed       数字，默认 11                     手绘线条抖动的种子，换一个线条略有不同
 *
 * 表情
 *   eyes       默认 "sleepy"                     半睁
 *              "open" | "wide"                   睁开 | 睁大
 *              "shut" | "happy"                  闭着 | 笑眯成弧
 *              "sad" | "teary" | "tired" | "angry"  难过 | 含泪 | 快睁不开 | 生气
 *   brows      不给（按 eyes 配） | "flat"       自动 | 平
 *              "up" | "sad" | "worried" | "angry"   抬起 | 难过 | 担心 | 生气
 *   mouth      "frown" | "flat" | "wobble"       嘴角向下 | 抿直 | 发抖
 *              "bite" | "smile" | "o"            咬唇 | 微笑 | 小圆口
 *              "grin" | "laugh"                  露牙笑 | 露牙大笑
 *              "open" | "shout"                  张着嘴 | 张大嘴，都不露牙
 *   look       [x, y]，约 -1 到 1，默认 [0, 0]   眼珠看向哪边，x 正是右，y 正是下
 *   blush      0 到 1                            脸红。她至少 0.35，超过 0.6 有斜线，超过 0.85 冒热气
 *   tears      0 到 1                            眼泪，只有她有：越大越明显、流得越长
 *
 * 头
 *   turn       约 -1 到 1，默认 0                五官左右平移，像转头；正数向右
 *   tilt       弧度，默认 0                      歪头，正数顺时针
 *   headX      长度，默认 0                      只把头左右挪
 *   headY      长度，默认 0                      只把头上下挪，正数向下
 *   hair       不给 | "short"                    他的头发：蓬松的一大团 | 短发，露出额头
 *   wet        0 到 1，默认 0                    他的头发湿了多少，越湿高光越淡
 *   clip       不给 | false                      她戴向日葵发夹 | 不戴
 *   freckles   不给 | false                      她有雀斑 | 没有
 *
 * 胳膊和手（body 不是 "head" 时）
 *   arms       "down"                            垂在身侧（"custom" 也一样，手的位置由下面几个定）
 *              "phone" | "pockets"               两手在胸前拿手机 | 插兜（不画手）
 *              "carry" | "table"                 两手托在胸前 | 两手平放在身前
 *              "face" | "up"                     两手捧脸 | 两手举过头
 *              "reach" | "swing"                 右手往右伸 | 两手抬到两边，像抓着秋千绳
 *   handL/R    [x, y]                            指定手腕位置，盖过 arms
 *   shapeL/R   "relax" | "fist" | "hold"         放松 | 握拳 | 捏着东西
 *              "flat" | "open" | "hidden"        五指并拢伸平 | 张开 | 不画手
 *              （不给时用 arms 预设的手形）
 *   bendL/R    1 | -1                            肘往哪边弯，不给时用 arms 预设的
 *   elbowL/R   [x, y]                            直接指定肘的位置，盖过 bend
 *   thumbFlip  不给 | true                       两只手的拇指都换到另一边
 *
 * 腿（她，body 是 "full" 时）
 *   legs       "stand" | "sit"                   站 | 坐在椅子或床边
 *              "sitFloor" | "kneel"              坐在地上，膝盖立在身前 | 跪着
 *
 * 帽衫（只有他有）
 *   hood       不给 | true                       帽子垂在脖子后面 | 不画帽子
 *   walk       弧度，默认 0                      胸前两根帽绳摆到哪，加 2π 是一个来回
 *
 * 手里拿的东西（body 不是 "head" 时），都在上面说的单位里画
 *   holding    (ctx) => {}                       画在身子前面、袖子后面
 *   grip       (ctx) => {}                       画在袖子前面、手后面
 */
export function drawKid(ctx, x, y, s, p = {}) {
  const seed = p.seed ?? 11;
  const body = p.body ?? "bust";
  const back = p.view === "back";
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  if (body !== "head") {
    const legsInFront = p.legs === "sitFloor";
    const girl = p.who === "girl";
    const drawLegs = () => {
      if (body !== "full") return;
      const [la, ra] = legSpecs(p);
      if (girl) {
        girlLeg(ctx, [-50, 430], la, -1, p, seed + 200);
        girlLeg(ctx, [50, 430], ra, 1, p, seed + 210);
      }
    };
    if (!legsInFront) drawLegs();
    // 脖子
    blob(
      ctx,
      girl
        ? [
            [-30, 96],
            [30, 96],
            [34, 168],
            [-34, 168],
          ]
        : [
            [-36, 96],
            [36, 96],
            [40, 168],
            [-40, 168],
          ],
      seed + 220,
      1,
    );
    paint(ctx, girl ? HER.skinShade : HIM.skinShade, INK, 5);
    if (girl) {
      girlTorsoFront(ctx, p, seed + 230);
    } else {
      torsoFront(ctx, p, seed + 230);
    }
    if (legsInFront) drawLegs();

    p.holding?.(ctx);
    const [L, R] = armSpecs(p);
    const sx = girl ? 92 : 100;
    const al = sleeveArm(ctx, [-sx, 192], L, -1, p, seed + 260);
    const ar = sleeveArm(ctx, [sx, 192], R, 1, p, seed + 270);
    p.grip?.(ctx);
    const sk = girl ? HER.skin : HIM.skin;
    if (!back) {
      hand(ctx, al.wrist, al.ang, L.shape, !p.thumbFlip, seed + 280, sk);
      hand(ctx, ar.wrist, ar.ang, R.shape, !!p.thumbFlip, seed + 290, sk);
    }
  }
  headFront(ctx, p, seed);
  ctx.restore();
}
