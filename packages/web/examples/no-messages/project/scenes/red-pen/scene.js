// 红笔改字：一句话一个词一个词变亮，说错的字到点了用红笔划掉，旁边写上真相。
// 英文、中文各是一个片段：在预览里按住句子拖，拖的就是片段，能放到画面的任何地方，划掉的线和红笔字跟着走。
import {
  blit,
  buffer,
  curve,
  fitLines,
  measure,
  openFrame,
  paint,
  rootScale,
  ROW,
  rowsOf,
  text,
  writeOn,
} from "../../code/draw.js";
import { FONT, penFont } from "../../code/look.js";
import { clamp, phase } from "../../code/math.js";
import { actor, piece } from "../../code/stage.js";
import { litUpTo } from "./word-times.js";

/** 句子旁边写上的真相。单独拖它，最远到片段的边：再出去就被切掉了 */
const note = actor("note", "红笔写的字", {}, { within: inClip });

/** 见 actor 的 within：离片段的边至少半个自己那么远 */
function inClip(home, to, size) {
  const room = [aq.view.width, aq.view.height];
  return to.map((v, i) => {
    const edge = Math.min(size[i], room[i]) / 2;
    return clamp(v, Math.min(home[i], edge), Math.max(home[i], room[i] - edge));
  });
}

/**
 * 英文、中文各是什么样子，和字幕轨上的一样：字体、字号 size、行距 row、还没亮的颜色 dim。
 * edge 是贴着哪里排，离片段的正中多远：英文的下边、中文的上边。折了行就往外长（side 是 -1 往上、1 往下），两句不会碰到；
 * high 是最多多高。红线 pen 粗，划在字的底线上面 above 的地方；when 是从什么时候划到什么时候，从开始划算起，中文比英文晚一点；
 * seed 是红线怎么抖。红笔字写在外边：离最外面一行的红线 away，最多 room 高；keep 是句子要给它让出多高。
 */
const STYLES = {
  英文: {
    font: FONT.en,
    size: 58,
    row: 68,
    dim: "#ffffff6b",
    edge: 106.8,
    side: -1,
    high: 210,
    pen: 7,
    above: 9,
    when: [0, 0.35],
    seed: 40,
    away: 78,
    room: 80,
    keep: 72,
  },
  中文: {
    font: FONT.cn,
    size: 64,
    row: 78,
    dim: "#ffffff80",
    edge: -174,
    side: 1,
    high: 160,
    pen: 9,
    above: 24,
    when: [0.12, 0.45],
    seed: 77,
    away: 86,
    room: 158,
    keep: 0,
  },
};

/** 亮了的颜色 */
const LIT = "#ffffff";

/** 描边的颜色、有多实、有多粗：一半压在字下面 */
const OUTLINE = "#0e0c12",
  SOLID = 0.92,
  THICK = 11;

/** 一行最多多宽，比它长就折行 */
const WIDE = 948;

/** 红笔的字：字号，最多多宽 */
const NOTE = 70,
  NOTE_WIDE = 940;

/** 红笔的颜色 */
const RED = "#ff3b3b";

/**
 * 把一句话排好。rows 的每一行：words 是字，start 是它从第几个字开始，left 是左边，y 是字的底线，cross 是红线划在哪里。
 * 折行以后比 most 高，就缩小再折。
 */
function lay(ctx, line, style, most) {
  let { size } = style,
    words,
    widths;
  for (; ; size *= 0.95) {
    words = rowsOf(ctx, line, size, WIDE, style.font);
    widths = words.map((row) => measure(ctx, row, size, style.font));
    const high = (words.length * style.row * size) / style.size;
    if ((high <= most && Math.max(...widths) <= WIDE) || size < 8) break;
  }
  const step = (style.row * size) / style.size,
    high = words.length * step,
    top = style.side < 0 ? style.edge - high : style.edge;
  let from = 0;
  const rows = words.map((row, i) => {
    const start = line.indexOf(row, from);
    from = start + row.length;
    const y = Math.round(top + (i + 0.5) * step + 0.38 * size);
    return {
      words: row,
      start,
      left: -widths[i] / 2,
      y,
      cross: y - (style.above * size) / style.size,
    };
  });
  return { line, style, size, rows };
}

