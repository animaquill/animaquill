// 画在别的东西上面的光：四周压暗、窗格的影子、烛光照亮的一圈、虚掉的夜灯、手机屏幕照出来的光。
import { blurred, filtered, glow, H, hash, W } from "./draw.js";
import { idle } from "./timing.js";

/**
 * 四周压暗，只留光来的地方：整个画面蒙一层 rgb 颜色，浓度是 a，在 holes（[x, y, 半径] 的数组，窗户、地上的光斑）
 * 那里透开。key 是旁边那张画布的名字。
 */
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

/** 把四边形 q 按窗框分成 2 × 2 格填上当前的颜色。q 是四个角：左上、右上、右下、左下。 */
export function fillPanes(c, q) {
  const at = (u, v) => [
    (1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]),
    (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1]),
  ];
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
}

/** 窗格形状的光，落在地上或桌上。q 同 fillPanes；a 是浓度，soft 是边缘虚多少。 */
export function paneLight(ctx, q, rgb, a, soft = 5, key = "panes") {
  if (a <= 0.005) return;
  blurred(
    ctx,
    soft,
    (c) => {
      c.fillStyle = `rgba(${rgb},${a.toFixed(3)})`;
      fillPanes(c, q);
    },
    key,
    1,
    "lighter",
  );
}

/** 只有一圈暖光，别处都暗下去。r 是光圈的半径，dark 是暗处有多黑。 */
export function lightPool(ctx, x, y, r, dark, warm = "rgba(255,170,70,0.28)") {
  const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
  g.addColorStop(0, "rgba(4,5,16,0)");
  g.addColorStop(1, `rgba(4,5,16,${dark})`);
  ctx.fillStyle = g;
  ctx.fillRect(-60, -60, W + 120, H + 120);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, x, y, r * 0.8, warm, 1);
  ctx.restore();
}

/** 特写背后虚掉的灯：n 个柔和的圆，边上略亮，慢慢地飘。seed 决定它们在哪里，colors 是 "r,g,b" 的数组。 */
export function bokeh(
  ctx,
  abs,
  n,
  seed,
  alpha = 1,
  colors = ["255,200,120", "150,180,255", "255,150,170"],
) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < n; i++) {
    const r = 40 + hash(seed + i * 3.1) * 90;
    const x = hash(seed + i * 1.3) * (W + 200) - 100 + Math.sin(idle(abs) * 0.3 + i) * 12,
      y = hash(seed + i * 2.7) * (H + 200) - 100 + Math.cos(idle(abs) * 0.25 + i * 1.7) * 10;
    const col = colors[i % colors.length];
    const a =
      alpha *
      (0.1 + hash(seed + i * 5.9) * 0.14) *
      (0.85 + 0.15 * Math.sin(idle(abs) * 1.3 + i * 2.1));
    const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    g.addColorStop(0, `rgba(${col},${(a * 0.7).toFixed(3)})`);
    g.addColorStop(0.85, `rgba(${col},${a.toFixed(3)})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 亮着的屏幕往四周漏出的冷光。中心和大小跟手机一样，在画手机之前调用。 */
export function screenSpill(ctx, cx, cy, s, a) {
  if (a <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.translate(cx, cy);
  ctx.scale(1, 1.5);
  glow(ctx, 0, 0, 640 * s, "rgba(150,170,240,0.14)", a);
  ctx.restore();
}
