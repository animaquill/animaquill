// 手机上的聊天界面：标题栏、一条条消息、输入框、键盘，还有头像和表情。都按 600 × 1280 的屏幕画，左上角是 0, 0。
// 消息里写什么在 story.js；这里的字是界面自己的。
import { blob, inkLine, measure, oval, paint, poly, rr, text } from "./draw.js";
import { drawKid } from "./kid.js";
import { FONT, INK } from "./look.js";
import { clamp } from "./math.js";
import { CAST, drawPerson } from "./people.js";
import { label, SH, statusBar, SW, wrap } from "./phone.js";
import { backspace } from "./symbols.js";

/** 聊天界面上自己的字，两部手机都一样，改这里一起变 */
const WORDS = {
  typing: "对方正在输入...", // 对方打字时，代替标题栏里的名字；删空了就一直是名字
  send: "发送", // 输入框里有字时，右边的绿按钮
  seconds: "″", // 语音消息有多长，跟在秒数后面
};

/** 消息和输入框里的字号 */
const FONT_SIZE = 37;

/** 一行字占多高 */
const LINE = 50;

/** 消息里一行字最多这么宽，再长就换行 */
const MESSAGE_W = 360;

/** 输入框里一行字最多这么宽 */
const DRAFT_W = 370;

/** 输入框最多长到几行，再多就只看得见最后几行 */
const DRAFT_ROWS = 7;

/** 标题栏有多高 */
const TITLE_H = 160;

/** 键盘弹出来有多高 */
const KEYBOARD_H = 420;

/** 气泡离屏幕边这么远，中间是头像 */
const BUBBLE_X = 106;

/** 键盘上的三排字母 */
const KEYS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

/** 输入框的光标和发送按钮的绿色 */
const GREEN = "#07c160";

/** 深色模式：夜里两部手机都用它 */
const DARK = {
  bg: "#111111", // 聊天的背景
  bar: "#1b1b1b", // 标题栏
  line: "#262626", // 标题栏下面的细线
  title: "#e8e8e8", // 标题和界面上的图标
  mine: "#3eb575", // 自己发的气泡
  theirs: "#2c2c2c", // 对方发的气泡
  mineText: "#0b0b0b", // 自己发的字
  theirsText: "#dcdcdc", // 对方发的字
  time: "#6f6f6f", // 中间的时间、语音的秒数
  input: "#1e1e1e", // 输入框那一条的底
  field: "#2c2c2c", // 输入框
  fieldText: "#e8e8e8", // 输入框里的字
  key: "#3a3a3c", // 键盘的键
  keyboard: "#232325", // 键盘的底
  keyText: "#eee", // 键上的字母
};

/** 浅色模式：第二天早上他的手机用它，每一项和 DARK 一样 */
const LIGHT = {
  bg: "#ededed",
  bar: "#ededed",
  line: "#d6d6d6",
  title: "#111111",
  mine: "#95ec69",
  theirs: "#ffffff",
  mineText: "#111111",
  theirsText: "#111111",
  time: "#9a9a9a",
  input: "#f7f7f7",
  field: "#ffffff",
  fieldText: "#111111",
  key: "#ffffff",
  keyboard: "#d1d3d9",
  keyText: "#222",
};

/** 头像的底色：他、她、小美 */
const AVATAR_BG = { boy: "#bcd8ec", girl: "#ffd9e2", mei: "#ffe9b0" };

// ---------------------------------------------------------------- 排字
/** 把 s 排成几行，每行不超过 room 这么宽，也在 \n 的地方换行 */
export function wrapText(ctx, s, room, size = FONT_SIZE) {
  ctx.save();
  ctx.font = `400 ${size}px ${FONT.ui}`;
  const lines = s.split("\n").flatMap((each) => wrap(ctx, each, room));
  ctx.restore();
  return lines;
}

/** 输入框里的草稿排成的几行 */
export const draftLines = (ctx, draft) => wrapText(ctx, draft, DRAFT_W);