/** 写一句话：前 lit 个字是亮的 */
function write(ctx, { rows, size, style }, lit) {
  const set = { size, font: style.font, align: "left", base: "alphabetic" };
  // 相邻的字，描的边会叠在一起：先在旁边描实，再整个淡一点盖过来，叠着的地方才不会更黑
  const outline = buffer(ctx, "outline");
  for (const { words, left, y } of rows)
    text(outline, words, left, y, { ...set, fill: OUTLINE, stroke: OUTLINE, lw: THICK });
  blit(ctx, outline, "source-over", SOLID);
  for (const { words, start, left, y } of rows) {
    const cut = clamp(lit - start, 0, words.length);
    text(ctx, words.slice(0, cut), left, y, { ...set, fill: LIT });
    const after = left + measure(ctx, words.slice(0, cut), size, style.font);
    text(ctx, words.slice(cut), after, y, { ...set, fill: style.dim });
  }
}

/** 要划掉的字 wrong 在这句话的哪几段：[从哪里, 到哪里, 多高]。折到两行就是两段；句子里没有它，就没有 */
function places(ctx, { line, rows, size, style }, wrong) {
  const plain = (words) => words.replaceAll("\n", " ");
  const at = wrong ? plain(line).indexOf(plain(wrong)) : -1;
  if (at < 0) return [];
  return rows.flatMap(({ words, start, left, cross }) => {
    const a = clamp(at - start, 0, words.length),
      b = clamp(at + wrong.length - start, 0, words.length);
    if (a === b) return [];
    const [from, to] = [a, b].map(
      (end) => left + measure(ctx, words.slice(0, end), size, style.font),
    );
    return [[from, to, cross]];
  });
}

/** 一笔划过去，k 从 0 到 1 */
function strike(ctx, [from, to, y], k, width, seed) {
  if (k <= 0) return;
  const now = from + (to - from) * clamp(k);
  curve(
    ctx,
    [
      [from - 6, y + 4],
      [(from + now) / 2, y - 2],
      [now + 6, y + 2],
    ],
    seed,
    1.5,
  );
  paint(ctx, null, RED, width);
}

/** 插入的记号，指着划掉的那一段。side 是它在红线的上面（-1）还是下面（1） */
function caret(ctx, [from, to, y], side, alpha) {
  const x = (from + to) / 2;
  ctx.save();
  ctx.globalAlpha *= alpha;
  curve(
    ctx,
    [
      [x - 16, y + 50 * side],
      [x, y + 36 * side],
      [x + 16, y + 50 * side],
    ],
    91,
    1,
  );
  paint(ctx, null, RED, 6);
  ctx.restore();
}

piece(0, (ctx, abs) => {
  const style = STYLES[aq.param("language")],
    { side } = style,
    words = aq.param("note"),
    sentence = lay(ctx, aq.param("line"), style, style.high - (words ? style.keep : 0));
  if (sentence.line.trim()) write(ctx, sentence, litUpTo(sentence.line, abs, aq.duration));

  // 红笔从开始划的那一帧算起，手抖也是
  const seconds = abs - Math.round(aq.param("at") * 30) / 30;
  if (seconds < 0) return;
  openFrame(rootScale(), seconds);
  const crossed = places(ctx, sentence, aq.param("wrong"));
  crossed.forEach((each, i) =>
    strike(ctx, each, phase(seconds, ...style.when), style.pen, style.seed + i),
  );

  const written = phase(seconds, 0.35, 1);
  if (written <= 0 || !words) return;
  // 红笔的字挨着最外面一行，从那里往外长
  const { cross } = side < 0 ? sentence.rows[0] : sentence.rows.at(-1);
  const pointed = crossed.find(([, , y]) => y === cross);
  if (pointed) caret(ctx, pointed, side, clamp(written * 3));
  const font = penFont(words);
  const { size, rows } = fitLines(ctx, words, NOTE, [NOTE_WIDE, style.room], font);
  const step = ROW * size,
    high = (rows.length - 1) * step,
    at = [10, cross + (side * (2 * style.away + high)) / 2];
  const wide = Math.max(...rows.map((row) => measure(ctx, row, size, font)));
  note(ctx, at, [wide + 40, high + size * 1.6], (c) => {
    c.save();
    c.translate(...at);
    c.rotate(-0.035);
    writeOn(rows.join("\n"), written)
      .split("\n")
      .forEach((row, i) =>
        text(c, row, 0, i * step - high / 2, { size, font, fill: RED, stroke: "#fff", lw: 12 }),
      );
    c.restore();
  });
});
