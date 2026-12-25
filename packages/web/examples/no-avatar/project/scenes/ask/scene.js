// 结尾的提问：两行字，第二行后面跟着一个箭头，往下指着评论区。
import { fitLines, measure, ROW, text } from "../../code/draw.js";
import { INK } from "../../code/look.js";
import { piece } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

/** 两行字：字号，描边多粗 */
const FIRST = { size: 58, lw: 12 },
  SECOND = { size: 44, lw: 10 };

/** 两行的中线离多远；字最多多宽 */
const BETWEEN = 88,
  MOST = 1000;

/** 第二行往左让多少，箭头离它的末尾多远，箭头尖的一半多宽 */
const LEFT = 24,
  GAP = 62.3,
  TIP = 16;

/** 箭头让第二行多占多少宽，两边一样多 */
const TAIL = 2 * (GAP + TIP - LEFT);

/** 箭头：一竖，和下面的尖。y 是第二行的中线 */
function arrow(ctx, x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y - 24);
  ctx.lineTo(x, y + 22);
  ctx.moveTo(x - TIP, y + 6);
  ctx.lineTo(x, y + 24);
  ctx.lineTo(x + TIP, y + 6);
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

piece(EV.ask, (ctx) => {
  const color = aq.param("color");
  const first = aq.param("first"),
    second = aq.param("second");
  const top = lay(ctx, first, FIRST.size, MOST),
    bottom = lay(ctx, second, SECOND.size, MOST - TAIL);
  const between = first && second ? BETWEEN : 0;
  const y = -(top.high + between + bottom.high) / 2;
  top.rows.forEach((row, i) =>
    text(ctx, row, 0, y + i * ROW * top.size, {
      size: top.size,
      fill: "#fff",
      stroke: INK,
      lw: FIRST.lw,
    }),
  );
  const under = y + top.high + between;
  bottom.rows.forEach((row, i) =>
    text(ctx, row, -LEFT, under + i * ROW * bottom.size, {
      size: bottom.size,
      fill: color,
      stroke: INK,
      lw: SECOND.lw,
    }),
  );
  if (!second) return;
  const end = -LEFT + measure(ctx, bottom.rows.at(-1), bottom.size) / 2;
  arrow(ctx, end + GAP, under + bottom.high, color);
});
