// 她举起速写本，一页一页翻：从三月到九月画的都是他，胎记画成了枫叶。最后一页是那张修过的照片。
import {
  backOut,
  bloom,
  blurred,
  camera,
  easeIn,
  easeInOut,
  fitLines,
  handheld,
  inkLine,
  rbox,
  shaded,
  text,
  writeOn,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { penFont } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { PAGE_H, PAGE_W, PAGES, paper, sketchPage } from "../../code/pages.js";
import { selfie, SELFIE_MARK } from "../../code/phoneui.js";
import { roofLight, rooftop } from "../../code/roof.js";
import {
  BOOK_H,
  BOOK_W,
  bookHands,
  heldBook,
  holdPose,
  holdTop,
  mixN,
  reachBook,
  sketchCover,
  sketchEdges,
  sketchSpiral,
  TOP_HIDE,
} from "../../code/sketchbook.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { disguise, mapleLeaf, tape } from "../../code/story.js";
import { backlit, herBackground, sunFlare } from "../../code/sunset.js";
import { EV } from "../../code/timing.js";

const her = person("her", "她", { who: "girl" });
const book = actor("book", "她的速写本");
const he = actor("he", "他（开头的背影）", {}, { round: true });
const note = actor("note", "红笔字");

/** 红笔的颜色：枫叶、写的字、箭头，还有她脸边害羞的短线 */
const PEN = "#e2483f";

/** 举本子时她的头在哪里、多大 */
const SHE = [600, 540];

const SHE_S = 1.9;

/** 翻页时本子的中心在画面的哪里、一页纸放大几倍 */
const BOOK = [540, 870];

const BOOK_S = 1.42;

/** 翻页时本子后面的她：和举本子最后一帧的姿势一样，两个镜头就接上了 */
const BEHIND_S = (BOOK_S * PAGE_W) / BOOK_W;

const BEHIND = [BOOK[0], BOOK[1] - (PAGE_H / 2) * BOOK_S - TOP_HIDE * BEHIND_S];

/** 从这一刻起，她把脸整个藏到本子后面，镜头跟着冲过去 */
const HIDE = EV.twist - 0.3;

/** 隔着他的肩膀，她把合着的本子举到鼻子前偷看他，最后挡住脸 */
function holdUp(ctx, abs) {
  const t = abs - EV.holdUp;
  const raise = backOut(phase(abs, EV.holdUp + 0.04, EV.holdUp + 0.3));
  const hide = easeInOut(phase(abs, HIDE, HIDE + 0.2));
  const creep = easeInOut(phase(abs, EV.holdUp, HIDE));
  const rush = easeIn(phase(abs, HIDE, EV.twist));
  const [hx, hy, hr] = handheld(abs, 2.5, 69).map((v) => v * (1 - rush));
  // 背后的天台虚着，最后停在翻页时的背景上
  ctx.save();
  camera(
    ctx,
    700,
    860,
    mixN(1.3 + 0.05 * creep, 1.5, rush),
    hr * 0.5,
    mixN(-60, -160, rush) + hx * 0.5,
    40 + hy * 0.5,
  );
  blurred(
    ctx,
    mixN(4.5, 5, rush),
    (c) => {
      rooftop(c, abs);
      roofLight(c);
    },
    "roof",
  );
  ctx.restore();
  sunFlare(ctx, 930, 900, 0.8 * (1 - rush));

  const top = holdTop(raise, hide);
  const sway = Math.sin(t * 6.5) * 0.03 * raise * (1 - hide);
  const pose = her.mood(holdPose(raise, hide, sway));
  const inHands = (c, draw) =>
    book(c, [SHE[0], SHE[1] + (top + BOOK_H / 2) * SHE_S], [BOOK_W * SHE_S, BOOK_H * SHE_S], draw);
  const herWithBook = (c) => {
    drawKid(c, SHE[0], SHE[1], SHE_S, reachBook(c, SHE, SHE_S, pose, inHands));
    inHands(c, (b) => {
      b.save();
      b.translate(SHE[0], SHE[1]);
      b.scale(SHE_S, SHE_S);
      heldBook(b, top);
      bookHands(b, top);
      b.restore();
    });
  };
  // 镜头先慢慢靠近，再冲过去，本子正好停在翻页时的位置和大小
  const pivot = [SHE[0], SHE[1] + (TOP_HIDE + BOOK_H / 2) * SHE_S];
  const from = 1 + 0.06 * creep,
    to = (BOOK_S * PAGE_W) / (BOOK_W * SHE_S);
  ctx.save();
  camera(
    ctx,
    pivot[0],
    pivot[1],
    from * Math.pow(to / from, rush),
    hr,
    mixN(hx, BOOK[0] - pivot[0], rush),
    mixN(hy, BOOK[1] - pivot[1], rush),
  );
  her(
    ctx,
    SHE,
    SHE_S,
    (c) => {
      herWithBook(c);
      backlit(c, herWithBook, "her", 0.7 * (1 - rush), 0.14 * (1 - rush));
      if (raise > 0.55 && hide < 1) {
        c.save();
        c.globalAlpha = smooth(phase(abs, EV.holdUp + 0.3, EV.holdUp + 0.45)) * (1 - hide);
        shyLines(c);
        c.restore();
      }
    },
    720,
  );
  ctx.restore();

  // 前景里他的后背，镜头冲过去时滑出画面
  blurred(
    ctx,
    4,
    (c) => {
      const at = [70 - 420 * rush, 1330 + 200 * rush];
      const s = 1.5;
      const back = { view: "back", body: "full", legs: "stand", arms: "down" };
      const box = [-215, -300, 215, 290].map((each) => each * s);
      he(c, [at[0], at[1] + 100 * s], box, (h) => {
        drawKid(h, at[0], at[1], s, back);
        disguise(h, at[0], at[1], s, back, { cap: 1 });
      });
    },
    "his back",
  );
}

/** 她脸边三道害羞的短线 */
function shyLines(c) {
  for (let i = 0; i < 3; i++)
    inkLine(
      c,
      [
        [SHE[0] + 236 + i * 18, SHE[1] - 40 + i * 22],
        [SHE[0] + 268 + i * 18, SHE[1] - 56 + i * 22],
      ],
      9390 + i,
      5,
      PEN,
    );
}

/** 最后一页上照片的左上角和宽高，不算白边 */
const PHOTO = [52, 96];

const PHOTO_W = 268;

const PHOTO_H = 384;

/** 照片四周的白边 */
const RIM = 8;

/** 最后一页：他昨晚发的照片，胎记被修掉了。她用红笔画回来，在旁边问他。 */
function photoPage(c, abs) {
  paper(c, 9530);
  const [w, h] = [PHOTO_W + RIM * 2, PHOTO_H + RIM * 2];
  const leaf = [RIM + (SELFIE_MARK[0] * PHOTO_W) / 600, RIM + (SELFIE_MARK[1] * PHOTO_H) / 860];
  c.save();
  c.translate(PHOTO[0], PHOTO[1]);
  c.rotate(-0.04);
  c.fillStyle = "rgba(60,50,40,0.18)";
  c.fillRect(10, 12, w, h);
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, w, h);
  c.save();
  c.translate(RIM, RIM);
  c.beginPath();
  c.rect(0, 0, PHOTO_W, PHOTO_H);
  c.clip();
  selfie(c, PHOTO_W, PHOTO_H, 0, 0.9);
  c.restore();
  c.strokeStyle = "rgba(70,62,52,0.5)";
  c.lineWidth = 2;
  c.strokeRect(0, 0, w, h);
  tape(c, 18, 8, 84, 24, -0.6, 9531);
  tape(c, PHOTO_W - 2, 8, 84, 24, 0.6, 9532);
  const drawn = phase(abs, EV.leafOnPhoto, EV.leafOnPhoto + 0.35);
  mapleLeaf(c, leaf[0], leaf[1], 28, -0.35, 9533, drawn, PEN, 2.5);
  c.restore();

  const words = aq.param("note");
  if (!words.trim()) return;
  const written = phase(abs, EV.why, EV.why + 0.7);
  if (written <= 0) return;
  const made = layQuestion(c, words);
  note(c, NOTE, [NOTE_W + 20, NOTE_H], (n) => question(n, made, written));
  const pointed = phase(abs, EV.why + 0.6, EV.why + 0.85);
  pointAt(c, made, [PHOTO[0] + leaf[0] + 22, PHOTO[1] + leaf[1] + 26], pointed);
}

