// 结尾的提问：一张小卡上两行字，第二行后面跟着手画的箭头，往下指着评论区。卡片弹出来，是它片段上的关键帧。
import { fitLines, inkLine, measure, ROW, rr, text } from "../../code/draw.js";
import { piece } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

/** 两行字的字号 */
const FIRST = 44,
  SECOND = 34;

/** 底框的上边到第一行、第一行到第二行、第二行到下边多远，都从字的中线算 */
const ABOVE = 36,
  BETWEEN = 48,
  BELOW = 28;

/** 底框的正中在 0, 0 下面多远：卡片绕着 0, 0 弹出来 */
const MIDDLE = 6;

/** 底框至少多宽，最多多宽，字的两边各留多少 */
const LEAST = 660,
  MOST = 1000,
  SIDE = 32;

/** 第二行往左让多少，箭头离它的末尾多远，箭头尖的一半多宽 */
const LEFT = 20,
  GAP = 60.5,
  TIP = 12;

/** 箭头让第二行多占多少宽，两边一样多 */
const TAIL = 2 * (GAP + TIP - LEFT);

/** 底框的颜色和圆角 */
const PLATE = "rgba(12,12,20,0.66)",
  RADIUS = 24;

/** 箭头：一竖，和下面的尖。y 是第二行的中线 */
function arrow(ctx, x, y, color) {
  inkLine(
    ctx,
    [
      [x, y - 14],
      [x, y + 16],
    ],
    9730,
    5,
    color,
    0.3,
  );
  inkLine(
    ctx,
    [
      [x - TIP, y + 6],
      [x, y + 20],
      [x + TIP, y + 6],
    ],
    9731,
    5,
    color,
    0.3,
  );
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
  if (!first && !second) return;
  const top = lay(ctx, first, FIRST, MOST - 2 * SIDE),
    bottom = lay(ctx, second, SECOND, MOST - 2 * SIDE - TAIL);
  const wide = Math.max(LEAST, Math.max(top.wide, second ? bottom.wide + TAIL : 0) + 2 * SIDE);
  const between = first && second ? BETWEEN : 0;
  const high = ABOVE + top.high + between + bottom.high + BELOW;
  const y = MIDDLE - high / 2 + ABOVE;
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
  arrow(ctx, end + GAP, under + bottom.high, color);
});
