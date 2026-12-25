// 同学的画法：长相表、头发、表情、身体，还有横幅和飞在周围的笑声。要改同学的长相或加新姿势、新表情，改这里。
import {
  blob,
  curve,
  fit,
  hash,
  ik2,
  inkLine,
  lerp2,
  measure,
  oval,
  paint,
  poly,
  shaded,
  tubePts,
} from "./draw.js";
import { drawHand } from "./kid.js";
import { COLOR, FONT, HIM, INK } from "./look.js";
import { LAUGHS } from "./story.js";

/** 同学的长相，用法是 drawPerson(ctx, x, y, s, { ...CAST.jie, 姿势 })。名字见 story.js。 */
export const CAST = {
  // 阿杰：差点说漏嘴的那个
  jie: {
    hair: "short",
    hairColor: "#1f1a17",
    top: "#ef8a3a",
    bottom: "#3b4a63",
    shoes: "#f2f2f2",
    seed: 301,
  },
  // 小雨：写横幅的女生
  yu: {
    hair: "curly",
    hairColor: "#2a1d18",
    top: COLOR.maroon,
    bottom: "#3a4440",
    shoes: "#f3c6cf",
    skin: "#d9a77c",
    seed: 302,
  },
  // 班长：藏横幅的女生
  monitor: {
    hair: "pony",
    hairColor: "#3a2414",
    top: "#f2c94c",
    bottom: "#2f3b4f",
    glasses: true,
    seed: 303,
  },
  // a 是大刘（班级群里的头像用它）；b 到 e 是没有名字的同学
  a: { hair: "buzz", hairColor: "#222", top: "#5aa36b", bottom: "#2d2d3a", seed: 304 },
  b: { hair: "long", hairColor: "#5a3a22", top: "#e9e4dc", bottom: "#6b7fa8", seed: 305 },
  c: { hair: "cap", hairColor: "#222", top: "#7d63b8", bottom: "#333", seed: 306 },
  d: { hair: "bun", hairColor: "#191515", top: "#e46f78", bottom: "#41506b", seed: 307 },
  e: { hair: "bob", hairColor: "#6b4a2a", top: "#4f8fbf", bottom: "#2e2e2e", seed: 308 },
};