/** mark 这几个字排在 lines 的哪里：{ j 第几行, x 离行首多远, w 多宽 }，跨行就有几段。s 是整条消息。 */
function markSpans(ctx, s, lines, mark) {
  const whole = s.replace(/\n/g, "");
  const at = whole.indexOf(mark);
  if (at < 0) return [];
  const from = Array.from(whole.slice(0, at)).length,
    to = from + Array.from(mark).length;
  const wide = (chars) => measure(ctx, chars.join(""), FONT_SIZE, FONT.ui);
  const out = [];
  let before = 0; // 前面几行一共几个字
  lines.forEach((line, j) => {
    const chars = Array.from(line);
    const a = Math.max(before, from) - before,
      b = Math.min(before + chars.length, to) - before;
    if (a < b) out.push({ j, x: wide(chars.slice(0, a)), w: wide(chars.slice(a, b)) });
    before += chars.length;
  });
  return out;
}

// ---------------------------------------------------------------- 每一样东西在屏幕的哪里
/** 输入框那一条：上沿、高、下面的键盘有多高、草稿排成的几行。草稿越长，它越往上长。 */
function inputBar(ctx, v) {
  const keys = v.keyboard ? KEYBOARD_H : 0;
  const lines = v.draft ? draftLines(ctx, v.draft).slice(-DRAFT_ROWS) : [];
  const height = 48 + Math.max(1, lines.length) * LINE + 30;
  return { top: SH - keys - height, height, keyboard: keys, lines };
}

/** 一条消息连同下面的空一共占多高。没有字的不占地方。 */
function itemHeight(ctx, it) {
  if (it.t === "sticker") return 200;
  if (it.t === "voice") return 104;
  if (it.text === "") return 0;
  if (it.t === "time") return 70;
  return wrapText(ctx, it.text, MESSAGE_W).length * LINE + 36 + 34;
}

/** 从最新的一条往上，每一条在哪里：{ it 那一条, i 第几条, y 上沿, h 占多高 }。没有字的跳过。 */
function placed(ctx, v) {
  const out = [];
  let y = inputBar(ctx, v).top - 24 + (v.scroll ?? 0);
  for (let i = v.items.length - 1; i >= 0; i--) {
    const it = v.items[i];
    const h = itemHeight(ctx, it);
    y -= h;
    if (h > 0) out.push({ it, i, y, h });
  }
  return out;
}

/** 上沿在 y 的一条消息，它的气泡：排成的几行、左上角和宽高 */
function messageBox(ctx, it, y) {
  const lines = wrapText(ctx, it.text, MESSAGE_W);
  const w = Math.max(...lines.map((line) => measure(ctx, line, FONT_SIZE, FONT.ui))) + 44;
  const x = it.me ? SW - BUBBLE_X - w : BUBBLE_X;
  return { lines, x, y, w, h: lines.length * LINE + 36 };
}

/** 第 index 条消息的气泡在屏幕的哪里 { x, y, w, h }，镜头和提示圈对着它。没有这条就是 null。 */
export function bubbleAt(ctx, v, index) {
  const at = placed(ctx, v).find(({ i }) => i === index);
  return at?.it.t === "msg" ? messageBox(ctx, at.it, at.y) : null;
}

/** 最新的一条带 mark 的消息，要划出来的字在屏幕的哪里 { x, y, w, h }，镜头对着它。没有就是 null。 */
export function markAt(ctx, v) {
  const at = placed(ctx, v).find(({ it }) => it.t === "msg" && it.mark);
  if (!at) return null;
  const box = messageBox(ctx, at.it, at.y);
  const spans = markSpans(ctx, at.it.text, box.lines, at.it.mark);
  if (!spans.length) return null;
  const left = Math.min(...spans.map((each) => each.x)),
    right = Math.max(...spans.map((each) => each.x + each.w));
  const top = at.y + 38 + spans[0].j * LINE - FONT_SIZE * 0.62,
    bottom = at.y + 38 + spans[spans.length - 1].j * LINE + FONT_SIZE * 0.62;
  return { x: box.x + 22 + left, y: top, w: right - left, h: bottom - top };
}

/** 聊天要往上翻多少（chatScreen 的 scroll），第 index 条的上沿才正好在 y */
export function scrollFor(ctx, v, index, y) {
  const at = placed(ctx, { ...v, scroll: 0 }).find(({ i }) => i === index);
  return at ? y - at.y : 0;
}

