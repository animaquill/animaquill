// 手指在手机屏幕上：走到哪里，点按时的圆点和波纹。坐标都是屏幕的。
import { smooth } from "./math.js";

/** 手指这一刻在哪里：{ x, y, touch }，touch 是按下多少，0 到 1。keys 是 [时刻, x, y, touch] 的数组，中间平滑地走。 */
export function fingerAt(abs, keys) {
  if (!keys.length) return null;
  if (abs <= keys[0][0]) return { x: keys[0][1], y: keys[0][2], touch: keys[0][3] };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1],
      b = keys[i];
    if (abs <= b[0]) {
      const k = b[0] > a[0] ? smooth((abs - a[0]) / (b[0] - a[0])) : 1;
      return {
        x: a[1] + (b[1] - a[1]) * k,
        y: a[2] + (b[2] - a[2]) * k,
        touch: a[3] + (b[3] - a[3]) * k,
      };
    }
  }
  const z = keys[keys.length - 1];
  return { x: z[1], y: z[2], touch: z[3] };
}

/** 手指按着的地方，一个半透明的白圆点。f 是 fingerAt 给的，没按下去（touch 不到 0.35）就不画。 */
export function touchDot(p, f) {
  if (!f || f.touch < 0.35) return;
  const a = Math.min(1, (f.touch - 0.35) / 0.5);
  p.save();
  p.globalAlpha = a;
  p.fillStyle = "rgba(255,255,255,0.4)";
  p.beginPath();
  p.arc(f.x, f.y, 40, 0, Math.PI * 2);
  p.fill();
  p.strokeStyle = "rgba(255,255,255,0.75)";
  p.lineWidth = 3;
  p.stroke();
  p.restore();
}

/** 点下去荡开的一圈波纹。p 是荡开了多少，0 到 1，两头都不画。scale 是大小。 */
export function tapRipple(ctx, x, y, p, scale = 1) {
  if (p <= 0 || p >= 1) return;
  ctx.save();
  ctx.globalAlpha = (1 - p) * 0.85;
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 5 * scale;
  ctx.beginPath();
  ctx.arc(x, y, (18 + 70 * p) * scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = (1 - p) * 0.35;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(x, y, 22 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