/** 把 "#rrggbb" 颜色调暗，返回 rgb() 字符串。k 是保留的亮度，1 是原色，0 是黑。 */
export function darker(hex, k = 0.75) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (sh) => Math.round(((n >> sh) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** 画一个盖在脸上的叉（蓝边白芯），中心在 (cx, cy)，r 是半宽，alpha 是 0 到 1 的不透明度。 */
export function xMark(ctx, cx, cy, r, seed, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.lineCap = "round";
  for (const [a, b] of [
    [
      [-r, -r * 0.8],
      [r, r * 0.85],
    ],
    [
      [r * 0.95, -r * 0.85],
      [-r * 0.9, r * 0.8],
    ],
  ]) {
    curve(
      ctx,
      [
        [cx + a[0], cy + a[1]],
        [cx + (a[0] + b[0]) / 2, cy + (a[1] + b[1]) / 2],
        [cx + b[0], cy + b[1]],
      ],
      seed++,
      2,
    );
    ctx.strokeStyle = COLOR.blue;
    ctx.lineWidth = r * 0.42;
    ctx.stroke();
    ctx.strokeStyle = COLOR.white;
    ctx.lineWidth = r * 0.24;
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- 头
/** 同学的脸的轮廓，每个人都一样，原点是头的中心，y 向下。 */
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

/** 画脸后面的头发，只有 p.hair 是 "long"、"pony"、"bun"、"curly"、"bob" 时才画。原点在头中心。 */
export function hairBack(ctx, p, seed) {
  const hc = p.hairColor ?? "#2a2220";
  const sh = darker(hc, 0.7);
  if (p.hair === "long") {
    shaded(
      ctx,
      () =>
        blob(
          ctx,
          [
            [-96, -40],
            [-114, 80],
            [-108, 220],
            [-64, 250],
            [64, 250],
            [108, 220],
            [114, 80],
            [96, -40],
            [0, -116],
          ],
          seed,
          1.8,
        ),
      hc,
      () => {
        for (let i = 0; i < 5; i++)
          inkLine(
            ctx,
            [
              [-80 + i * 40, 40],
              [-86 + i * 42, 160],
              [-80 + i * 40, 240],
            ],
            seed + 1 + i,
            2.4,
            sh,
          );
      },
      INK,
      5,
    );
  } else if (p.hair === "pony") {
    shaded(
      ctx,
      () =>
        blob(
          ctx,
          [
            [60, -84],
            [146, -66],
            [170, 24],
            [146, 130],
            [118, 44],
            [82, -20],
          ],
          seed,
          1.8,
        ),
      hc,
      () => {
        inkLine(
          ctx,
          [
            [90, -50],
            [140, 20],
            [140, 110],
          ],
          seed + 1,
          2.4,
          sh,
        );
      },
      INK,
      5,
    );
    oval(ctx, 82, -70, 14, 12, seed + 2, 0.6);
    paint(ctx, "#e8505b", INK, 3.5);
  } else if (p.hair === "bun") {
    shaded(
      ctx,
      () => oval(ctx, 0, -112, 46, 40, seed, 1.4),
      hc,
      () => {
        inkLine(
          ctx,
          [
            [-30, -112],
            [0, -128],
            [28, -110],
          ],
          seed + 1,
          2.4,
          sh,
        );
      },
      INK,
      5,
    );
  } else if (p.hair === "curly") {
    const pts = [];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const r = i % 2 ? 120 : 104;
      pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.95 - 4]);
    }
    blob(ctx, pts, seed, 2);
    paint(ctx, hc, INK, 5);
  } else if (p.hair === "bob") {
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
}

/** 画脸前面的头发。p.hair 是 "short"（默认）、"buzz"、"cap"（帽子，用上衣颜色）、"curly"；别的值都画成同一种刘海。原点在头中心。 */
export function hairFront(ctx, p, seed) {
  const hc = p.hairColor ?? "#2a2220";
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
  switch (p.hair ?? "short") {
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
    case "cap":
      shaded(
        ctx,
        () =>
          blob(
            ctx,
            [
              [-98, -16],
              [-88, -88],
              [0, -114],
              [88, -88],
              [98, -16],
            ],
            seed,
            1.1,
          ),
        p.top ?? "#c33",
        () => {
          inkLine(
            ctx,
            [
              [0, -112],
              [0, -20],
            ],
            seed + 1,
            2.4,
            "rgba(0,0,0,0.3)",
          );
        },
        INK,
        5,
      );
      blob(
        ctx,
        [
          [-110, -18],
          [60, -30],
          [156, -8],
          [60, 2],
          [-100, 2],
        ],
        seed + 2,
        1.1,
      );
      paint(ctx, p.top ?? "#c33", INK, 5);
      break;
    case "curly": {
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI + (i / 12) * Math.PI;
        const r = i % 2 ? 118 : 98;
        pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.95 - 4]);
      }
      pts.push([90, -10], [50, -40], [10, -18], [-40, -44], [-90, -8]);
      shaded(
        ctx,
        () => blob(ctx, pts, seed, 1.8),
        hc,
        () => {
          for (let i = 0; i < 8; i++) {
            const a = Math.PI * (1.1 + i * 0.1);
            oval(ctx, Math.cos(a) * 80, Math.sin(a) * 76 - 10, 12, 10, seed + 50 + i, 0.6);
            paint(ctx, null, sh, 2.4);
          }
        },
        INK,
        5,
      );
      break;
    }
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

/** 画一只眼睛，中心在 (cx, cy)，side 是 -1（左）或 1（右）。笑的时候眯成弧，别的表情睁着：惊讶时最大，难过时半睁。 */
export function personEye(ctx, cx, cy, side, p, seed) {
  const f = p.face ?? "smile";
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

/**
 * 画眉毛、眼睛、鼻子、腮红、嘴和眼镜，在头的坐标系里调用。p.turn（约 -1 到 1）让五官左右平移。
 * p.face 是表情："smile" 微笑（默认）、"laugh" 大笑、"o" 惊讶、"sad" 难过、"flat" 平静。
 */
export function face(ctx, p, seed) {
  const f = p.face ?? "smile";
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
    ctx.strokeStyle = darker(p.hairColor ?? "#2a2220", 0.8);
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
  if (p.glasses) {
    for (const side of [-1, 1]) {
      oval(ctx, tx + side * 38, 4, 27, 23, seed + 60 + side, 0.6);
      paint(ctx, "rgba(220,240,255,0.18)", INK, 4);
      inkLine(
        ctx,
        [
          [tx + side * 38 - 12, -6],
          [tx + side * 38 - 4, -12],
        ],
        seed + 62 + side,
        2.4,
        "rgba(255,255,255,0.8)",
      );
    }
    inkLine(
      ctx,
      [
        [tx - 11, 2],
        [tx + 11, 2],
      ],
      seed + 64,
      4,
    );
  }
}

// ---------------------------------------------------------------- 身体
/**
 * 按 p.arms 定两只手，返回 [画面左, 画面右]，每项是 { wrist, bend, shape }；bend 是手肘往哪边弯。能取的值见 drawPerson 上面的表。
 * p.handL、p.handR 盖过预设，那只手的 bend、shape 也不再用预设的，由 bendL/R、shapeL/R 定。
 */
export function armTargets(p) {
  const a = p.arms ?? "down";
  let L = { wrist: [-112, 352], bend: -1, shape: "relax" },
    R = { wrist: [112, 352], bend: 1, shape: "relax" };
  switch (a) {
    case "laugh":
      L = { wrist: [-40, 270], bend: -1, shape: "fist" };
      R = { wrist: [90, 120], bend: 1, shape: "open" };
      break;
    case "point":
      L = { wrist: [-50, 280], bend: -1, shape: "relax" };
      R = { wrist: [-230, 60], bend: 1, shape: "open" };
      break;
    case "up":
      L = { wrist: [-150, -110], bend: 1, shape: "open" };
      R = { wrist: [150, -110], bend: -1, shape: "open" };
      break;
    case "hold":
      L = { wrist: [-140, 70], bend: -1, shape: "hold" };
      R = { wrist: [140, 70], bend: 1, shape: "hold" };
      break;
    case "phone":
      L = { wrist: [-30, 250], bend: -1, shape: "hold" };
      R = { wrist: [30, 250], bend: 1, shape: "hold" };
      break;
    case "waveL": {
      const w = p.wave ?? 1;
      L = {
        wrist: [-150 - 30 * w + Math.sin((p.walk ?? 0) * 3) * 18 * w, 60 - 190 * w],
        bend: 1,
        shape: "open",
      };
      R = { wrist: [140, 70], bend: 1, shape: "hold" };
      break;
    }
  }
  if (p.handL) L = { wrist: p.handL, bend: p.bendL ?? -1, shape: p.shapeL ?? "relax" };
  if (p.handR) R = { wrist: p.handR, bend: p.bendR ?? 1, shape: p.shapeR ?? "relax" };
  return [L, R];
}

/** 画一只袖子，shoulder 是肩的位置，t 是 armTargets 给的一项。返回手腕位置、前臂方向（弧度）和传进来的 mirror，用来画手。 */
export function sleeve(ctx, shoulder, t, color, seed, mirror) {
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
      paint(ctx, darker(color.startsWith("#") ? color : "#888888", 0.82), null);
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
  return { wrist, ang: Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]), mirror };
}

