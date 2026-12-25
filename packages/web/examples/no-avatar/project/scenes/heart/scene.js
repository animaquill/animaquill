// 片尾双击点赞的爱心：两圈白圈散开，弹出一颗大的，慢慢往上飘。
import { backOut, easeOut } from "../../code/draw.js";
import { INK } from "../../code/look.js";
import { phase } from "../../code/math.js";
import { piece } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

/** 双击的两下 */
const TAPS = [EV.tap, EV.like];

/** 爱心的半径 */
const R = 110;

/** 点一下散开的一圈白圈，k 从 0 到 1 */
function ripple(ctx, k) {
  if (k <= 0 || k >= 1) return;
  ctx.save();
  ctx.globalAlpha *= 0.8 * (1 - k);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 40 + 120 * k, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** 一颗描了边的爱心，中心在 0, 0，半径 r */
function heart(ctx, r, color) {
  ctx.beginPath();
  ctx.moveTo(0, r * 0.9);
  ctx.bezierCurveTo(-r * 1.3, 0, -r * 1.1, -r, -r * 0.5, -r);
  ctx.bezierCurveTo(-r * 0.15, -r, 0, -r * 0.7, 0, -r * 0.5);
  ctx.bezierCurveTo(0, -r * 0.7, r * 0.15, -r, r * 0.5, -r);
  ctx.bezierCurveTo(r * 1.1, -r, r * 1.3, 0, 0, r * 0.9);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

piece(TAPS[0], (ctx, abs) => {
  for (const tap of TAPS) ripple(ctx, phase(abs, tap, tap + 0.5));
  const [, second] = TAPS;
  const size = backOut(phase(abs, second, second + 0.28));
  if (size <= 0) return;
  ctx.translate(0, -40 * easeOut(phase(abs, second + 0.28, second + 1.18)));
  ctx.scale(size, size);
  ctx.rotate(-0.12);
  heart(ctx, R, aq.param("color"));
});
