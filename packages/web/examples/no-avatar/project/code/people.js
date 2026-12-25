// 除主角画法（kid.js）以外的简单小人：两个室友，宿舍里和她的合照里都有。她们长什么样是 ROOMMATES，怎么画在下面。
import { blob, curve, ik2, inkLine, lerp2, oval, paint, shaded, tubePts } from "./draw.js";
import { drawHand } from "./kid.js";
import { HIM, INK } from "./look.js";

/** 把 "#rrggbb" 颜色调暗，返回 rgb() 字符串。k 是保留的亮度，1 是原色，0 是黑。 */
export function darker(hex, k = 0.75) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (sh) => Math.round(((n >> sh) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** 两个室友长什么样：qi 是阿琪，ya 是小雅。改这里，宿舍里和合照里一起变 */
export const ROOMMATES = {
  qi: { hair: "pony", hairColor: "#3a2414", top: "#f2c94c", bottom: "#586e77" },
  ya: { hair: "bun", hairColor: "#191515", top: "#4f8fbf", bottom: "#536a7c" },
};

// ---------------------------------------------------------------- 头
// 脸的轮廓点，原点是头的中心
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

/** 脸后面的头发：p.hair 是 "pony" 画马尾，"bun" 画丸子，别的不画。原点在头的中心。 */
export function hairBack(ctx, p, seed) {
  const hc = p.hairColor ?? "#2a2220";
  const sh = darker(hc, 0.7);
  if (p.hair === "pony") {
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
  }
}

/** 脸前面的刘海，马尾和丸子头都是这一种；颜色用 p.hairColor。原点在头的中心。 */
export function hairFront(ctx, p, seed) {
  const hc = p.hairColor ?? "#2a2220";
  const sh = darker(hc, 0.65);
  const hi = "rgba(255,255,255,0.18)";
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
      // 四道分绺的线
      for (let i = 0; i < 4; i++) {
        const x = -70 + (i * 140) / 3;
        inkLine(
          ctx,
          [
            [x * 0.6, -96],
            [x * 0.85, -66],
            [x, -36],
          ],
          seed + 10 + i,
          2.4,
          sh,
        );
      }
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
 * 画眉毛、眼睛、鼻子、腮红和嘴。p.face 是表情："smile" 微笑、"laugh" 大笑、"o" 惊讶、"sad" 难过、"flat" 平静。
 * p.turn 让五官左右平移，1 大约挪 26。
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
}

// ---------------------------------------------------------------- 身体
/**
 * 按 p.arms 算两只手，返回 [画面左, 画面右]：手腕位置 wrist、肘弯向 bend、手形 shape。
 * 给了 p.handL、p.handR 的那只手不用预设。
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
  }
  if (p.handL) L = { wrist: p.handL, bend: p.bendL ?? -1, shape: p.shapeL ?? "relax" };
  if (p.handR) R = { wrist: p.handR, bend: p.bendR ?? 1, shape: p.shapeR ?? "relax" };
  return [L, R];
}

/** 从肩膀伸到 t.wrist 的一条袖子，肘往 t.bend 那边弯。返回手腕位置和小臂朝向（弧度），接着画手用。 */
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
  return { wrist, ang: Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]) };
}

/**
 * 画一个配角，都是正面。(x, y) 是头的中心，s 是大小倍数。下文的长度都是乘 s 之前的单位，原点在头中心，y 向下：
 * 脸约宽 196、高 202，站着的脚底约在 y = 720。“左”“右”都指画面上的左右。
 *
 * p 是姿势对象，字段都可以不给。
 *
 * 样子
 *   字段       能取的值（第一个是默认）          意思
 *   body       "full" | "bust"                   全身（才画腿和鞋） | 半身
 *   hair       不给 | "pony" | "bun"             只有刘海 | 扎马尾 | 丸子头
 *   hairColor  "#rrggbb"                         头发和眉毛的颜色
 *   skin       "#rrggbb"                         脸、耳朵和脖子的颜色；手一直是 HIM.skin
 *   top        "#rrggbb"                         上衣，袖子也是这个颜色
 *   coat       不给 | true                       袖子跟上衣 | 袖子换成白的
 *   uniform    不给 | true                       袖子跟上衣 | 袖子换成校服蓝，coat 盖过它
 *   bottom     颜色                              裤子
 *   shoes      颜色                              鞋
 *   seed       数字，默认 500                    手绘线条抖动的种子，换一个线条略有不同
 *
 * 表情
 *   face       "smile" | "laugh" | "o"           微笑 | 大笑 | 惊讶
 *              "sad" | "flat"                    难过 | 平静
 *   turn       约 -1 到 1，默认 0                五官左右平移，像转头；正数向右
 *   tilt       弧度，默认 0                      歪头，正数顺时针
 *
 * 胳膊和手
 *   arms       "down" | "phone"                  垂在身侧 | 两手在胸前拿手机
 *              "laugh" | "point"                 一手捂肚子，一手抬到下巴边 | 右手越过身前指向左边
 *              "up" | "hold"                     两手举过头 | 两手抬到两边，捏着东西
 *   handL/R    [x, y]                            指定手腕位置，这只手就不用 arms 了
 *   shapeL/R   "relax" | "fist" | "hold"         给了 handL/R 才有用：放松 | 握拳 | 捏着东西
 *              "flat" | "open" | "hidden"        五指并拢伸平 | 张开 | 不画手
 *   bendL/R    1 | -1                            给了 handL/R 才有用：肘往哪边弯，默认左 -1、右 1
 *
 * 腿（body 是 "full" 时）
 *   legs       不给 | "sit" | "walk"             站 | 坐 | 走
 *   walk       弧度，默认 0                      走到哪一步，加 2π 是左右各一步
 *
 * 手里拿的东西
 *   holding    (ctx) => {}                       在上面说的单位里画，画在袖子前面、手后面
 */
export function drawPerson(ctx, x, y, s, p) {
  const seed = p.seed ?? 500;
  const skin = p.skin ?? HIM.skin;
  const top = p.top ?? "#888888";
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
  // 上身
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
  const sleeveColor = p.coat ? "#f6f7f8" : p.uniform ? "#2f63b0" : top;
  const al = sleeve(ctx, [-90, 156], L, sleeveColor, seed + 22);
  const ar = sleeve(ctx, [90, 156], R, sleeveColor, seed + 26);
  p.holding?.(ctx);
  drawHand(ctx, al.wrist[0], al.wrist[1], 0.86, al.ang, L.shape, true, seed + 30);
  drawHand(ctx, ar.wrist[0], ar.wrist[1], 0.86, ar.ang, R.shape, false, seed + 31);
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