/**
 * 画一个同学，头中心在 (x, y)，s 是大小倍数。下面的长度是乘 s 之前的单位，原点在头中心，y 向下。
 * “左”“右”都指画面上的左右。
 *
 * p 的字段都可以不给，第一个值是默认：
 *   body       "full" 带腿 | "bust" 不画腿
 *   seed       线条抖动的种子，默认 500
 *
 * 脸
 *   x          1 到 0，默认 1：脸上的叉有多明显。1 只有叉，没有五官和眼镜；0 只露五官
 *   face       "smile" 微笑 | "laugh" 大笑 | "o" 惊讶 | "sad" 难过 | "flat" 平静；x 小于 1 才看得到
 *   turn       约 -1 到 1，默认 0：五官和叉左右平移，正数向右
 *   tilt       弧度，默认 0：歪头，正数顺时针
 *
 * 长相（CAST 里每个人已经配好）
 *   hair       "short" 短发 | "buzz" 寸头 | "cap" 戴帽子，颜色同上衣 | "curly" 卷发 | "long" 长发
 *              | "pony" 马尾 | "bun" 丸子头 | "bob" 齐耳短发
 *   glasses    true 戴眼镜，默认不戴
 *   hairColor、skin、top、bottom、shoes   头发、皮肤、上衣、裤子、鞋的颜色，写成 "#rrggbb"
 *
 * 胳膊和手
 *   arms       "down" 垂着 | "laugh" 左手捂肚子、右手张开举在肩旁 | "point" 右手伸向画面左边
 *              | "up" 两手举过头顶 | "hold" 两手举在脸两边，抓着东西 | "phone" 两手在胸前拿手机
 *              | "waveL" 左手挥动、右手举在脸旁抓着东西
 *   wave       0 到 1，默认 1：arms 是 "waveL" 时左手抬多高、挥多大
 *   handL/R    [x, y] 指定手腕位置，盖过 arms
 *   bendL/R    1 | -1，肘往哪边弯，左手默认 -1，右手默认 1；给了同一边的 handL/R 才有用
 *   shapeL/R   "relax" | "fist" | "hold" | "flat" | "open" | "hidden"，意思见 kid.js 的 hand；也要给 handL/R 才有用
 *   holding    (ctx) => {}，手里拿的东西，画在袖子前面、手后面
 *   inFront    true 把 holding 和右手画到头的前面，默认画在头后面
 *   overFace   (ctx) => {}，画在脸前面的东西，例如捂着嘴的手；holding 画到头前面时，还在 holding 后面
 *
 * 腿（body 是 "full" 时）
 *   legs       不给是站着 | "walk" 走 | "sit" 坐
 *   walk       弧度，默认 0：走路的步子走到哪；"waveL" 的左手也跟着它挥
 */
