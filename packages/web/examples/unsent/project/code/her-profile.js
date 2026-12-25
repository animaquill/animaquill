// 聊天软件里她的朋友圈和个人主页，都按 600 × 1280 的屏幕画，左上角是 0, 0。她的名字在 story.js。
import { avatar, wrapText } from "./chat.js";
import { inkLine, measure, oval, paint, rr, text, vgrad } from "./draw.js";
import { drawKid } from "./kid.js";
import { COLOR, FONT } from "./look.js";
import { clamp } from "./math.js";
import { label, SH, statusBar, SW } from "./phone.js";
import { through } from "./stage.js";
import { HER_NAME, LOOKING_BACK } from "./story.js";

/** 这两个页面上的字，改这里一起变 */
const WORDS = {
  caption: "今天好开心～", // 朋友圈那一条写的话，长了会换行，把照片往下推
  ago: "5分钟前", // 照片下面，那一条是什么时候发的，红圈圈的就是它
  signature: "夏天快乐", // 主页上，名字下面的签名
  message: "发消息", // 主页最下面的按钮
};

/** 朋友圈那一条从这里开始 */
const POST_Y = 500;

/** 名字、写的话、照片、时间都从这里对齐 */
const POST_X = 112;

/** 名字和写的话最多这么宽 */
const POST_W = 440;

/** 写的话一行占多高 */
const CAPTION_LINE = 42;

/** 朋友圈里的照片，边长 */
const PHOTO = 400;

/** 名字和按钮上偏蓝的灰 */
const LINK = "#576b95";

/** 主页上照片这么高 */
const PORTRAIT_H = 860;

/** 一朵向日葵的花瓣：中心在 (cx, cy)，离中心 r，每片长 rx、宽 ry */
function petals(ctx, cx, cy, r, rx, ry, seed, paintPetal) {
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    oval(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, rx, ry, seed + k, 0.4, a);
    paintPetal();
  }
}

/** 朋友圈顶上的封面：暖色的底，一排小向日葵 */
function cover(ctx) {
  ctx.fillStyle = vgrad(ctx, 0, 420, [
    [0, "#ffd36e"],
    [1, "#ffb38a"],
  ]);
  ctx.fillRect(0, 0, SW, 400);
  for (let i = 0; i < 5; i++) {
    const cx = 60 + i * 120,
      cy = 300 + (i % 2) * 40;
    petals(ctx, cx, cy, 22, 12, 7, 2700 + i * 10, () => paint(ctx, "#ffe14d", null));
    oval(ctx, cx, cy, 13, 13, 2760 + i, 0.4);
    paint(ctx, "#7a4a24", null);
  }
}

/** 朋友圈那一条写的话，排成几行 */
const captionLines = (ctx) => wrapText(ctx, WORDS.caption, POST_W, 30);

/** 朋友圈那张照片在屏幕的哪里 { x, y, w, h }。写的话多一行，照片就往下一行。 */
export function postPhoto(ctx) {
  const more = (captionLines(ctx).length - 1) * CAPTION_LINE;
  return { x: POST_X, y: POST_Y + 96 + more, w: PHOTO, h: PHOTO };
}

/** 用红笔圈住照片下面的「5分钟前」，画到 k 成。字越长，圈越大 */
function circleAgo(ctx, y, k) {
  if (k <= 0 || WORDS.ago === "") return;
  const half = Math.max(76, measure(ctx, WORDS.ago, 28, FONT.ui) / 2 + 26);
  ctx.save();
  ctx.strokeStyle = COLOR.red;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(POST_X - 28 + half, y, half, 32, -0.05, 0, Math.PI * 2 * k);
  ctx.stroke();
  ctx.restore();
}

/**
 * 她的朋友圈，深色模式：封面、头像和名字，下面是她刚发的一条。
 * photo(ctx, x, y, w, h) 画那张照片；mark 是红圈画到几成，0 到 1。
 */
export function momentsScreen(ctx, { photo, mark }) {
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, SW, SH);
  cover(ctx);
  statusBar(ctx, { time: LOOKING_BACK, airplane: false, battery: 0.39 });
  label(ctx, HER_NAME, SW - 150, 372, 400, {
    size: 34,
    weight: 700,
    fill: "#fff",
    align: "right",
    shadow: 6,
  });
  avatar(ctx, SW - 80, 380, "girl", 110);
  avatar(ctx, 60, POST_Y + 36, "girl");
  label(ctx, HER_NAME, POST_X, POST_Y + 16, POST_W, {
    size: 30,
    weight: 700,
    fill: LINK,
    align: "left",
  });
  captionLines(ctx).forEach((line, j) =>
    text(ctx, line, POST_X, POST_Y + 64 + j * CAPTION_LINE, {
      size: 30,
      font: FONT.ui,
      fill: "#ddd",
      align: "left",
    }),
  );
  const at = postPhoto(ctx);
  photo(ctx, at.x, at.y, at.w, at.h);
  const footer = at.y + at.h + 44;
  label(ctx, WORDS.ago, POST_X, footer, 330, { size: 28, fill: "#b4b4b4", align: "left" });
  circleAgo(ctx, footer, clamp(mark));
  // 右下角两个点的按钮
  ctx.fillStyle = "#2a2a2a";
  rr(ctx, SW - 110, footer - 20, 66, 40, 8);
  ctx.fill();
  text(ctx, "··", SW - 77, footer - 6, { size: 30, font: FONT.ui, weight: 700, fill: LINK });
}

