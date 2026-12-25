// 同学的画法：发型、脸、上衣和手臂，入口是 drawPerson。
// 要改同学的样子，或者给他们加发型、表情时，来这里改。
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
import { drawHand } from "./kid.js";
import { HIM, INK } from "./look.js";

/** 把 "#rrggbb" 颜色调暗，返回 rgb() 字符串。k 是保留的亮度，1 是原色，0 是黑。 */
export function darker(hex, k = 0.75) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (sh) => Math.round(((n >> sh) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

// ---------------------------------------------------------------- 头
export const FACE = [
  [-50, -88],
  [-86, -60],
  [-98, -14],
  [-96, 30],
  [-86, 64],
  [-66, 88],
  [-34, 102],
  [0, 106],
  [34, 101],
  [66, 86],
  [86, 62],
  [96, 28],
  [98, -14],
  [86, -60],
  [50, -88],
  [0, -96],
];

/** 脸后面的头发，只有 p.hair 是 "bob"（短发齐到下巴）时才有。原点在头中心。 */
export function hairBack(ctx, p, seed) {
  if (p.hair !== "bob") return;
  const hc = p.hairColor;
  const sh = darker(hc, 0.7);
  shaded(
    ctx,
    () =>
      blob(
        ctx,
        [
          [-102, -20],
          [-110, 70],
          [-92, 112],
          [92, 112],
          [110, 70],
          [102, -20],
          [0, -114],
        ],
        seed,
        1.8,
      ),
    hc,
    () => {
      inkLine(
        ctx,
        [
          [-90, 20],
          [-96, 100],
        ],
        seed + 1,
        2.4,
        sh,
      );
      inkLine(
        ctx,
        [
          [90, 20],
          [96, 100],
        ],
        seed + 2,
        2.4,
        sh,
      );
    },
    INK,
    5,
  );
}

/** 脸前面的头发。p.hair 是 "short"（翘起的短发）、"buzz"（寸头）、"bob"（齐刘海）。 */
export function hairFront(ctx, p, seed) {
  const hc = p.hairColor;
  const sh = darker(hc, 0.65);
  const hi = "rgba(255,255,255,0.18)";
  const locks = (n, y0) => {
    for (let i = 0; i < n; i++) {
      const x = -70 + (i * 140) / Math.max(1, n - 1);
      inkLine(
        ctx,
        [
          [x * 0.6, y0 - 60],
          [x * 0.85, y0 - 30],
          [x, y0],
        ],
        seed + 10 + i,
        2.4,
        sh,
      );
    }
  };
  switch (p.hair) {
    case "short":
      shaded(
        ctx,
        () =>
          poly(
            ctx,
            [
              [-96, 4],
              [-104, -50],
              [-74, -98],
              [-20, -116],
              [42, -110],
              [92, -80],
              [104, -30],
              [98, 6],
              [76, -26],
              [52, -12],
              [36, -36],
              [8, -14],
              [-14, -36],
              [-40, -14],
              [-60, -36],
              [-78, -8],
            ],
            seed,
            1.3,
          ),
        hc,
        () => {
          locks(5, -22);
          inkLine(
            ctx,
            [
              [-60, -86],
              [-20, -100],
              [20, -98],
            ],
            seed + 30,
            5,
            hi,
          );
        },
        INK,
        5,
      );
      break;
    case "buzz":
      shaded(
        ctx,
        () =>
          blob(
            ctx,
            [
              [-90, -22],
              [-80, -82],
              [0, -104],
              [80, -82],
              [90, -22],
              [40, -54],
              [-40, -54],
            ],
            seed,
            1.1,
          ),
        hc,
        () => {
          for (let i = 0; i < 14; i++) {
            const x = -70 + hash(seed + i) * 140,
              y = -90 + hash(seed + i * 2) * 40;
            inkLine(
              ctx,
              [
                [x, y],
                [x + 3, y + 5],
              ],
              seed + 40 + i,
              2,
              sh,
            );
          }
        },
        INK,
        4,
      );
      break;
    default:
      shaded(
        ctx,
        () =>
          blob(
            ctx,
            [
              [-100, 10],
              [-100, -60],
              [-50, -106],
              [20, -112],
              [86, -86],
              [104, -20],
              [100, 10],
              [70, -40],
              [10, -30],
              [-50, -46],
            ],
            seed,
            1.3,
          ),
        hc,
        () => {
          locks(4, -36);
          inkLine(
            ctx,
            [
              [-60, -86],
              [-20, -100],
              [20, -98],
            ],
            seed + 30,
            5,
            hi,
          );
        },
        INK,
        5,
      );
  }
}

/** 画一只眼睛，side 是 -1（画面左）或 1（右）。p.face 是 "smile" 或 "laugh" 时眯成弧。 */
export function personEye(ctx, cx, cy, side, p, seed) {
  const f = p.face;
  if (f === "laugh" || f === "smile") {
    // 笑眯成弧
    inkLine(
      ctx,
      [
        [cx - 18, cy + 6],
        [cx, cy - 6],
        [cx + 18, cy + 6],
      ],
      seed,
      4.6,
    );
    return;
  }
  const open = f === "o" ? 1 : f === "sad" ? 0.6 : 0.8;
  const up = [
    [cx - 20 * side, cy + 2],
    [cx - 8 * side, cy - 15 * open],
    [cx + 10 * side, cy - 15 * open],
    [cx + 20 * side, cy + 2],
  ];
  const lo = [
    [cx + 20 * side, cy + 3],
    [cx + 8 * side, cy + 11],
    [cx - 8 * side, cy + 11],
    [cx - 20 * side, cy + 3],
  ];
  ctx.save();
  blob(ctx, [...up, ...lo], seed, 0.5);
  ctx.fillStyle = "#f7f3ea";
  ctx.fill();
  ctx.clip();
  const lx = (p.turn ?? 0) * 6;
  ctx.fillStyle = "#3a2a20";
  ctx.beginPath();
  ctx.arc(cx + lx, cy + 2, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(cx + lx, cy + 2, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(cx + lx - 3.5, cy - 2, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  curve(ctx, up, seed + 1, 0.5);
  paint(ctx, null, INK, 4.6);
  inkLine(ctx, [lo[0], lo[1], lo[2]], seed + 2, 2);
}

/** 画眉毛、眼睛、鼻子、腮红和嘴。p.face 决定表情，p.turn 让五官左右平移。 */
export function face(ctx, p, seed) {
  const f = p.face;
  const tx = (p.turn ?? 0) * 26;
  const sad = f === "sad";
  // 眉毛
  for (const side of [-1, 1]) {
    const cx = tx + side * 38;
    const yi = sad ? -30 : -24,
      yo = sad ? -18 : -26;
    curve(
      ctx,
      [
        [cx - 14 * side, yi],
        [cx, (yi + yo) / 2 - 3],
        [cx + 16 * side, yo],
      ],
      seed + 20 + side,
      0.6,
    );
    ctx.lineCap = "round";
    ctx.strokeStyle = darker(p.hairColor, 0.8);
    ctx.lineWidth = 6;
    ctx.stroke();
    personEye(ctx, cx, 4, side, p, seed + 30 + side * 3);
  }
  // 鼻子
  inkLine(
    ctx,
    [
      [tx + 2, 22],
      [tx + 10, 36],
      [tx + 2, 42],
    ],
    seed + 40,
    3,
  );
  // 腮红
  for (const side of [-1, 1]) {
    oval(ctx, tx + side * 54, 40, 15, 8, seed + 41 + side, 0.6);
    paint(ctx, "rgba(240,120,120,0.35)", null);
  }
  // 嘴
  if (f === "laugh") {
    blob(
      ctx,
      [
        [tx - 26, 56],
        [tx + 26, 56],
        [tx + 16, 82],
        [tx - 16, 82],
      ],
      seed + 50,
      0.8,
    );
    paint(ctx, "#5e2228", INK, 4);
    ctx.save();
    blob(
      ctx,
      [
        [tx - 26, 56],
        [tx + 26, 56],
        [tx + 16, 82],
        [tx - 16, 82],
      ],
      seed + 50,
      0.8,
    );
    ctx.clip();
    ctx.fillStyle = "#fffaf0";
    ctx.fillRect(tx - 30, 52, 60, 9);
    ctx.restore();
  } else if (f === "o") {
    oval(ctx, tx, 66, 9, 12, seed + 51, 0.6);
    paint(ctx, "#5e2228", INK, 3.5);
  } else if (f === "smile") {
    inkLine(
      ctx,
      [
        [tx - 20, 58],
        [tx - 6, 68],
        [tx + 8, 68],
        [tx + 20, 58],
      ],
      seed + 52,
      4,
    );
  } else if (sad) {
    inkLine(
      ctx,
      [
        [tx - 14, 68],
        [tx, 62],
        [tx + 14, 68],
      ],
      seed + 53,
      4,
    );
  } else
    inkLine(
      ctx,
      [
        [tx - 12, 64],
        [tx + 12, 64],
      ],
      seed + 54,
      4,
    );
}

// ---------------------------------------------------------------- 身体
/** 画一只袖子。t 是手腕位置 wrist 和肘弯向 bend；返回手腕和前臂方向，用来画手。 */
export function sleeve(ctx, shoulder, t, color, seed) {
  const [elbow, wrist] = ik2(shoulder, t.wrist, 128, 124, t.bend);
  const spine = [shoulder, lerp2(shoulder, elbow, 0.5), elbow, lerp2(elbow, wrist, 0.5), wrist];
  shaded(
    ctx,
    () => blob(ctx, tubePts(spine, [54, 50, 46, 42, 40], true, true), seed, 1),
    color,
    () => {
      blob(
        ctx,
        tubePts(
          spine.map(([x, y]) => [x + 12, y + 4]),
          [34, 30, 28, 26, 24],
          true,
          true,
        ),
        seed + 1,
        1,
      );
      paint(ctx, darker(color, 0.82), null);
    },
    INK,
    5,
  );
  inkLine(
    ctx,
    [lerp2(elbow, shoulder, 0.15), elbow, lerp2(elbow, wrist, 0.15)],
    seed + 2,
    2.2,
    "rgba(0,0,0,0.25)",
  );
  return { wrist, ang: Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]) };
}

/** 坐着的一条腿和鞋，side 是 -1（画面左）或 1（右）。平时被课桌挡着，人被挪开才画。 */
function sittingLeg(ctx, side, seed) {
  const hip = [side * 46, 350],
    knee = [side * 60, 450],
    foot = [side * 70, 560];
  shaded(
    ctx,
    () => blob(ctx, tubePts([hip, knee, foot], [80, 66, 58], true, true), seed, 1.2),
    "#334455",
    () => {
      blob(
        ctx,
        tubePts(
          [hip, knee, foot].map(([x, y]) => [x + 14, y]),
          [40, 34, 30],
          true,
          true,
        ),
        seed + 2,
        1,
      );
      paint(ctx, "rgba(0,0,0,0.18)", null);
    },
    INK,
    5,
  );
  blob(
    ctx,
    [
      [foot[0] - 40, foot[1] + 10],
      [foot[0] + 6 * side, foot[1] - 8],
      [foot[0] + 46, foot[1] + 12],
      [foot[0] + 30, foot[1] + 30],
      [foot[0] - 34, foot[1] + 30],
    ],
    seed + 4,
    0.9,
  );
  paint(ctx, "#1d1b1c", INK, 4.5);
}

/**
 * 画一个同学，头中心在 (x, y)，s 是大小倍数。下面的长度是乘 s 之前的单位，原点在头中心，y 向下。
 *
 * p 的字段：
 *   body       "bust" 只画上半身；"full" 连坐着的腿
 *   face       "smile" | "laugh" | "o" | "sad" | "flat"（平嘴睁眼）
 *   turn       约 -1 到 1，五官左右平移
 *   tilt       歪头，弧度
 *   hair       "short" | "buzz" | "bob"
 *   hairColor、top   头发和上衣的颜色，写成 "#rrggbb"
 *   handL      [x, y] 画面左边那只手的手腕，不给就垂着；配合 bendL（1 或 -1）和 shapeL（手形同 kid.js 的 hand）
 *   seed       线条抖动的种子，每个人不一样
 */
export function drawPerson(ctx, x, y, s, p) {
  const { seed, top } = p;
  const skin = HIM.skin;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  if (p.body === "full") for (const side of [-1, 1]) sittingLeg(ctx, side, seed + side);
  // 脖子
  blob(
    ctx,
    [
      [-30, 80],
      [30, 80],
      [34, 140],
      [-34, 140],
    ],
    seed + 9,
    0.8,
  );
  paint(ctx, darker(skin, 0.92), INK, 4.5);
  // 上衣
  const torso = [
    [-60, 124],
    [-96, 140],
    [-108, 220],
    [-104, 350],
    [0, 360],
    [104, 350],
    [108, 220],
    [96, 140],
    [60, 124],
    [0, 134],
  ];
  shaded(
    ctx,
    () => blob(ctx, torso, seed + 10, 1.2),
    top,
    () => {
      blob(
        ctx,
        [
          [50, 124],
          [120, 150],
          [120, 380],
          [60, 380],
          [74, 240],
        ],
        seed + 11,
        1.2,
      );
      paint(ctx, "rgba(0,0,0,0.16)", null);
    },
    INK,
    5.5,
  );
  const al = sleeve(
    ctx,
    [-90, 156],
    { wrist: p.handL ?? [-112, 352], bend: p.bendL ?? -1 },
    top,
    seed + 22,
  );
  const ar = sleeve(ctx, [90, 156], { wrist: [112, 352], bend: 1 }, top, seed + 26);
  drawHand(ctx, al.wrist[0], al.wrist[1], 0.86, al.ang, p.shapeL ?? "relax", true, seed + 30);
  drawHand(ctx, ar.wrist[0], ar.wrist[1], 0.86, ar.ang, "relax", false, seed + 31);
  // 头
  ctx.save();
  ctx.rotate(p.tilt ?? 0);
  hairBack(ctx, p, seed + 40);
  for (const side of [-1, 1]) {
    oval(ctx, side * 96, 14, 14, 21, seed + 44 + side, 0.8);
    paint(ctx, skin, INK, 4);
  }
  shaded(
    ctx,
    () => blob(ctx, FACE, seed + 50, 1.1),
    skin,
    () => {
      blob(
        ctx,
        [
          [50, 106],
          [90, 64],
          [104, 10],
          [120, 80],
          [70, 130],
        ],
        seed + 51,
        1,
      );
      paint(ctx, "rgba(200,150,95,0.3)", null);
    },
    INK,
    5,
  );
  face(ctx, p, seed + 60);
  hairFront(ctx, p, seed + 70);
  ctx.restore();
  ctx.restore();
}