/** 发送按钮的中心，拇指按在这里 */
export function sendButtonAt(ctx, v) {
  const { top, height } = inputBar(ctx, v);
  return [SW - 60, top + height - 58];
}

/** 键盘上退格键的中心 */
export const BACKSPACE_AT = [SW - 54, SH - KEYBOARD_H + 242];

// ---------------------------------------------------------------- 小零件
/** 一个小头像，中心在 (x, y)。who 是 "boy"、"girl" 或 "mei" */
export function avatar(ctx, x, y, who, size = 68) {
  ctx.save();
  rr(ctx, x - size / 2, y - size / 2, size, size, size * 0.18);
  ctx.fillStyle = AVATAR_BG[who];
  ctx.fill();
  ctx.clip();
  if (who === "mei")
    drawPerson(ctx, x, y + size * 0.14, size / 300, {
      ...CAST.mei,
      face: "smile",
      body: "bust",
    });
  else
    drawKid(ctx, x, y + size * 0.12, size / 300, {
      who,
      body: "bust",
      eyes: who === "girl" ? "happy" : "sleepy",
      mouth: who === "girl" ? "smile" : "flat",
    });
  ctx.restore();
}

/** 一条线，两头是 a 和 b，画表情用 */
const stroke = (ctx, a, b, seed, color) => inkLine(ctx, [a, b], seed, 4, color);

/** 爱心表情：红心，旁边三颗小星，中心在 0, 0 */
export function heartSticker(ctx, seed) {
  blob(
    ctx,
    [
      [0, 0],
      [-40, -36],
      [-62, -32],
      [-62, 4],
      [0, 56],
      [62, 4],
      [62, -32],
      [40, -36],
    ],
    seed,
    1.2,
  );
  paint(ctx, "#ff5d7e", INK, 6);
  oval(ctx, -30, -18, 12, 8, seed + 1, 0.5, -0.5);
  paint(ctx, "rgba(255,255,255,0.8)", null);
  for (const [x, y] of [
    [-80, -50],
    [76, -40],
    [66, 54],
  ]) {
    stroke(ctx, [x - 10, y], [x + 10, y], seed + x, "#ffd166");
    stroke(ctx, [x, y - 10], [x, y + 10], seed + y, "#ffd166");
  }
}

/** 猫表情：一张眯着眼的猫脸 */
function catSticker(ctx, seed) {
  oval(ctx, 0, 0, 58, 50, seed + 3, 1);
  paint(ctx, "#f2c27a", INK, 5);
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [side * 20, -40],
        [side * 50, -66],
        [side * 52, -22],
      ],
      seed + side,
      0.8,
    );
    paint(ctx, "#f2c27a", INK, 5);
  }
  for (const [x, line] of [
    [-14, seed + 4],
    [14, seed + 5],
  ])
    inkLine(
      ctx,
      [
        [x - 12, 0],
        [x, -8],
        [x + 12, 0],
      ],
      line,
      4,
    );
}

/** 气泡的底，朝头像那边有个小尖。me 是自己发的，在右边 */
function bubble(ctx, { x, y, w, h }, me, color) {
  ctx.fillStyle = color;
  rr(ctx, x, y, w, h, 12);
  ctx.fill();
  const edge = me ? x + w : x;
  ctx.beginPath();
  ctx.moveTo(edge, y + 22);
  ctx.lineTo(edge + (me ? 12 : -12), y + 30);
  ctx.lineTo(edge, y + 38);
  ctx.fill();
}

/** 一个描边的圆，界面上的图标 */
function ring(ctx, x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, 22, 0, Math.PI * 2);
  ctx.stroke();
}