/** 照片右边写字的地方：正中在哪里、多宽、多高 */
const NOTE = [462, 276];

const NOTE_W = 268;

const NOTE_H = 240;

/** 问话多大，一行到下一行是字号的几倍 */
const NOTE_SIZE = 66;

const NOTE_STEP = 80 / 66;

/** 问话写长了，往右让这么多，排得窄一点：行数多了，不压到旁边的照片 */
const NOTE_ASIDE = 12;

const NOTE_NARROW = 248;

/** 问话排好以后：size 和 rows 见 fitLines，x 是正中 */
function layQuestion(c, words) {
  const font = penFont(words);
  const made = fitLines(c, words, NOTE_SIZE, [NOTE_W, NOTE_H], font);
  if (made.size === NOTE_SIZE && made.rows.join("\n") === words) return { ...made, x: NOTE[0] };
  const narrow = fitLines(c, words, NOTE_SIZE, [NOTE_NARROW, NOTE_H], font);
  return { ...narrow, x: NOTE[0] + NOTE_ASIDE };
}

/** 红笔问的话，逐字写出来。写到 written（0 到 1），上一行快写完时下一行就开始。 */
function question(c, { size, rows, x }, written) {
  const font = penFont(rows.join(""));
  const pace = written * (1 + 0.75 * (rows.length - 1));
  rows.forEach((row, i) =>
    text(
      c,
      writeOn(row, pace - 0.75 * i),
      x,
      NOTE[1] + (i - (rows.length - 1) / 2) * size * NOTE_STEP,
      {
        size,
        font,
        fill: PEN,
      },
    ),
  );
}

