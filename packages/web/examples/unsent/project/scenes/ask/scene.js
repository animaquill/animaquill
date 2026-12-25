// 结尾的提问：一张小卡上两行字，第二行后面跟着一个箭头，往下指着评论区，每一拍往下点一下。
import { fitLines, measure, ROW, rr, text } from "../../code/draw.js";
import { piece } from "../../code/stage.js";
import { BEAT, EV, pulse } from "../../code/timing.js";

/** 两行字的字号 */
const FIRST = 38,
  SECOND = 46;

/** 底框的上边到第一行、第一行到第二行、第二行到下边多远，都从字的中线算 */
const ABOVE = 50,
  BETWEEN = 66,
  BELOW = 44;

/** 底框最多多宽，字的两边各留多少 */
const MOST = 1000,
  SIDE = 32;

/** 第二行往左让多少，箭头离它的末尾多远，箭头尖的一半多宽 */
const LEFT = 22,
  GAP = 34,
  TIP = 12;

/** 箭头让第二行多占多少宽，两边一样多 */
const TAIL = 2 * (GAP + TIP - LEFT);

/** 底框的颜色和圆角 */
const PLATE = "rgba(12,12,18,0.72)",
  RADIUS = 36;

/** 箭头：一竖，和下面的尖。y 是第二行的中线 */
function arrow(ctx, x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y - 22);
  ctx.lineTo(x, y + 10);
  ctx.moveTo(x - TIP, y - 2);
  ctx.lineTo(x, y + 12);
  ctx.lineTo(x + TIP, y - 2);
  ctx.stroke();
}

/** 一句话排好以后：几行、多大、最宽的一行多宽、第一行到最后一行多高 */
function lay(ctx, words, size, room) {
  const made = fitLines(ctx, words, size, [room, size * 2.25]);
  return {
    ...made,
    wide: Math.max(...made.rows.map((row) => measure(ctx, row, made.size))),
    high: (made.rows.length - 1) * ROW * made.size,
  };
}

piece(EV.outside + BEAT / 4 + 0.5, (ctx, abs) => {
  const color = aq.param("color");
  const first = aq.param("first"),
    second = aq.param("second");
  if (!first && !second) return;
  const top = lay(ctx, first, FIRST, MOST - 2 * SIDE),
    bottom = lay(ctx, second, SECOND, MOST - 2 * SIDE - TAIL);
  const wide = Math.max(top.wide, second ? bottom.wide + TAIL : 0) + 2 * SIDE;
  const between = first && second ? BETWEEN : 0;
  const high = ABOVE + top.high + between + bottom.high + BELOW;
  const y = -high / 2 + ABOVE;
  ctx.fillStyle = PLATE;
  rr(ctx, -wide / 2, y - ABOVE, wide, high, RADIUS);
  ctx.fill();
  top.rows.forEach((row, i) =>
    text(ctx, row, 0, y + i * ROW * top.size, { size: top.size, fill: "#fff" }),
  );
  const under = y + top.high + between;
  bottom.rows.forEach((row, i) =>
    text(ctx, row, -LEFT, under + i * ROW * bottom.size, { size: bottom.size, fill: color }),
  );
  if (!second) return;
  const end = -LEFT + measure(ctx, bottom.rows.at(-1), bottom.size) / 2;
  arrow(ctx, end + GAP, under + bottom.high + 6 * pulse(abs), color);
});
