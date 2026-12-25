// 一直挂在画面顶上的标题：深色圆角的底框里一行白字，里面的数字大一号、换个颜色。底框跟着字宽变。
import { measure, rr, text } from "../../code/draw.js";
import { layNumbered } from "../../code/numbered.js";
import { piece } from "../../code/stage.js";

/** 别的字和数字的字号 */
const SIZE = 38,
  NUMBER = 44;

/** 别的字和数字的中线，在底框的正中下面多远 */
const LOWER = 2,
  NUMBER_LOWER = 4;

/** 底框的颜色和高，两头是半圆 */
const PLATE = "rgba(12,12,18,0.62)",
  HIGH = 72;

/** 底框最多多宽，比整句话宽多少 */
const MOST = 960,
  SIDES = 56;

/** 数字很长的时候，两头一共至少留这么宽 */
const LEAST_SIDES = 40;

piece(0, (ctx) => {
  const words = aq.param("words").trim();
  if (!words) return;
  const natural = layNumbered(ctx, words, SIZE, NUMBER).wide;
  const k = Math.min(1, (MOST - SIDES) / natural);
  const row = layNumbered(ctx, words, SIZE * k, NUMBER * k);
  const plate = Math.max(measure(ctx, words, SIZE * k) + SIDES, row.wide + LEAST_SIDES);
  const wide = Math.min(MOST, plate);
  ctx.fillStyle = PLATE;
  rr(ctx, -wide / 2, -HIGH / 2, wide, HIGH, HIGH / 2);
  ctx.fill();
  for (const part of row.parts)
    text(ctx, part.words, part.x, (part.isNumber ? NUMBER_LOWER : LOWER) * k, {
      size: part.size,
      font: part.font,
      fill: part.isNumber ? aq.param("color") : "#fff",
    });
});
