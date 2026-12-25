// 主角“他”的画法：头、表情、手、胳膊、腿和帽衫。要改他的长相、衣服或加新姿势、新表情，改这里。
import {
  addBlob,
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
import { HIM, INK } from "./look.js";

// ---------------------------------------------------------------- 头的形状（坐标原点是头的中心，y 向下）
/** 他的脸的轮廓，正面看，从左上角往下绕一圈。 */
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

/** 他那团头发的外轮廓：正面垫在脸后面，背面看就是整个后脑勺。 */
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

/** 盖在脸上面的那片头发：外圈是 MOP，下沿是刘海。 */
export const HAIR_CAP = [...MOP, ...FRINGE.slice(1, -1)];

/** 头发上撒的深色短线，当质感。每项是 [x, y, 角度]。 */
export const DASHES = Array.from({ length: 34 }, (_, i) => [
  -150 + hash(i * 3.17 + 1) * 310,
  -196 + hash(i * 5.31 + 2) * 170,
  -0.4 + hash(i * 7.77 + 3) * 0.8 + (hash(i * 9.1) > 0.5 ? Math.PI / 2 : 0),
]);

/** 点 (x, y)（头的坐标系）是不是在头发里面，按椭圆粗略判断。短线只画在里面。 */
export function inHairCap(x, y) {
  return ((x - 6) / 150) ** 2 + ((y + 70) / 128) ** 2 < 1 && y < -46;
}

// ---------------------------------------------------------------- 眼睛、眉毛、嘴
/** 每种睁着的眼睛的样子：[睁开多少, 倾斜]。倾斜是正数时靠鼻子的一头抬高，显得难过。 */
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
 * 画一只眼睛，中心在 (cx, cy)，side 是 -1（画面左边）或 1（右边），在头的坐标系里调用。
 * p.eyes 是样子（EYE_OPEN 里的名字，或 "shut"、"happy"），p.look 是眼珠看向 [x, y]，各约 -1 到 1。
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
  const [open, slant0] = EYE_OPEN[st] ?? EYE_OPEN.sleepy;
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
  const ir = st === "wide" ? 15 : 16;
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
  // 眼袋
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
  ctx.strokeStyle = HIM.hairDark;
  ctx.lineWidth = 7;
  ctx.stroke();
}

