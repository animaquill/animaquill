// 片尾双击点赞的爱心：两圈白圈散开，弹出一颗大的，甩出几颗小的，然后跟着节拍跳。
import { backOut } from "../../code/draw.js";
import { INK } from "../../code/look.js";
import { phase } from "../../code/math.js";
import { piece } from "../../code/stage.js";
import { BEAT, EV, pulse } from "../../code/timing.js";

/** 双击的两下，隔四分之一拍 */
const TAPS = [EV.prompts, EV.prompts + BEAT / 4];

/** 爱心的半径 */
const R = 74;

/** 甩出去几颗小的 */
const SMALL = 7;

/** 点一下散开的一圈白圈，k 从 0 到 1 */
function ripple(ctx, k) {
  if (k <= 0 || k >= 1) return;
  ctx.save();
  ctx.globalAlpha *= 0.8 * (1 - k);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 30 + 120 * k, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** 一颗描了边的爱心，中心在 x, y，半径 r */
function heart(ctx, x, y, r, color) {
  if (r <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, r * 0.9);
  ctx.bezierCurveTo(-r * 1.4, -r * 0.1, -r * 0.7, -r * 1.25, 0, -r * 0.45);
  ctx.bezierCurveTo(r * 0.7, -r * 1.25, r * 1.4, -r * 0.1, 0, r * 0.9);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(3, r * 0.08);
  ctx.lineJoin = "round";
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.restore();
}

piece(TAPS[0], (ctx, abs) => {
  const [first, second] = TAPS;
  for (const tap of TAPS) ripple(ctx, phase(abs, tap, tap + 0.35));
  const size = backOut(phase(abs, second, first + 0.45));
  if (size <= 0) return;
  const out = phase(abs, second, first + 0.75);
  if (out < 1)
    for (let i = 0; i < SMALL; i++) {
      const angle = -Math.PI / 2 + (i - (SMALL - 1) / 2) * 0.42;
      const far = 60 + 170 * out;
      ctx.save();
      ctx.globalAlpha *= 1 - out;
      heart(ctx, Math.cos(angle) * far, Math.sin(angle) * far, 16 + (i % 3) * 6, "#ff7fa8");
      ctx.restore();
    }
  heart(ctx, 0, 0, R * size * (1 + 0.07 * pulse(abs)), aq.param("color"));
});