/** 从问话最后一行下面绕到枫叶的一笔，画到 drawn（0 到 1）。问话被拖开，起笔的地方跟过去，还是指着枫叶。 */
function pointAt(c, { size, rows }, leaf, drawn) {
  if (drawn <= 0) return;
  const high = ((rows.length - 1) * NOTE_STEP + 1) * size;
  const from = carried(c, note, NOTE, [430, NOTE[1] + high / 2 + 3]);
  const bend = [300 + (from[0] - 430) / 2, 500 + (from[1] - 352) / 2];
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const u = (i / 12) * drawn;
    pts.push([
      (1 - u) * (1 - u) * from[0] + 2 * (1 - u) * u * bend[0] + u * u * leaf[0],
      (1 - u) * (1 - u) * from[1] + 2 * (1 - u) * u * bend[1] + u * u * leaf[1],
    ]);
  }
  inkLine(c, pts, 9534, 5, PEN, 0.4);
}

/** 翻起来那一页的背面 */
function pageBack(c) {
  shaded(
    c,
    () => rbox(c, 0, 0, PAGE_W, PAGE_H, 6, 9540, 0.6),
    "#efe8d8",
    () => {
      c.fillStyle = "rgba(120,100,70,0.12)";
      c.fillRect(0, 0, PAGE_W, PAGE_H);
    },
    "rgba(70,62,52,0.55)",
    2.2,
  );
}

/** 每一页翻开的时刻，最后一个是照片那页 */
const FLIPS = [...PAGES.map((each) => each.at), EV.photoPage];

/** 第 j 页：-1 是封面，画完的后面是照片 */
function page(c, abs, j) {
  if (j < 0) sketchCover(c);
  else if (j < PAGES.length) sketchPage(c, j);
  else photoPage(c, abs);
}

/** 这一刻的本子：最上面是哪一页，有没有一页正往上翻 */
function openBook(c, abs) {
  sketchEdges(c);
  // 封面踩着镜头切过来的那一刻翻开，后面每页都比节拍早一点动
  let top = -1,
    turning, // 正在翻的那一页
    k = 0; // 翻了多少，0 到 1
  FLIPS.forEach((at, j) => {
    const [start, end] = j === 0 ? [at, at + 0.16] : [at - 0.1, at + 0.06];
    if (abs >= end) top = j;
    const q = phase(abs, start, end);
    if (q > 0 && q < 1) {
      turning = j - 1;
      k = q;
    }
  });
  if (turning === undefined) page(c, abs, top);
  else {
    page(c, abs, turning + 1);
    const lift = Math.cos(Math.PI * k);
    // 翻起来的纸落在下一页上的影子
    c.fillStyle = `rgba(40,30,20,${(0.25 * Math.sin(Math.PI * k)).toFixed(3)})`;
    c.fillRect(0, 0, PAGE_W, PAGE_H * Math.max(0, lift) + 20);
    c.save();
    c.scale(1, lift);
    if (lift > 0) page(c, abs, turning);
    else pageBack(c);
    c.restore();
  }
  sketchSpiral(c);
}

/** 镜头正对着本子，一页一页翻过去，最后凑近那张照片 */
function flipThrough(ctx, abs) {
  herBackground(ctx, abs, 1.5, "sunset");
  const push = easeInOut(phase(abs, EV.photoPage + 0.1, EV.tears));
  const [hx, hy, hr] = handheld(abs, 2.5, 71);
  const pose = her.mood(holdPose(1, 1));
  const inHands = (c, draw) => book(c, BOOK, [PAGE_W * BOOK_S, PAGE_H * BOOK_S], draw);
  ctx.save();
  camera(ctx, BOOK[0], BOOK[1] - 180 * push, 1 + 0.16 * push, hr, hx, -60 * push + hy);
  her(
    ctx,
    BEHIND,
    BEHIND_S,
    (c) => {
      drawKid(c, BEHIND[0], BEHIND[1], BEHIND_S, reachBook(c, BEHIND, BEHIND_S, pose, inHands));
      inHands(c, (b) => {
        b.save();
        b.translate(BOOK[0] - (PAGE_W / 2) * BOOK_S, BOOK[1] - (PAGE_H / 2) * BOOK_S);
        b.scale(BOOK_S, BOOK_S);
        openBook(b, abs);
        b.restore();
        b.save();
        b.translate(BEHIND[0], BEHIND[1]);
        b.scale(BEHIND_S, BEHIND_S);
        bookHands(b, TOP_HIDE);
        b.restore();
      });
    },
    290,
  );
  ctx.restore();
}

stage(EV.holdUp, (ctx, abs) => {
  if (abs < EV.twist) holdUp(ctx, abs);
  else flipThrough(ctx, abs);
  bloom(ctx, 0.22, 26, 2.6);
  vignette(ctx, 0.3);
});
