// 开头的标题：两行白字，第二行里的数字大一号、换个颜色，左右晃。弹出来的那一下是片段上的关键帧。
import { fitLines, measure, ROW, text } from "../../code/draw.js";
import { INK } from "../../code/look.js";
import { hasNumber, layNumbered } from "../../code/numbered.js";
import { piece } from "../../code/stage.js";

/** 字号、描边的粗细 */
const SIZE = 80,
  STROKE = 14;

/** 第二行里的数字：字号，比别的字低多少 */
const NUMBER = 112,
  LOWER = 6;

/** 两行的中线离多远，一共两行时的正中，在片段的正中下面多远 */
const BETWEEN = 118,
  MIDDLE = 3;

/** 一行最多多宽：弹出来放到最大的时候也不出画面 */
const ROOM = 900;

/** 一句话排好以后：几行、多大、第一行到最后一行多高。more 是要多留的宽 */
function lay(ctx, words, more = 0) {
  const made = fitLines(ctx, words, SIZE, [ROOM - more, SIZE * 2.25]);
  return { ...made, high: (made.rows.length - 1) * ROW * made.size };
}

/** 有数字的那一行：数字左右晃，别的字不动 */
function numberedRow(ctx, words, y, size, color, abs) {
  const k = size / SIZE;
  for (const part of layNumbered(ctx, words, size, NUMBER * k).parts) {
    ctx.save();
    ctx.translate(part.x, y);
    if (part.isNumber) ctx.rotate(Math.sin(abs * 9) * 0.06);
    text(ctx, part.words, 0, part.isNumber ? LOWER * k : 0, {
      size: part.size,
      font: part.font,
      fill: part.isNumber ? color : "#fff",
      stroke: INK,
      lw: STROKE * k,
    });
    ctx.restore();
  }
}

piece(0, (ctx, abs) => {
  const first = aq.param("first"),
    second = aq.param("second");
  const top = lay(ctx, first);
  // 数字比别的字大，它多占的宽先留出来
  const wider = layNumbered(ctx, second, SIZE, NUMBER).wide - measure(ctx, second, SIZE);
  const bottom = lay(ctx, second, wider);
  const between = first && second ? BETWEEN : 0;
  const y = MIDDLE - (top.high + between + bottom.high) / 2;
  top.rows.forEach((row, i) =>
    text(ctx, row, 0, y + i * ROW * top.size, {
      size: top.size,
      stroke: INK,
      lw: (STROKE * top.size) / SIZE,
    }),
  );
  const under = y + top.high + between;
  const numbered = bottom.rows.findLastIndex(hasNumber);
  bottom.rows.forEach((row, i) => {
    const at = under + i * ROW * bottom.size;
    if (i === numbered) numberedRow(ctx, row, at, bottom.size, aq.param("color"), abs);
    else
      text(ctx, row, 0, at, {
        size: bottom.size,
        stroke: INK,
        lw: (STROKE * bottom.size) / SIZE,
      });
  });
});
