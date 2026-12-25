// 红笔改字：一句话一个词一个词变亮，正唱着的词换一种颜色；说错的字到点了用红笔划掉，旁边写上真相。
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
import { sungAt } from "./word-times.js";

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
 * 英文、中文各是什么样子，和字幕轨上的一样：字体、字号 size、行距 row、还没亮的颜色 dim、唱到时弹多大 pop。
 * edge 是贴着哪里排，离片段的正中多远：英文的下边、中文的上边。折了行就往外长（side 是 -1 往上、1 往下），两句不会碰到；
 * high 是最多多高。红线 pen 粗，划在字的底线上面 above 的地方；when 是从什么时候划到什么时候，从开始划算起，中文比英文晚一点；
 * seed 是红线怎么抖；each 是 true 就一个词划一笔，不是就一笔划到底。红笔字写在外边：离最外面一行的红线 away，最多 room 高；keep 是句子要给它让出多高。
 */
const STYLES = {
  英文: {
    font: FONT.en,
    size: 58,
    row: 68,
    dim: "#ffffff6b",
    pop: 0.06,
    edge: 106.8,
    side: -1,
    high: 210,
    pen: 7,
    above: 7,
    when: [0, 0.35],
    seed: 40,
    each: true,
    away: 78,
    room: 80,
    keep: 72,
  },
  中文: {
    font: FONT.cn,
    size: 64,
    row: 78,
    dim: "#ffffff80",
    pop: 0.08,
    edge: -174,
    side: 1,
    high: 160,
    pen: 9,
    above: 24,
    when: [0.12, 0.5],
    seed: 77,
    each: false,
    away: 86,
    room: 158,
    keep: 0,
  },
};

/** 唱过的词的颜色；正唱着的是参数 color */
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

/** 写一句话：前 lit 个字是亮的，从第 now 个到第 lit 个正唱着，是 color 的颜色，唱到它 since 秒了 */
function write(ctx, { rows, size, style }, { now, lit, since }, color) {
  const set = { size, font: style.font, align: "left", base: "alphabetic" };
  // 唱到的词弹一下：以自己的正中大一点、高一点，0.3 秒里回到原样
  const pop = style.pop * (1 - phase(since, 0, 0.3));
  const parts = rows.flatMap(({ words, start, left, y }) => {
    let [a, b] = [now, lit].map((at) => clamp(at - start, 0, words.length));
    // 词前面的空格不算它的，不然正中会偏
    while (a < b && words[a] === " ") a++;
    return [
      [0, a, LIT, 0],
      [a, b, color, pop],
      [b, words.length, style.dim, 0],
    ]
      .filter(([from, to]) => to > from)
      .map(([from, to, fill, up]) => {
        const part = words.slice(from, to),
          x = left + measure(ctx, words.slice(0, from), size, style.font);
        return { part, x, y, fill, up, wide: measure(ctx, part, size, style.font) };
      });
  });
  const put = (c, { part, x, y, up, wide }, look) => {
    const middle = [x + wide / 2, y - 0.38 * size];
    c.save();
    c.translate(middle[0], middle[1] - (up * size) / 2);
    c.scale(1 + up, 1 + up);
    text(c, part, x - middle[0], y - middle[1], { ...set, ...look });
    c.restore();
  };
  // 相邻的字，描的边会叠在一起：先在旁边描实，再整个淡一点盖过来，叠着的地方才不会更黑
  const outline = buffer(ctx, "outline");
  for (const each of parts) put(outline, each, { fill: OUTLINE, stroke: OUTLINE, lw: THICK });
  blit(ctx, outline, "source-over", SOLID);
  for (const each of parts) put(ctx, each, { fill: each.fill });
}

/** 要划掉的字 wrong 在这句话的哪几段：[从哪里, 到哪里, 多高]。折到两行就是两段；each 是每个词一段；句子里没有它，就没有 */
function places(ctx, { line, rows, size, style }, wrong, each) {
  const plain = (words) => words.replaceAll("\n", " ");
  const at = wrong ? plain(line).indexOf(plain(wrong)) : -1;
  if (at < 0) return [];
  return rows.flatMap(({ words, start, left, cross }) => {
    const a = clamp(at - start, 0, words.length),
      b = clamp(at + wrong.length - start, 0, words.length);
    const some = [...words.slice(a, b).matchAll(each ? /\S+/g : /\S.*/g)];
    return some.map(({ 0: part, index }) => {
      const [from, to] = [a + index, a + index + part.length].map(
        (end) => left + measure(ctx, words.slice(0, end), size, style.font),
      );
      return [from, to, cross];
    });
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
  if (sentence.line.trim()) {
    const song = { number: aq.param("number"), language: aq.param("language") };
    write(ctx, sentence, sungAt(sentence.line, abs, aq.duration, song), aq.param("color"));
  }

  // 红笔从开始划的那一帧算起，手抖也是
  const seconds = abs - Math.round(aq.param("at") * 30) / 30;
  if (seconds < 0) return;
  openFrame(rootScale(), seconds);
  const wrong = aq.param("wrong");
  places(ctx, sentence, wrong, style.each).forEach((each, i) =>
    strike(ctx, each, phase(seconds, ...style.when), style.pen, style.seed + i),
  );

  const written = phase(seconds, 0.45, 1.25);
  if (written <= 0 || !words) return;
  // 红笔的字挨着最外面一行，从那里往外长
  const { cross } = side < 0 ? sentence.rows[0] : sentence.rows.at(-1);
  const pointed = places(ctx, sentence, wrong, false).find(([, , y]) => y === cross);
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