// ---------------------------------------------------------------- 一条一条的消息
/** 一条文字消息。有 mark 的，那几个字从左到右刷上荧光笔，刷到 markK */
function message(ctx, it, y, colors) {
  const box = messageBox(ctx, it, y);
  bubble(ctx, box, it.me, it.me ? colors.mine : colors.theirs);
  const x = box.x + 22;
  const write = (line, j, fill) =>
    text(ctx, line, x, y + 38 + j * LINE, {
      size: FONT_SIZE,
      font: FONT.ui,
      fill,
      align: "left",
    });
  // 荧光笔这一刻刷到的每一段：第几行、左上角和宽高
  const marked = [];
  if (it.mark) {
    const spans = markSpans(ctx, it.text, box.lines, it.mark);
    let left = (it.markK ?? 1) * spans.reduce((sum, each) => sum + each.w, 0);
    for (const each of spans) {
      const w = Math.min(each.w, left);
      left -= each.w;
      if (w <= 0) break;
      const top = y + 38 + each.j * LINE - FONT_SIZE * 0.55;
      marked.push({ j: each.j, at: [x + each.x - 3, top, w + 6, FONT_SIZE * 1.1] });
    }
  }
  ctx.fillStyle = "rgba(255,210,80,0.78)";
  for (const { at } of marked) {
    rr(ctx, ...at, 6);
    ctx.fill();
  }
  box.lines.forEach((line, j) => write(line, j, it.me ? colors.mineText : colors.theirsText));
  // 刷到的字变黑，才看得清
  for (const { j, at } of marked) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(...at);
    ctx.clip();
    write(box.lines[j], j, "#141414");
    ctx.restore();
  }
}

/** 一条语音：三道声波，旁边是几秒。越长，气泡越宽 */
function voice(ctx, { me, secs }, y, colors) {
  const w = 120 + secs * 3;
  const x = me ? SW - BUBBLE_X - w : BUBBLE_X;
  bubble(ctx, { x, y, w, h: 70 }, me, me ? colors.mine : colors.theirs);
  const turn = me ? Math.PI : 0;
  ctx.strokeStyle = me ? colors.mineText : colors.theirsText;
  ctx.lineWidth = 4;
  for (let r = 1; r <= 3; r++) {
    ctx.beginPath();
    const middle = me ? x + w - 40 : x + 32;
    ctx.arc(middle, y + 35, r * 8, turn - Math.PI * 0.25, turn + Math.PI * 0.25);
    ctx.stroke();
  }
  text(ctx, `${secs}${WORDS.seconds}`, me ? x - 30 : x + w + 30, y + 36, {
    size: 26,
    font: FONT.ui,
    fill: colors.time,
  });
}