/** 她的头像照片：站在向日葵前面笑，脸在 (300, 470)。she 是场景里的她（person），给了就能单独拖。 */
function sunflowerPortrait(ctx, she) {
  ctx.fillStyle = vgrad(ctx, 0, PORTRAIT_H, [
    [0, "#9fd4f5"],
    [0.62, "#fff1b8"],
    [1, "#ffd36e"],
  ]);
  ctx.fillRect(0, 0, SW, PORTRAIT_H);
  for (let i = 0; i < 9; i++) {
    const cx = (i * 83) % SW,
      cy = 700 + (i % 3) * 60;
    petals(ctx, cx, cy, 30, 16, 9, 2800 + i * 10, () =>
      paint(ctx, "#ffd23a", "rgba(0,0,0,0.25)", 2),
    );
    oval(ctx, cx, cy, 18, 18, 2890 + i, 0.4);
    paint(ctx, "#7a4a24", null);
  }
  const face = [SW / 2, 470],
    s = 1.15;
  const pose = {
    who: "girl",
    outfit: "cardigan",
    body: "bust",
    eyes: "happy",
    mouth: "grin",
    tilt: 0.06,
    blush: 0.5,
  };
  if (she) she(ctx, face, s, (c) => drawKid(c, ...face, s, she.mood(pose)));
  else drawKid(ctx, ...face, s, pose);
}

/** 签名前面的小太阳 */
function littleSun(ctx, x, y) {
  oval(ctx, x, y, 16, 16, 2900, 0.5);
  paint(ctx, "#ffcc33", null);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const ray = (r) => [x + Math.cos(a) * r, y + Math.sin(a) * r];
    inkLine(ctx, [ray(22), ray(30)], 2901 + k, 3, "#ffcc33");
  }
}

/**
 * 她的个人主页：上面是能左右滑的照片，下面是名字、签名、按钮。
 *   photos   排在头像照片前面的照片，每个是一个函数，画在 600 × 860 里
 *   at       正看着第几张，从 0 数，滑到一半是小数；不给就是最后一张，她的头像照片
 *   time     手机左上角的时间
 *   she      场景里的她（person），给了，头像照片里的她就能单独拖
 */
export function profileScreen(ctx, abs, o = {}) {
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, SW, SH);
  const photos = [...(o.photos ?? []), (c) => sunflowerPortrait(c, o.she)];
  const at = o.at ?? photos.length - 1;
  photos.forEach((draw, i) => {
    const dx = (i - at) * (SW + 16);
    if (Math.abs(dx) >= SW + 16) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, 0, SW, PORTRAIT_H);
    ctx.clip();
    ctx.translate(dx, 0);
    through(ctx, [0, 0, SW, PORTRAIT_H], () => draw(ctx));
    ctx.restore();
  });
  // 右上角的第几张
  if (photos.length > 1) {
    const count = `${Math.min(photos.length, Math.round(at) + 1)}/${photos.length}`;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    rr(ctx, SW - 128, 96, 92, 48, 24);
    ctx.fill();
    text(ctx, count, SW - 82, 121, { size: 28, font: FONT.ui, weight: 700, fill: "#fff" });
  }
  statusBar(ctx, { time: o.time, airplane: false, battery: 0.38 });
  label(ctx, HER_NAME, 50, 930, SW - 100, {
    size: 52,
    weight: 700,
    fill: "#f2f2f2",
    align: "left",
  });
  if (WORDS.signature !== "") {
    littleSun(ctx, 66, 1010);
    label(ctx, WORDS.signature, 106, 1012, SW - 150, { size: 32, fill: "#bbb", align: "left" });
  }
  if (WORDS.message === "") return;
  ctx.fillStyle = "#1f1f1f";
  rr(ctx, 40, 1090, SW - 80, 100, 14);
  ctx.fill();
  label(ctx, WORDS.message, SW / 2, 1140, SW - 130, { size: 34, weight: 700, fill: "#7aa8d8" });
}