export function drawPerson(ctx, x, y, s, p) {
  const seed = p.seed ?? 500;
  const skin = p.skin ?? HIM.skin;
  const top = p.top ?? "#888888";
  const xa = p.x ?? 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const body = p.body ?? "full";
  if (body === "full") {
    const ph = p.walk ?? 0;
    for (const side of [-1, 1]) {
      const sw = p.legs === "walk" ? Math.sin(ph) * side : 0;
      const hip = [side * 46, 350];
      const foot =
        p.legs === "sit"
          ? [side * 70, 560]
          : [
              side * 44 + sw * 30,
              690 - (p.legs === "walk" ? Math.max(0, Math.cos(ph) * side) * 30 : 0),
            ];
      const knee = p.legs === "sit" ? [side * 60, 450] : lerp2(hip, foot, 0.5);
      shaded(
        ctx,
        () => blob(ctx, tubePts([hip, knee, foot], [80, 66, 58], true, true), seed + side, 1.2),
        p.bottom ?? "#334455",
        () => {
          blob(
            ctx,
            tubePts(
              [
                [hip[0] + 16, hip[1]],
                [knee[0] + 14, knee[1]],
                [foot[0] + 12, foot[1]],
              ],
              [40, 34, 30],
              true,
              true,
            ),
            seed + 2 + side,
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
        seed + 4 + side,
        0.9,
      );
      paint(ctx, p.shoes ?? "#1d1b1c", INK, 4.5);
    }
  }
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
  paint(ctx, darker(skin.startsWith("#") ? skin : "#f3dcae", 0.92), INK, 4.5);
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
  const [L, R] = armTargets(p);
  const al = sleeve(ctx, [-90, 156], L, top, seed + 22, true);
  const ar = sleeve(ctx, [90, 156], R, top, seed + 26, false);
  const rightHand = () =>
    drawHand(ctx, ar.wrist[0], ar.wrist[1], 0.86, ar.ang, R.shape, false, seed + 31);
  if (!p.inFront) p.holding?.(ctx);
  drawHand(ctx, al.wrist[0], al.wrist[1], 0.86, al.ang, L.shape, true, seed + 30);
  if (!p.inFront) rightHand();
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
  if (xa < 1) {
    ctx.save();
    ctx.globalAlpha *= 1 - xa;
    face(ctx, p, seed + 60);
    ctx.restore();
  }
  hairFront(ctx, p, seed + 70);
  xMark(ctx, (p.turn ?? 0) * 26, 10, 60, seed + 80, xa);
  ctx.restore();
  if (p.overFace) p.overFace(ctx);
  if (p.inFront) {
    p.holding?.(ctx);
    rightHand();
  }
  ctx.restore();
}

/**
 * 画一条粉色横幅，中心在 (x, y)，w 是全展开的宽。open 从 0（卷着）到 1（全展开），超过 0.6 后字 label 才渐渐显出来。
 */
export function banner(ctx, x, y, w, open, label, seed, fontFamily) {
  const h = 150;
  const ww = Math.max(40, w * open);
  ctx.save();
  poly(
    ctx,
    [
      [x - ww / 2, y - h / 2],
      [x + ww / 2, y - h / 2 + 6],
      [x + ww / 2, y + h / 2],
      [x - ww / 2, y + h / 2 - 6],
    ],
    seed,
    2,
  );
  paint(ctx, "#ff7fb0", INK, 5);
  if (open > 0.6) {
    ctx.globalAlpha *= (open - 0.6) / 0.4;
    ctx.font = `400 96px ${fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 10;
    ctx.strokeStyle = INK;
    ctx.strokeText(label, x, y + 6);
    ctx.fillStyle = "#fff6c9";
    ctx.fillText(label, x, y + 6);
  }
  ctx.restore();
  for (const side of [-1, 1]) {
    oval(ctx, x + (side * ww) / 2, y, 22, h / 2 + 8, seed + side, 1);
    paint(ctx, "#ff9cc3", INK, 5);
  }
}

/**
 * 在 [cx, cy] 周围离它约 r 的地方，先后蹦出 count 句笑声。put 是能拖的那一片笑声（actor），框只套着已经蹦出来的。
 * t 是笑了多久，seed 决定每句在哪里、多大、什么时候蹦出来。写的字是 story.js 的 LAUGHS：一句最多占四个字的宽，
 * 再长就缩小。
 */
export function laughter(c, put, [cx, cy], r, t, seed, count) {
  const wide = Math.min(measure(c, LAUGHS, 100) / 100, 4); // 字号是 1 时有多宽
  const shrink = fit(c, LAUGHS, 100, 400) / 100;
  const out = [];
  for (let i = 0; i < count; i++) {
    const born = hash(seed + i * 7) * 0.8;
    const k = Math.max(0, Math.min(1, (t - born) * 4));
    if (k <= 0) continue;
    const angle = hash(seed + i) * Math.PI * 2;
    const away = r * (0.6 + hash(seed + i * 3) * 0.5);
    const size = 44 + hash(seed + i * 5) * 30;
    out.push({ i, k, size, x: Math.cos(angle) * away, y: Math.sin(angle) * away });
  }
  if (!out.length) return;
  const half = [(size) => (size * wide) / 2 + 8, (size) => size * 0.8];
  const box = [
    Math.min(...out.map(({ x, size }) => x - half[0](size))),
    Math.min(...out.map(({ y, size }) => y - half[1](size))),
    Math.max(...out.map(({ x, size }) => x + half[0](size))),
    Math.max(...out.map(({ y, size }) => y + half[1](size))),
  ];
  put(c, [cx, cy], box, (g) => {
    g.save();
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const { i, k, size, x, y } of out) {
      g.save();
      g.translate(cx + x, cy + y);
      g.rotate((hash(seed + i * 9) - 0.5) * 0.7);
      g.scale(k, k);
      g.font = `400 ${size * shrink}px ${FONT.cn}`;
      g.lineWidth = 8;
      g.strokeStyle = INK;
      g.strokeText(LAUGHS, 0, 0);
      g.fillStyle = i % 2 ? "#ffe45c" : "#fff";
      g.fillText(LAUGHS, 0, 0);
      g.restore();
    }
    g.restore();
  });
}