/** 全部消息，从最新的往上画，只画看得见的。top 是输入框的上沿 */
function messages(ctx, v, top, colors) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, TITLE_H, SW, top - TITLE_H);
  ctx.clip();
  for (const { it, i, y, h } of placed(ctx, v)) {
    if (y > top + 40 || y + h < 120) continue;
    if (it.t === "time") {
      label(ctx, it.text, SW / 2, y + 36, SW - 80, { size: 22, fill: colors.time });
      continue;
    }
    const pop = it.t === "voice" ? 1 : clamp(it.pop ?? 1);
    if (pop <= 0) continue;
    avatar(ctx, it.me ? SW - 56 : 56, y + 34, it.me ? v.me : v.them);
    // 从靠头像的一角弹出来
    const corner = it.me ? SW - BUBBLE_X : BUBBLE_X;
    const k = 0.6 + 0.4 * pop;
    ctx.save();
    ctx.translate(corner, y);
    ctx.scale(k, k);
    ctx.translate(-corner, -y);
    ctx.globalAlpha *= pop;
    if (it.t === "msg") message(ctx, it, y, colors);
    else if (it.t === "voice") voice(ctx, it, y, colors);
    else {
      ctx.translate(it.me ? SW - 210 : 210, y + 96);
      (it.kind === "heart" ? heartSticker : catSticker)(ctx, 2600 + i);
    }
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- 整个界面
/** 标题栏：状态栏、返回、对方的名字（对方在打字时换成提示）、更多 */
function titleBar(ctx, v, colors) {
  ctx.fillStyle = colors.bar;
  ctx.fillRect(0, 0, SW, TITLE_H);
  statusBar(ctx, { time: v.time, airplane: false, battery: 0.4, dark: !v.dark });
  text(ctx, "‹", 40, 120, { size: 60, font: FONT.ui, fill: colors.title });
  label(ctx, (v.typing && WORDS.typing) || v.title, SW / 2, 120, SW - 200, {
    size: 32,
    weight: 700,
    fill: colors.title,
  });
  text(ctx, "···", SW - 50, 116, { size: 40, font: FONT.ui, weight: 700, fill: colors.title });
  ctx.fillStyle = colors.line;
  ctx.fillRect(0, TITLE_H - 2, SW, 2);
}

/** 输入框：草稿、一闪一闪的光标，有字时右边是发送按钮，没字时是加号 */
function inputField(ctx, abs, v, bar, colors) {
  const { top, height, lines } = bar;
  const blink = v.caret && Math.floor(abs * 3) % 2 === 0;
  const x = 84;
  ring(ctx, 44, top + height - 58, colors.title);
  ctx.fillStyle = colors.field;
  rr(ctx, x, top + 22, SW - x - (v.draft ? 116 : 84), height - 44, 10);
  ctx.fill();
  lines.forEach((line, j) =>
    text(ctx, line, x + 16, top + 50 + j * LINE, {
      size: FONT_SIZE,
      font: FONT.ui,
      fill: colors.fieldText,
      align: "left",
    }),
  );
  ctx.fillStyle = GREEN;
  if (v.draft) {
    const last = measure(ctx, lines[lines.length - 1], FONT_SIZE, FONT.ui);
    if (blink) ctx.fillRect(x + 16 + last + 3, top + 30 + (lines.length - 1) * LINE, 3, 40);
    if (WORDS.send === "") return;
    ctx.fillStyle = (v.sendHot ?? 0) > 0.5 ? "#04803d" : GREEN;
    rr(ctx, SW - 104, top + height - 88, 88, 60, 10);
    ctx.fill();
    label(ctx, WORDS.send, SW - 60, top + height - 57, 76, {
      size: 28,
      weight: 700,
      fill: "#fff",
    });
  } else {
    if (blink) ctx.fillRect(x + 16, top + 38, 3, 40);
    ring(ctx, SW - 46, top + height / 2, colors.title);
    text(ctx, "+", SW - 46, top + height / 2 - 1, {
      size: 36,
      font: FONT.ui,
      fill: colors.title,
    });
  }
}

/** 键盘：三排字母和退格 */
function keyboard(ctx, colors) {
  const top = SH - KEYBOARD_H;
  const wide = 52,
    gap = 6;
  ctx.fillStyle = colors.keyboard;
  ctx.fillRect(0, top, SW, KEYBOARD_H);
  KEYS.forEach((row, r) => {
    const left = (SW - (row.length * wide + (row.length - 1) * gap)) / 2;
    for (let i = 0; i < row.length; i++) {
      const x = left + i * (wide + gap);
      ctx.fillStyle = colors.key;
      rr(ctx, x, top + 20 + r * 92, wide, 76, 8);
      ctx.fill();
      text(ctx, row[i], x + wide / 2, top + 58 + r * 92, {
        size: 28,
        font: FONT.ui,
        fill: colors.keyText,
      });
    }
  });
  ctx.fillStyle = colors.key;
  rr(ctx, SW - 92, top + 204, 76, 76, 8);
  ctx.fill();
  backspace(ctx, ...BACKSPACE_AT, 26, colors.keyText);
}

/**
 * 整个聊天界面。v 是这一刻的样子：
 *   title、time     标题栏里对方的名字、左上角的时间
 *   me、them        两边的头像："boy"、"girl"、"mei"
 *   items           一条条消息，从早到晚，写法见 story.js 的 HISTORY。另外可以有 pop（弹出来几成），
 *                   mark 和 markK（用荧光笔划出哪几个字、划到几成）
 *   typing          对方正在输入
 *   draft、caret    输入框里的字、要不要光标
 *   sendHot         发送按钮按下去了，1 是按着
 *   keyboard        键盘开着
 *   scroll          往上翻了多少
 *   dark            深色模式
 */
export function chatScreen(ctx, abs, v) {
  const colors = v.dark ? DARK : LIGHT;
  const bar = inputBar(ctx, v);
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, SW, SH);
  messages(ctx, v, bar.top, colors);
  titleBar(ctx, v, colors);
  ctx.fillStyle = colors.input;
  ctx.fillRect(0, bar.top, SW, bar.height + bar.keyboard);
  inputField(ctx, abs, v, bar, colors);
  if (v.keyboard) keyboard(ctx, colors);
}