/**
 * 画嘴，在头的坐标系里调用。p.mouth 是 "frown"（默认）、"flat"、"wobble"、"smile"、"o"、"blow"、"grin"、"laugh"、"open"、"shout"。
 * mx 是嘴中心的横坐标，纵坐标固定在头中心下面 100。
 */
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
    case "blow":
      // 嘟起嘴、鼓起腮帮（吹蜡烛）
      oval(ctx, x, y + 2, 7, 8, seed, 0.5);
      paint(ctx, "#6b2c2c", INK, 3.4);
      for (const side of [-1, 1]) {
        oval(ctx, x + side * 56, y - 16, 22, 16, seed + 2 + side, 0.8);
        paint(ctx, "rgba(240,150,140,0.35)", null);
      }
      break;
    case "grin":
    case "laugh":
    case "open":
    case "shout": {
      const big = m === "laugh" || m === "shout";
      const pts =
        m === "open"
          ? [
              [x - 18, y + 2],
              [x - 6, y - 4],
              [x + 8, y - 4],
              [x + 18, y + 2],
              [x + 12, y + 18],
              [x - 12, y + 18],
            ]
          : [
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
/** 画他头发上的纹理：分绺的线、高光和短线。在头的坐标系里、剪在头发轮廓内调用；wet 是 0 到 1 的湿度，越湿高光越淡。 */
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
 * 画他正面的头：头发、耳朵、脸、五官，以及泪、奶油、兜帽、耳机、生日帽。原点是头的中心。
 * p 的字段见 drawKid 上面的表里“表情”“头”“头上、脸上的东西”三段。
 */
export function headFront(ctx, p, seed) {
  const wet = p.wet ?? 0;
  const turn = p.turn ?? 0;
  const fx = turn * 20; // 转头时五官平移多少
  ctx.save();
  ctx.translate(p.headX ?? 0, p.headY ?? 0);
  ctx.rotate(p.tilt ?? 0);
  if (p.hood) hoodBehind(ctx, seed + 130);
  else {
    poly(ctx, MOP, seed + 70, 1.4);
    paint(ctx, HIM.hairDark, INK, 6);
  }
  // 耳朵（转头时一侧往里收一点）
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
      // 刘海在额头上的影子，沿刘海下沿的一条锯齿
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
  // 鼻子和鼻影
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
  if (p.cake) cakeCream(ctx, p.cake, p, seed + 140);
  // 前面的头发和刘海。戴着兜帽时只露出帽口里面的部分
  if (p.hood) {
    ctx.save();
    blob(ctx, HOOD_HOLE, seed + 131, 1.4);
    ctx.clip();
    shaded(
      ctx,
      () => poly(ctx, HAIR_CAP, seed + 71, 1.4),
      HIM.hair,
      () => hairTexture(ctx, seed + 72, wet),
      INK,
      5.5,
    );
    ctx.restore();
    hoodRim(ctx, seed + 130);
  } else
    shaded(
      ctx,
      () => poly(ctx, HAIR_CAP, seed + 71, 1.4),
      HIM.hair,
      () => hairTexture(ctx, seed + 72, wet),
      INK,
      5.5,
    );
  if (p.earbuds !== false) {
    for (const side of [-1, 1]) {
      oval(ctx, side * 118, 44, 11, 11, seed + 110 + side, 0.5);
      paint(ctx, "#fafafa", INK, 3);
    }
  }
  if (p.hat) partyHat(ctx, seed + 120);
  ctx.restore();
}

/** 生日尖帽，戴在他头顶偏左，带一根下巴上的细绳。在头的坐标系里调用。 */
export function partyHat(ctx, seed) {
  ctx.save();
  ctx.translate(-34, -176);
  ctx.rotate(-0.26);
  const cone = [
    [-66, 34],
    [0, -160],
    [66, 34],
  ];
  shaded(
    ctx,
    () => poly(ctx, cone, seed, 1.1),
    "#ff6fa2",
    () => {
      ctx.strokeStyle = "#ffe05a";
      ctx.lineWidth = 16;
      for (let i = -3; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(-90, -150 + i * 44);
        ctx.lineTo(90, -108 + i * 44);
        ctx.stroke();
      }
    },
    INK,
    5,
  );
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    oval(ctx, Math.cos(a) * 12, -162 + Math.sin(a) * 12, 12, 12, seed + i, 0.8);
    paint(ctx, "#fff7c2", INK, 2.5);
  }
  ctx.restore();
  inkLine(
    ctx,
    [
      [-96, -120],
      [-126, -20],
      [-112, 60],
      [-62, 122],
    ],
    seed + 9,
    1.6,
    "#555",
  );
}

/** 戴起来的兜帽的外形，比头大一圈。 */
export const HOOD_BACK = [
  [-184, 70],
  [-198, -90],
  [-132, -222],
  [0, -256],
  [132, -222],
  [198, -90],
  [184, 70],
  [160, 190],
  [-160, 190],
];

/** 兜帽露脸的帽口：脸和刘海从这个洞里露出来，外面一圈是帽边。 */
export const HOOD_HOLE = [
  [-126, 70],
  [-134, -36],
  [-96, -126],
  [0, -150],
  [96, -126],
  [134, -36],
  [126, 70],
  [108, 146],
  [0, 166],
  [-108, 146],
];

/** 兜帽在头后面的那一层，画在脸之前。 */
export function hoodBehind(ctx, seed) {
  blob(ctx, HOOD_BACK, seed, 1.8);
  paint(ctx, HIM.hoodieDark, INK, 5.5);
}

/** 兜帽围着脸的那一圈（帽口是空的），画在脸和刘海之后。 */
export function hoodRim(ctx, seed) {
  ctx.beginPath();
  addBlob(ctx, HOOD_BACK, seed, 1.8);
  addBlob(ctx, HOOD_HOLE, seed + 1, 1.4);
  ctx.fillStyle = HIM.hoodie;
  ctx.fill("evenodd");
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = INK;
  ctx.lineJoin = "round";
  ctx.stroke();
  inkLine(
    ctx,
    [
      [-150, 50],
      [-164, -80],
      [-110, -186],
    ],
    seed + 3,
    3,
    HIM.hoodieDark,
  );
  inkLine(
    ctx,
    [
      [150, 60],
      [162, -70],
      [118, -180],
    ],
    seed + 4,
    3,
    HIM.hoodieDark,
  );
}

/** 画糊在脸下半部的奶油和上面的彩色点，在头的坐标系里调用。k 从 0 到 1 是奶油从无到有。 */
export function cakeCream(ctx, k, p, seed) {
  ctx.save();
  ctx.globalAlpha *= Math.min(1, k * 1.4);
  blob(
    ctx,
    [
      [-110, 40],
      [-70, 0 - 10 * k],
      [-20, 20],
      [20, 50],
      [70, 30],
      [112, 70],
      [90, 126],
      [30, 132],
      [-40, 116],
      [-100, 106],
    ],
    seed,
    3,
  );
  paint(ctx, "#fff8f0", "#e7d6c8", 3);
  for (let i = 0; i < 6; i++) {
    oval(ctx, -70 + i * 28, 50 + (i % 2) * 40, 9, 9, seed + 10 + i, 1);
    paint(ctx, i % 2 ? "#ff7aa8" : "#ffd84a", null);
  }
  ctx.restore();
  // 眼睛和嘴再画一遍盖在奶油上，免得看不清表情；p 没指定时是笑的
  eye(ctx, -50, 36, -1, { ...p, eyes: p.eyes ?? "happy" }, seed + 20);
  eye(ctx, 50, 36, 1, { ...p, eyes: p.eyes ?? "happy" }, seed + 21);
  mouth(ctx, { ...p, mouth: p.mouth ?? "laugh" }, seed + 22, 6);
}

/** 画他背面的头：耳朵、后颈、整团头发，p.hat 时加生日帽。原点是头的中心。 */
export function headBack(ctx, p, seed) {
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
  // 从背后看头发是一整团，后颈处是几个尖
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
  if (p.hat) partyHat(ctx, seed + 120);
  ctx.restore();
}

// ---------------------------------------------------------------- 手
/**
 * 画一只手。w 是手腕位置，ang 是手指朝向（弧度，0 朝右，正数往下转），mirror 为真时拇指换到另一边（画面左边那只手用）。
 * shape："relax" 放松、"fist" 握拳、"hold" 捏着东西、"flat" 五指并拢伸平、"open" 张开、"hidden" 不画。
 */
export function hand(ctx, w, ang, shape, mirror, seed) {
  if (shape === "hidden") return;
  ctx.save();
  ctx.translate(w[0], w[1]);
  ctx.rotate(ang);
  if (mirror) ctx.scale(1, -1);
  const draw = (pts, sd) => {
    blob(ctx, pts, sd, 0.8);
  };
  if (shape === "open" || shape === "flat") {
    // 手掌和手指；flat 时手指并拢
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
    ctx.fillStyle = HIM.skin;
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
    ctx.fillStyle = HIM.skin;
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
 * 按 p.arms 定两只手，返回 [画面左, 画面右]，每项是 { wrist, bend, shape }；bend 是手肘往哪边弯。
 * p.arms："down"（默认）、"phone"、"pockets"、"carry"、"reach"、"face"、"table"、"swing"、"up"。p.handL/R、shapeL/R、bendL/R 盖过预设。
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
  return [L, R];
}

/**
 * 画他的一只袖子和袖口。side 是 -1 或 1，spec 是 armSpecs 给的一项。
 * 返回手腕位置和前臂方向（弧度），用来画手。
 */
export function sleeveArm(ctx, shoulder, spec, side, seed) {
  const col = HIM.hoodie,
    dk = HIM.hoodieDark;
  const [elbow, wrist] = ik2(shoulder, spec.wrist, 142, 134, spec.bend);
  // 袖筒在手腕前一点收住，后面接袖口
  const cuffStart = lerp2(elbow, wrist, 0.86);
  const spine = sub([shoulder, elbow, cuffStart]);
  const widths = [60, 56, 52, 48, 45];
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
  // 手肘的褶子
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

/**
 * 算两只脚踝的位置，返回 [画面左, 画面右]。p.legs："stand"（默认）、"walk"、"run"、"sit"、"sitFloor"、"kneel"。
 * p.walk 是步子走到哪，弧度，只在走和跑时有用。
 */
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
  } else if (mode === "sitFloor") {
    L = [-72, 566];
    R = [72, 566];
  } else if (mode === "kneel") {
    L = [-70, 650];
    R = [70, 650];
  }
  return [L, R];
}

/** 画他的一条腿：裤腿和球鞋。hip、ankle 是胯和脚踝，side 是 -1 或 1；跪着时不画鞋。 */
export function pantsLeg(ctx, hip, ankle, side, p, seed) {
  const mode = p.legs ?? "stand";
  let knee;
  if (mode === "sit") knee = [hip[0] + side * 30, hip[1] + 120];
  else if (mode === "sitFloor") knee = [hip[0] + side * 44, hip[1] - 70];
  else if (mode === "kneel") knee = [hip[0] + side * 16, ankle[1] - 10];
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
  if (mode === "kneel") return;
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
/** 帽衫的轮廓，正面和背面一样，从领口绕一圈。 */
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

/** 画他正面的上身：帽衫、口袋、领口和帽绳。没戴兜帽时，兜帽垂在脖子后面；帽绳跟着 p.walk 摆。 */
export function torsoFront(ctx, p, seed) {
  const col = HIM.hoodie,
    dk = HIM.hoodieDark;
  if (!p.hood) {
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
  }
  shaded(
    ctx,
    () => blob(ctx, TORSO, seed + 1, 1.3),
    col,
    () => {
      // 右侧的硬边阴影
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

/** 画他背面的上身：帽衫，兜帽平铺在上背。坐标原点同样是头的中心。 */
export function torsoBack(ctx, p, seed) {
  const col = HIM.hoodie,
    dk = HIM.hoodieDark;
  shaded(
    ctx,
    () => blob(ctx, TORSO, seed + 1, 1.3),
    col,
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

// ---------------------------------------------------------------- 给别处用的
/** 单独画一只手（特写用）：手腕在 (x, y)，s 是大小，ang 是手指朝向（弧度）；其余同 hand。 */
export function drawHand(ctx, x, y, s, ang, shape, mirror, seed) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  hand(ctx, [0, 0], ang, shape, mirror, seed);
  ctx.restore();
}

/**
 * 画他。(x, y) 是头的中心，s 是大小倍数。下文的长度都是乘 s 之前的单位，原点在头中心，y 向下：
 * 脸约宽 236、高 244，站着的脚底约在 y = 826。“左”“右”都指画面上的左右，背面视角也一样。
 *
 * p 是姿势对象，字段都可以不给。
 *
 * 画多少
 *   字段       能取的值（第一个是默认）          意思
 *   body       "bust" | "full" | "head"          半身 | 全身（才画腿） | 只画头
 *   view       不给 | "back"                     正面 | 背面
 *   seed       数字，默认 11                     手绘线条抖动的种子，换一个线条略有不同
 *
 * 表情（正面才看得到）
 *   eyes       "sleepy" | "open" | "wide"        半睁 | 睁开 | 睁大
 *              "shut" | "happy"                  闭着 | 笑眯成弧
 *              "sad" | "teary"                   难过 | 含泪
 *              "tired" | "angry"                 快睁不开 | 生气
 *   brows      不给 | "flat"                     按 eyes 配 | 平
 *              "up" | "sad" | "worried" | "angry"   抬起 | 难过 | 担心 | 生气
 *   mouth      "frown" | "flat" | "wobble"       嘴角向下 | 抿直 | 发抖
 *              "smile" | "grin" | "laugh"        微笑 | 露牙笑 | 大笑
 *              "o" | "open" | "shout"            小圆口 | 张着嘴 | 张大嘴喊
 *              "blow"                            嘟起嘴、鼓着腮帮，吹蜡烛
 *   look       [x, y]，约 -1 到 1，默认 [0, 0]   眼珠看向哪边，x 正是右，y 正是下；闭眼、笑眯时没有用
 *   blush      0 到 1，默认 0                    脸红
 *   tears      0 到 1，默认 0                    流下来的眼泪：越大越明显、流得越长
 *
 * 头
 *   turn       约 -1 到 1，默认 0                五官左右平移，像转头，正数向右；正面才有用
 *   tilt       弧度，默认 0                      歪头，正数顺时针
 *   headX      长度，默认 0                      只把头左右挪，正数向右
 *   headY      长度，默认 0                      只把头上下挪，正数向下
 *
 * 头上、脸上的东西
 *   hat        不给 | true                       戴生日尖帽，正面背面都画
 *   hood       不给 | true                       兜帽戴起来，只有正面；背面视角兜帽总是垂着
 *   earbuds    true | false                      戴耳机 | 不戴；背面视角不画。耳机线 body 是 "head" 时不画
 *   cake       0 到 1，默认 0                    脸上糊的奶油，从无到有，只有正面。奶油上会再画一遍眼睛和嘴：
 *                                                不给 eyes、mouth 时是笑的；不跟着 turn 挪，所以 turn 用 0
 *   wet        0 到 1，默认 0                    头发湿了，越湿高光越淡，只有正面
 *
 * 胳膊和手（body 不是 "head" 时）
 *   arms       "down" | "pockets"                垂在身侧 | 插兜（不画手）
 *              "phone" | "carry"                 两手在胸前拿手机 | 两手在胸前托着东西
 *              "table" | "face"                  两手平放在身前的桌上 | 两手托着下巴
 *              "reach" | "swing"                 右手往旁边伸出去 | 两手举在肩膀两边，抓着东西
 *              "up"                              两手举过头顶
 *   handL/R    [x, y]                            指定手腕位置，盖过 arms
 *   shapeL/R   "relax" | "fist" | "hold"         放松 | 握拳 | 捏着东西
 *              "flat" | "open" | "hidden"        五指并拢伸平 | 张开 | 不画手
 *              （不给时用 arms 预设的手形；背面视角除 "hidden" 外都画成放松）
 *   bendL/R    1 | -1                            肘往哪边弯，不给时用 arms 预设的
 *
 * 腿（body 是 "full" 时）
 *   legs       "stand" | "walk" | "run"          站 | 走 | 跑
 *              "sit" | "sitFloor" | "kneel"      坐椅子 | 坐在地上，腿画在身子前面 | 跪着，不画鞋
 *   walk       弧度，默认 0                      走和跑的步子走到哪，加 2π 是左右各一步。
 *                                                正面的帽绳也跟着它摆，半身也有用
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
    const drawLegs = () => {
      if (body !== "full") return;
      const [la, ra] = legSpecs(p);
      pantsLeg(ctx, [-54, 430], la, -1, p, seed + 200);
      pantsLeg(ctx, [54, 430], ra, 1, p, seed + 210);
    };
    if (!legsInFront) drawLegs();
    // 脖子
    blob(
      ctx,
      [
        [-36, 96],
        [36, 96],
        [40, 168],
        [-40, 168],
      ],
      seed + 220,
      1,
    );
    paint(ctx, HIM.skinShade, INK, 5);
    if (back) torsoBack(ctx, p, seed + 230);
    else torsoFront(ctx, p, seed + 230);
    if (legsInFront) drawLegs();
    if (p.earbuds !== false && !back) {
      const hy = p.headY ?? 0;
      inkLine(
        ctx,
        [
          [-118, 56 + hy],
          [-104, 170],
          [-40, 300],
          [0, 336],
        ],
        seed + 250,
        2.4,
        "#111",
      );
      inkLine(
        ctx,
        [
          [118, 56 + hy],
          [104, 170],
          [40, 300],
          [0, 336],
        ],
        seed + 251,
        2.4,
        "#111",
      );
      blob(
        ctx,
        [
          [-14, 336],
          [14, 336],
          [14, 380],
          [-14, 380],
        ],
        seed + 252,
        0.6,
      );
      paint(ctx, "#f2f2f2", INK, 3);
    }
    p.holding?.(ctx);
    const [L, R] = armSpecs(p);
    const al = sleeveArm(ctx, [-100, 192], L, -1, seed + 260);
    const ar = sleeveArm(ctx, [100, 192], R, 1, seed + 270);
    p.grip?.(ctx);
    if (!back) {
      hand(ctx, al.wrist, al.ang, L.shape, true, seed + 280);
      hand(ctx, ar.wrist, ar.ang, R.shape, false, seed + 290);
    } else {
      hand(ctx, al.wrist, al.ang, L.shape === "hidden" ? "hidden" : "relax", false, seed + 280);
      hand(ctx, ar.wrist, ar.ang, R.shape === "hidden" ? "hidden" : "relax", true, seed + 290);
    }
  }
  if (back) headBack(ctx, p, seed);
  else headFront(ctx, p, seed);
  ctx.restore();
}
