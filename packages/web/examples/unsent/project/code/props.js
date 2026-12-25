// 几个镜头都画的小东西：草莓牛奶、爱心、窗格的光，还有调颜色的 mix。
import {
  blob,
  blurred,
  filtered,
  fit,
  H,
  inkLine,
  oval,
  paint,
  poly,
  shaded,
  text,
  W,
} from "./draw.js";
import { FONT, INK } from "./look.js";
import { clamp } from "./math.js";

/** 草莓牛奶盒上印的字 */
const MILK_WORDS = "草莓牛奶";

/** 两个颜色（"#rrggbb"）之间按 t 取一个：0 是 a，1 是 b */
export function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16),
    pb = parseInt(b.slice(1), 16);
  const k = clamp(t);
  const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - k) + ((pb >> sh) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** 一盒草莓牛奶，中心在 x, y，s 是大小，rot 是弧度 */
export function strawberryMilk(ctx, x, y, s, rot = 0, seed = 3300) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(s, s);
  // 盒身和折起来的顶
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-60, -60],
          [60, -60],
          [60, 120],
          [-60, 120],
        ],
        seed,
        1,
      ),
    "#ffd3dc",
    () => {
      poly(
        ctx,
        [
          [20, -60],
          [60, -60],
          [60, 120],
          [20, 120],
        ],
        seed + 1,
        0.8,
      );
      paint(ctx, "#f4b6c4", null);
    },
    INK,
    5,
  );
  poly(
    ctx,
    [
      [-60, -60],
      [-40, -110],
      [40, -110],
      [60, -60],
    ],
    seed + 2,
    0.8,
  );
  paint(ctx, "#fff0f3", INK, 5);
  poly(
    ctx,
    [
      [-40, -110],
      [-36, -124],
      [36, -124],
      [40, -110],
    ],
    seed + 3,
    0.6,
  );
  paint(ctx, "#fff0f3", INK, 4);
  // 吸管
  inkLine(
    ctx,
    [
      [22, -118],
      [40, -190],
      [70, -200],
    ],
    seed + 4,
    9,
    INK,
  );
  inkLine(
    ctx,
    [
      [22, -118],
      [40, -190],
      [70, -200],
    ],
    seed + 4,
    5,
    "#ff6f8f",
  );
  // 印着的草莓
  blob(
    ctx,
    [
      [-22, 10],
      [0, 0],
      [22, 10],
      [16, 44],
      [0, 58],
      [-16, 44],
    ],
    seed + 5,
    0.8,
  );
  paint(ctx, "#ff4d6a", INK, 3.5);
  for (const [dx, dy] of [
    [-8, 20],
    [8, 22],
    [0, 36],
    [-6, 46],
    [7, 44],
  ]) {
    oval(ctx, dx, dy, 2, 2.6, seed + 6 + dx + dy, 0.2);
    paint(ctx, "#ffe08a", null);
  }
  poly(
    ctx,
    [
      [-16, 2],
      [0, -14],
      [16, 2],
      [0, 8],
    ],
    seed + 9,
    0.6,
  );
  paint(ctx, "#5bbf5a", INK, 3);
  text(ctx, MILK_WORDS, 0, 92, {
    size: fit(ctx, MILK_WORDS, 22, 104),
    font: FONT.cn,
    fill: "#d23a5a",
  });
  ctx.restore();
}

/** 白天的屋里压暗一层，亮的地方留出来：holes 是一个个 [x, y, 半径]，窗户和地上的阳光。rgb 写成 "r,g,b"，a 是多暗 */
export function shadeAround(ctx, rgb, a, holes, key = "shade") {
  if (a <= 0.005) return;
  filtered(
    ctx,
    "none",
    (c) => {
      c.fillStyle = `rgba(${rgb},${a.toFixed(3)})`;
      c.fillRect(-400, -400, W + 800, H + 800);
      c.globalCompositeOperation = "destination-out";
      for (const [x, y, r] of holes) {
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(0,0,0,1)");
        g.addColorStop(0.5, "rgba(0,0,0,0.75)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        c.fillStyle = g;
        c.fillRect(x - r, y - r, r * 2, r * 2);
      }
    },
    key,
  );
}

/** 窗户投在地上、桌上的光：四边形 q（左上、右上、右下、左下）被窗棂分成四格，边缘虚 soft。rgb 写成 "r,g,b"，a 是多亮 */
export function paneLight(ctx, q, rgb, a, soft = 5, key = "panes") {
  if (a <= 0.005) return;
  blurred(
    ctx,
    soft,
    (c) => {
      const at = (u, v) => [
        (1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]),
        (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1]),
      ];
      c.fillStyle = `rgba(${rgb},${a.toFixed(3)})`;
      for (const [u0, u1] of [
        [0, 0.47],
        [0.53, 1],
      ])
        for (const [v0, v1] of [
          [0, 0.46],
          [0.54, 1],
        ]) {
          const p = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
          c.beginPath();
          p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
          c.closePath();
          c.fill();
        }
    },
    key,
    1,
    "lighter",
  );
}

/** 一颗描了边的爱心，r 是半径。seed 换一个，线条抖得就不一样 */
export function heart(ctx, x, y, r, color, seed) {
  ctx.save();
  ctx.translate(x, y);
  blob(
    ctx,
    [
      [0, r * 0.35],
      [-r * 0.5, -r * 0.25],
      [-r * 0.95, -r * 0.1],
      [-r, r * 0.45],
      [0, r * 1.35],
      [r, r * 0.45],
      [r * 0.95, -r * 0.1],
      [r * 0.5, -r * 0.25],
    ],
    seed,
    r * 0.04,
  );
  paint(ctx, color, INK, Math.max(2, r * 0.12));
  ctx.restore();
}
