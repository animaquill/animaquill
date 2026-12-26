// 全片共用的画图工具：缓动、手绘线条和形状、写字、镜头、虚化、打光、胶片质感。要改画风或加特效时来这里。
import { FONT, INK } from "./look.js";
import { clamp } from "./math.js";

/** 设计坐标的宽和高：所有东西按 1080 × 1920 画，再缩放到实际的画布上。 */
export const W = 1080;

export const H = 1920;

// ---------------------------------------------------------------- 缓动
/** 0 到 1 的进度，先快后慢。超出范围的按两端算。 */
export const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);

/** 0 到 1 的进度，先慢后快。 */
export const easeIn = (t) => Math.pow(clamp(t), 3);

/** 0 到 1 的进度，冲过 1 一点再弹回来，用在东西弹出来的时候。 */
export const backOut = (t) => {
  const v = clamp(t);
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(v - 1, 3) + c * Math.pow(v - 1, 2);
};

// ---------------------------------------------------------------- 固定的随机数和线的抖动
/** 由 n 算出一个 0 到 1 的数：n 一样，数就一样，每次播放画面都相同。 */
export function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** 手绘的线抖到第几步，openFrame 每秒换 8 次。 */
export let boil = 0;

/** -amp 到 amp 之间的抖动量，跟着 boil 换。seed 用来区分不同的点。 */
export const jit = (seed, amp) => (hash(seed * 12.9898 + boil * 78.233) - 0.5) * 2 * amp;

// ---------------------------------------------------------------- 手绘形状
/** 把一条经过各点的平滑曲线接到当前路径上。p 是 [x, y] 的数组，closed 表示首尾相连。 */
export function spline(ctx, p, closed) {
  const n = p.length;
  if (n < 2) return;
  const at = (i) => (closed ? p[(i + n) % n] : p[Math.max(0, Math.min(n - 1, i))]);
  ctx.moveTo(p[0][0], p[0][1]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1),
      p1 = at(i),
      p2 = at(i + 1),
      p3 = at(i + 2);
    ctx.bezierCurveTo(
      p1[0] + (p2[0] - p0[0]) / 6,
      p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6,
      p2[1] - (p3[1] - p1[1]) / 6,
      p2[0],
      p2[1],
    );
  }
  if (closed) ctx.closePath();
}

/** 把每个点抖开一点，amp 是最多挪多远。返回新的点。 */
export const jitter = (pts, seed, amp) =>
  pts.map(([x, y], i) => [x + jit(seed + i * 3.1, amp), y + jit(seed + i * 5.7 + 0.5, amp)]);

/** 开一条新路径：经过各点的手绘封闭形状。只做路径，上色用 paint。 */
export function blob(ctx, pts, seed, amp = 1.6) {
  ctx.beginPath();
  spline(ctx, jitter(pts, seed, amp), true);
}

/** 开一条新路径：经过各点的手绘曲线，首尾不连。 */
export function curve(ctx, pts, seed, amp = 1.4) {
  ctx.beginPath();
  spline(ctx, jitter(pts, seed, amp), false);
}

/** 开一条新路径：直边的多边形，边略抖，适合翘起的头发和尖的东西。closed 为 false 时不连回起点。 */
export function poly(ctx, pts, seed, amp = 1.4, closed = true) {
  const p = jitter(pts, seed, amp);
  ctx.beginPath();
  ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
  if (closed) ctx.closePath();
}

/** 椭圆上均匀取 n 个点。rot 是弧度。 */
export function ellipsePts(cx, cy, rx, ry, n = 14, rot = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx,
      y = Math.sin(a) * ry;
    out.push([
      cx + x * Math.cos(rot) - y * Math.sin(rot),
      cy + x * Math.sin(rot) + y * Math.cos(rot),
    ]);
  }
  return out;
}

/** 手绘的椭圆路径，(cx, cy) 是圆心，rx、ry 是两个半径，rot 是弧度。大的椭圆多取几个点。 */
export function oval(ctx, cx, cy, rx, ry, seed, amp = 1.5, rot = 0) {
  blob(ctx, ellipsePts(cx, cy, rx, ry, rx + ry > 120 ? 16 : 10, rot), seed, amp);
}

/** 圆角矩形上的一圈点，给 blob 用。(x, y) 是左上角，r 是圆角半径。 */
export function rrectPts(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  // 0.29 约等于 1 - cos45°，让角上多取的那个点落在圆弧上。
  const k = 0.29 * r;
  return [
    [x + r, y],
    [x + w / 2, y],
    [x + w - r, y],
    [x + w - k, y + k],
    [x + w, y + r],
    [x + w, y + h / 2],
    [x + w, y + h - r],
    [x + w - k, y + h - k],
    [x + w - r, y + h],
    [x + w / 2, y + h],
    [x + r, y + h],
    [x + k, y + h - k],
    [x, y + h - r],
    [x, y + h / 2],
    [x, y + r],
    [x + k, y + k],
  ];
}

/** 手绘的圆角矩形路径。 */
export function rbox(ctx, x, y, w, h, r, seed, amp = 1.4) {
  blob(ctx, rrectPts(x, y, w, h, r), seed, amp);
}

/** 不抖的圆角矩形路径，画手机界面这类要规整的东西用。 */
export function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** 给当前路径填色再描边。fill 或 stroke 传 null 就跳过那一步，lw 是线宽。 */
export function paint(ctx, fill, stroke = INK, lw = 5) {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke && lw > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }
}

/** 画一条手绘的线。 */
export function inkLine(ctx, pts, seed, lw = 4, color = INK, amp = 1.3) {
  curve(ctx, pts, seed, amp);
  paint(ctx, null, color, lw);
}

// ---------------------------------------------------------------- 搭身体和物件用的几个函数
/** 两点之间按 t（0 是 a，1 是 b）取一个点。 */
export const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** 沿一条折线的管子的轮廓点（四肢、尾巴、发束）。widths 是各点处的粗细，capA、capB 决定两头要不要圆头。 */
export function tubePts(spine, widths, capA = true, capB = true) {
  const n = spine.length;
  const left = [],
    right = [];
  const dir = (i) => {
    const a = spine[Math.max(0, i - 1)],
      b = spine[Math.min(n - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  for (let i = 0; i < n; i++) {
    const [dx, dy] = dir(i);
    const w = widths[Math.min(i, widths.length - 1)] / 2;
    left.push([spine[i][0] - dy * w, spine[i][1] + dx * w]);
    right.push([spine[i][0] + dy * w, spine[i][1] - dx * w]);
  }
  const out = [];
  if (capA) {
    const [dx, dy] = dir(0);
    const w = widths[0] / 2;
    out.push([
      spine[0][0] - dx * w * 0.7 - dy * w * 0.7,
      spine[0][1] - dy * w * 0.7 + dx * w * 0.7,
    ]);
  }
  out.push(...left);
  if (capB) {
    const [dx, dy] = dir(n - 1);
    const w = widths[Math.min(n - 1, widths.length - 1)] / 2;
    out.push([spine[n - 1][0] + dx * w * 0.8, spine[n - 1][1] + dy * w * 0.8]);
  }
  out.push(...right.toReversed());
  if (capA) {
    const [dx, dy] = dir(0);
    const w = widths[0] / 2;
    out.push([
      spine[0][0] - dx * w * 0.7 + dy * w * 0.7,
      spine[0][1] - dy * w * 0.7 - dx * w * 0.7,
    ]);
  }
  return out;
}

/** 两节的肢体（肩、肘、腕，或胯、膝、踝）：从 a 伸向 target，l1、l2 是两节的长度，bend 取 1 或 -1 决定往哪边弯。返回 [关节, 末端]，够不着时末端停在伸得到的地方。 */
export function ik2(a, target, l1, l2, bend) {
  const dx = target[0] - a[0],
    dy = target[1] - a[1];
  const d = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.01, Math.hypot(dx, dy)));
  const base = Math.atan2(dy, dx);
  const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const ang = base - bend * Math.acos(Math.max(-1, Math.min(1, cos)));
  const elbow = [a[0] + Math.cos(ang) * l1, a[1] + Math.sin(ang) * l1];
  const end = [a[0] + Math.cos(base) * d, a[1] + Math.sin(base) * d];
  return [elbow, end];
}

/** 填一个形状，在它里面让 inside 画明暗和花纹，最后描边。path 是建路径的函数，会被调用几次。 */
export function shaded(ctx, path, fill, inside, stroke = INK, lw = 5) {
  path();
  ctx.fillStyle = fill;
  ctx.fill();
  if (inside) {
    ctx.save();
    path();
    ctx.clip();
    inside();
    ctx.restore();
  }
  if (stroke && lw > 0) {
    path();
    paint(ctx, null, stroke, lw);
  }
}

/** 画布用的 font 字符串，family 默认是中文字体。 */
export function font(size, family = FONT.cn, weight = 400) {
  return `${weight} ${Math.round(size * 100) / 100}px ${family}`;
}

/**
 * 写一行字。st 里 size 必填；font、weight、align、base、alpha、fill（默认白色）可选；room 是最多这么宽，太长就缩小；
 * shadow 是投影的模糊大小；同时给 stroke 和 lw 就先描一圈边。
 */
export function text(ctx, s, x, y, st) {
  const size = st.room ? fit(ctx, s, st.size, st.room, st.font, st.weight) : st.size;
  ctx.save();
  ctx.font = font(size, st.font ?? FONT.cn, st.weight ?? 400);
  ctx.textAlign = st.align ?? "center";
  ctx.textBaseline = st.base ?? "middle";
  if (st.alpha !== undefined) ctx.globalAlpha *= st.alpha;
  if (st.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = st.shadow;
    ctx.shadowOffsetY = st.shadow * 0.25;
  }
  ctx.fillStyle = st.fill ?? "#fff";
  ctx.fillText(s, x, y);
  ctx.restore();
}

/** 一行字按这个字号和字体有多宽。 */
export function measure(ctx, s, size, family = FONT.cn, weight = 400) {
  ctx.save();
  ctx.font = font(size, family, weight);
  const w = ctx.measureText(s).width;
  ctx.restore();
  return w;
}

/** words 写成多大，才不超过 room 这么宽：放得下就是 size，放不下就缩小 */
export const fit = (ctx, words, size, room, family = FONT.cn, weight = 400) =>
  Math.min(size, (size * room) / Math.max(1, measure(ctx, words, size, family, weight)));

/** 能折行的地方：空格后面，汉字前后；逗号、句号这些不放在行首，左引号、左括号不放在行尾 */
const BREAKS =
  /(?<=[ -])|(?<=[\p{Script=Han}，。、！？：；”’）》】…—])(?![ ，。、！？：；”’）》】…—])|(?<=[^“‘（《【￥ ])(?=[\p{Script=Han}“‘（《【￥])/u;

/** 把 words 折成几行，每行不超过 room 这么宽；字里写的换行照样换行。 */
export function rowsOf(ctx, words, size, room, family = FONT.cn, weight = 400) {
  const rows = [];
  for (const written of words.split("\n")) {
    let row = "";
    for (const part of written.split(BREAKS)) {
      if (row && measure(ctx, (row + part).trimEnd(), size, family, weight) > room) {
        rows.push(row.trimEnd());
        row = part;
      } else row += part;
    }
    rows.push(row.trimEnd());
  }
  return rows;
}

/** fitLines 里，一行字最多缩到这么小，再长就折行 */
const SHRINK = 0.75;

/** fitLines 折出来的几行，行距是字号的几倍 */
export const ROW = 1.25;

/**
 * words 写进 room 宽、high 高的一块地方，该写多大、折成几行，返回 { size, rows }。写得下就一行；
 * 长一点就缩小，缩到四分之三还放不下就折行，折了还放不下再接着缩。
 */
export function fitLines(ctx, words, size, [room, high], family = FONT.cn, weight = 400) {
  const alone = fit(ctx, words, size, room, family, weight);
  if (!words.includes("\n") && alone >= size * SHRINK) return { size: alone, rows: [words] };
  for (let now = size; ; now *= 0.95) {
    const rows = rowsOf(ctx, words, now, room, family, weight);
    const wide = Math.max(...rows.map((row) => measure(ctx, row, now, family, weight)));
    const tall = ((rows.length - 1) * ROW + 1) * now;
    if ((wide <= room && tall <= high) || now < 8) return { size: now, rows };
  }
}

// ---------------------------------------------------------------- 每一帧的基本比例
/** 场景最外层一个设计单位占几个像素，openFrame 设置；blurred 缩小着画时临时改小。 */
export let ROOT = 1;

/** 读 ROOT 的当前值。 */
export const rootScale = () => ROOT;

// ---------------------------------------------------------------- 镜头
/** 0 到 1 的进度，两头慢中间快，镜头推拉用它起步和停下才柔和。 */
export const easeInOut = (t) => {
  const v = clamp(t);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
};

/** 整个画面绕 (cx, cy) 缩放 zoom 倍、转 rot 弧度，再平移 (dx, dy)。直接改 ctx 的变换。 */
export function camera(ctx, cx, cy, zoom, rot = 0, dx = 0, dy = 0) {
  ctx.translate(cx + dx, cy + dy);
  ctx.rotate(rot);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -cy);
}

/** 震动的偏移 [dx, dy]，每 1/30 秒跳一次。amount 是最大像素数。 */
export function shake(abs, amount, seed = 1) {
  if (amount <= 0) return [0, 0];
  const f = Math.floor(abs * 30);
  return [(hash(f * 1.7 + seed) - 0.5) * 2 * amount, (hash(f * 2.3 + seed + 9) - 0.5) * 2 * amount];
}

/** 用一个颜色或渐变铺满画面，四周多铺 60，镜头晃动时不露边。 */
export function fillBg(ctx, color) {
  ctx.fillStyle = color;
  ctx.fillRect(-60, -60, W + 120, H + 120);
}

/** 从 y0 到 y1 的竖直渐变，stops 是 [位置 0 到 1, 颜色] 的数组。 */
export function vgrad(ctx, y0, y1, stops) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

/** 一团从中心向外淡出的光，r 是半径。 */
export function glow(ctx, x, y, r, color, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

/** 整屏盖一层颜色，a 是浓度 0 到 1：闪白或压黑。 */
export function flash(ctx, a, color = "#fff") {
  if (a <= 0.001) return;
  ctx.save();
  ctx.globalAlpha = clamp(a);
  ctx.fillStyle = color;
  ctx.fillRect(-60, -60, W + 120, H + 120);
  ctx.restore();
}

// ---------------------------------------------------------------- 先画到旁边，再合回来
/** 旁边那些画布，按名字存着，下一帧接着用。 */
export const offscreens = new Map();

/**
 * 旁边的一张空画布，和 ctx 一样大、镜头一样，用来把几样东西当成一样处理。key 是它的名字：同时要用的几张名字要
 * 不一样。shrink 是每边缩到几分之一。
 */
export function buffer(ctx, key, shrink = 1) {
  const width = Math.ceil(ctx.canvas.width / shrink);
  const height = Math.ceil(ctx.canvas.height / shrink);
  let off = offscreens.get(key);
  if (!off || off.width !== width || off.height !== height) {
    off = document.createElement("canvas");
    off.width = width;
    off.height = height;
    offscreens.set(key, off);
  }
  const oc = off.getContext("2d");
  oc.setTransform(1, 0, 0, 1, 0, 0);
  oc.globalAlpha = 1;
  oc.globalCompositeOperation = "source-over";
  oc.filter = "none";
  oc.clearRect(0, 0, width, height);
  if (shrink === 1) oc.setTransform(ctx.getTransform());
  else oc.setTransform(new DOMMatrix().scale(1 / shrink).multiply(ctx.getTransform()));
  return oc;
}

/** 把旁边的画布原样盖回 ctx，缩小过的放大回来 */
export function blit(ctx, src, op = "source-over", alpha = 1, filter = "none", shrink = 1) {
  ctx.save();
  ctx.setTransform(shrink, 0, 0, shrink, 0, 0);
  ctx.globalCompositeOperation = op;
  ctx.globalAlpha *= alpha;
  ctx.filter = filter;
  ctx.drawImage(src.canvas, 0, 0);
  ctx.restore();
}

/** draw 画的东西整个加一层滤镜，比如 "sepia(0.8)"。要虚掉用下面的 blurred。 */
export function filtered(ctx, filter, draw, key = "a", alpha = 1, op = "source-over") {
  const oc = buffer(ctx, key);
  oc.save();
  draw(oc);
  oc.restore();
  blit(ctx, oc, op, alpha, filter);
}

/** 虚这么多像素时，每边可以缩到几分之一：反正要虚掉，缩小了画看不出差别，省很多。 */
const shrinkFor = (pixels) => (pixels >= 12 ? 4 : pixels >= 6 ? 2 : 1);

/** ctx 里的 radius 在画布上是几个像素，留一位小数：连着的几帧虚得一样多，不会一帧一跳 */
const softness = (ctx, radius) => Math.round(radius * devScale(ctx) * 10) / 10;

/** draw 画的东西虚掉（景深、光），radius 是虚的半径，用 ctx 现在的单位。grade 是顺便加的别的滤镜。 */
export function blurred(ctx, radius, draw, key, alpha = 1, op = "source-over", grade = "") {
  const pixels = softness(ctx, radius);
  const shrink = shrinkFor(pixels);
  const whole = ROOT;
  const oc = buffer(ctx, key, shrink);
  ROOT = whole / shrink;
  oc.save();
  draw(oc);
  oc.restore();
  ROOT = whole;
  const filter = `blur(${(pixels / shrink).toFixed(2)}px)${grade}`;
  if (shrink === 1) {
    blit(ctx, oc, op, alpha, filter);
    return;
  }
  const soft = buffer(oc, `${key} soft`);
  blit(soft, oc, "source-over", 1, filter);
  blit(ctx, soft, op, alpha, "none", shrink);
}

/** 给 blurred 用：不管镜头推得多近，在画面上都虚 n 个设计单位，像真镜头没对上焦的背景。 */
export const onScreen = (ctx, n) => (n * ROOT) / devScale(ctx);

// ---------------------------------------------------------------- 光和影
// 暖的主光、没照到的暗处、背后的冷色勾边、人投下的影子、空气里的光和灰尘。drawKid、drawPerson 画的人都能用。
/** ctx 现在的变换下，一个设计单位占几个像素。跟着镜头走的偏移和模糊按它换算。 */
export function devScale(ctx) {
  const t = ctx.getTransform();
  return Math.hypot(t.a, t.b);
}

/** 把 draw 画的人单独画到一张旁边的画布上，用它的透明度给人打光。同一个 key 下次调用前要用完。 */
export function figureMask(ctx, draw, key = "figure") {
  const m = buffer(ctx, "mask:" + key);
  m.save();
  draw(m);
  m.restore();
  return m;
}

/** 从画布 b 里擦掉 cut 填出的部分，也就是挡在人前面的东西，比如课桌。cut 里用设计坐标画。 */
export function cutOut(b, cut) {
  if (!cut) return;
  b.save();
  b.globalCompositeOperation = "destination-out";
  b.fillStyle = "#000";
  cut(b);
  b.restore();
}

/**
 * 只在人身上打光或压暗：draw 用设计坐标填色，结果按 mask 裁好（再去掉 cut），用 op 叠上去。
 * "screen" 是带颜色的主光，"lighter" 是发光，"source-over" 是阴影。
 */
export function onFigure(ctx, mask, draw, op = "source-over", alpha = 1, cut) {
  if (alpha <= 0.005) return;
  const b = buffer(ctx, "onFigure");
  b.save();
  draw(b);
  b.restore();
  b.save();
  b.setTransform(1, 0, 0, 1, 0, 0);
  b.globalCompositeOperation = "destination-in";
  b.drawImage(mask.canvas, 0, 0);
  b.restore();
  cutOut(b, cut);
  blit(ctx, b, op, alpha);
}

/**
 * 赛璐珞画法的勾边光：在朝光的那一侧，贴着墨线里边的一条亮带。(ux, uy) 从人指向光源，width 是亮带宽度，
 * ink 是外面那圈墨线的宽度（设计单位）。cut 擦掉挡在前面的东西。
 */
export function rimLight(ctx, mask, ux, uy, width, color, alpha = 1, op = "lighter", ink = 7, cut) {
  if (alpha <= 0.005) return;
  const k = devScale(ctx);
  const n = Math.hypot(ux, uy) || 1;
  const sx = -ux / n,
    sy = -uy / n;
  const b = buffer(ctx, "rim");
  b.save();
  b.setTransform(1, 0, 0, 1, 0, 0);
  b.drawImage(mask.canvas, 0, 0);
  b.globalCompositeOperation = "destination-in"; // 离亮边至少 ink 那么远
  b.drawImage(mask.canvas, sx * ink * k, sy * ink * k);
  b.globalCompositeOperation = "destination-out"; // 最多到 ink + width
  b.drawImage(mask.canvas, sx * (ink + width) * k, sy * (ink + width) * k);
  b.globalCompositeOperation = "source-in";
  b.fillStyle = color;
  b.fillRect(0, 0, b.canvas.width, b.canvas.height);
  b.restore();
  cutOut(b, cut);
  blit(ctx, b, op, alpha, `blur(${Math.max(0.6, width * k * 0.3).toFixed(1)}px)`);
}

/**
 * 点光源把人投在身后墙上的影子：以 light [x, y] 为中心把 draw 画的人放大 k 倍，填成 color，虚 soft 个设计单位。
 * clip(c) 可以限定影子落在哪里，里面要调用 c.clip()。
 */
export function castShadow(ctx, light, k, draw, color, soft, alpha = 1, clip) {
  if (alpha <= 0.005) return;
  const b = buffer(ctx, "cast");
  b.save();
  if (clip) clip(b);
  b.translate(light[0], light[1]);
  b.scale(k, k);
  b.translate(-light[0], -light[1]);
  draw(b);
  b.restore();
  b.save();
  b.setTransform(1, 0, 0, 1, 0, 0);
  b.globalCompositeOperation = "source-in";
  b.fillStyle = color;
  b.fillRect(0, 0, b.canvas.width, b.canvas.height);
  b.restore();
  blit(ctx, b, "source-over", alpha, `blur(${(soft * devScale(ctx)).toFixed(1)}px)`);
}

/** 光里飘的灰尘：在以 (x, y) 为中心、半径 rx 和 ry 的椭圆里放 n 粒，慢慢上升，中间最亮。rgb 写成 "r,g,b"。 */
export function motes(ctx, abs, x, y, rx, ry, n, seed, rgb = "255,225,180", alpha = 1, size = 2.6) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < n; i++) {
    const u = hash(seed + i * 3.7) * 2 - 1;
    const v = ((hash(seed + i * 5.1) + abs * (0.025 + 0.03 * hash(seed + i * 1.9))) % 1) * 2 - 1; // 往上升
    const px = x + rx * (u * 0.9 + Math.sin(abs * (0.6 + hash(seed + i) * 0.6) + i) * 0.06),
      py = y - ry * v;
    const d = Math.min(1, Math.hypot(u, v));
    const tw = 0.55 + 0.45 * Math.sin(abs * (2 + 3 * hash(seed + i * 7.3)) + i * 1.3);
    const a = alpha * (1 - d) * tw;
    if (a <= 0.01) continue;
    const r = size * (0.6 + 0.8 * hash(seed + i * 2.3));
    const g = ctx.createRadialGradient(px, py, 0, px, py, r * 2.2);
    g.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`);
    g.addColorStop(0.4, `rgba(${rgb},${(a * 0.6).toFixed(3)})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(px - r * 2.2, py - r * 2.2, r * 4.4, r * 4.4);
  }
  ctx.restore();
}

/** 竖直方向的运动模糊，镜头猛地上下甩时用：px 是拖多长（设计单位），n 是叠几份。 */
export function smearV(ctx, draw, px, key = "smear", n = 9) {
  smear(ctx, draw, 0, px, key, n);
}

/**
 * 把 n 份画面平均起来，draw(i) 画第 i 份。每次先把叠好的减淡一点，再按同样的比例加进新的一份。
 * 不能每份都先乘 1/n 再加：那样每份各自取整，颜色只剩 n 级一跳的台阶，暗处会有一圈一圈的色带。
 */
function average(b, n, draw) {
  const { width, height } = b.canvas;
  for (let i = 0; i < n; i++) {
    b.globalAlpha = 1 / (i + 1);
    if (i > 0) {
      b.setTransform(1, 0, 0, 1, 0, 0);
      b.globalCompositeOperation = "destination-out";
      b.fillRect(0, 0, width, height);
    }
    b.globalCompositeOperation = "lighter";
    draw(i);
  }
}

/**
 * 沿 (dx, dy)（设计单位）的运动模糊，甩镜头用：把 draw 画一次，沿这个方向错开叠 n 份取平均。
 * 要在场景最外层的坐标系里调用，镜头变换写在 draw 里面。
 */
export function smear(ctx, draw, dx, dy, key = "smear", n = 9) {
  if (Math.hypot(dx, dy) < 2) {
    draw(ctx);
    return;
  }
  const a = buffer(ctx, key + "A");
  a.save();
  draw(a);
  a.restore();
  const b = buffer(ctx, key + "B");
  const k = devScale(ctx);
  b.save();
  b.setTransform(1, 0, 0, 1, 0, 0);
  average(b, n, (i) => {
    const u = i / (n - 1) - 0.5;
    b.drawImage(a.canvas, u * dx * k, u * dy * k);
  });
  b.restore();
  blit(ctx, b);
}

/**
 * 朝 (cx, cy) 的缩放模糊，急推镜头和转场用：把 draw 画一次，从 1 到 1 + amount 倍叠 n 份取平均。
 * 要在场景最外层的坐标系里调用。
 */
export function zoomBlur(ctx, draw, cx, cy, amount, key = "zoomBlur", n = 10) {
  if (amount < 0.004) {
    draw(ctx);
    return;
  }
  const a = buffer(ctx, key + "A");
  a.save();
  draw(a);
  a.restore();
  const b = buffer(ctx, key + "B");
  const t = ctx.getTransform();
  const px = t.a * cx + t.c * cy + t.e,
    py = t.b * cx + t.d * cy + t.f;
  b.save();
  average(b, n, (i) => {
    const s = 1 + (amount * i) / (n - 1);
    b.setTransform(s, 0, 0, s, px - s * px, py - s * py);
    b.drawImage(a.canvas, 0, 0);
  });
  b.restore();
  blit(ctx, b);
}

/**
 * 亮的地方（火苗、屏幕、照亮的脸）往暗处漫出一层柔光，像夜里的镜头。最后调用，直接画在场景的画布上。
 * threshold 越大，要越亮才会发光。先缩到四分之一再虚，漫开的光本来就没有细节。
 */
export function bloom(ctx, amount = 0.3, radius = 26, threshold = 2.6) {
  if (amount <= 0.005) return;
  const half = buffer(ctx, "bloom half", 2);
  half.setTransform(1, 0, 0, 1, 0, 0);
  half.drawImage(ctx.canvas, 0, 0, half.canvas.width, half.canvas.height);
  const b = buffer(ctx, "bloom", 4);
  b.setTransform(1, 0, 0, 1, 0, 0);
  const pixels = softness(ctx, radius) / 4;
  b.filter = `brightness(0.72) contrast(${threshold}) blur(${pixels.toFixed(2)}px)`;
  b.drawImage(half.canvas, 0, 0, b.canvas.width, b.canvas.height);
  b.filter = "none";
  blit(ctx, b, "screen", amount, "none", 4);
}

/** 失焦的光点：一个柔和的圆盘，边上略亮。rgb 写成 "r,g,b"，a 是浓度。 */
export function bokehDisc(ctx, x, y, r, rgb, a) {
  if (a <= 0.005) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${(a * 0.55).toFixed(3)})`);
  g.addColorStop(0.8, `rgba(${rgb},${(a * 0.72).toFixed(3)})`);
  g.addColorStop(0.93, `rgba(${rgb},${a.toFixed(3)})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * 柔和的光柱（窗外的月光、门里的光）：填 pts 围出的四边形，从 (x0, y0) 处的浓度 a0 淡到 (x1, y1) 处没有，
 * 边缘虚 soft 个设计单位，按发光叠加。
 */
export function lightShaft(ctx, pts, x0, y0, x1, y1, rgb, a0, soft = 24, key = "shaft") {
  if (a0 <= 0.005) return;
  blurred(
    ctx,
    soft,
    (c) => {
      const g = c.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, `rgba(${rgb},${a0.toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = g;
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fill();
    },
    key,
    1,
    "lighter",
  );
}

// ---------------------------------------------------------------- 胶片质感
/** 胶片颗粒的四张小图，第一次用时生成。是中灰的噪点，用 "overlay" 叠上去只添颗粒、不添颜色。 */
export let filmTiles = null;

/** 拿到那四张颗粒小图，没有就先生成。 */
export function grainTiles() {
  if (filmTiles) return filmTiles;
  let s = 20261005;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  filmTiles = [0, 1, 2, 3].map(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    const img = g.createImageData(256, 256);
    for (let i = 0; i < 256 * 256; i++) {
      const v = 128 + (rnd() + rnd() + rnd() - 1.5) * 100;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  });
  return filmTiles;
}

/**
 * 回忆像用胶片机拍的：draw 画的画面不改颜色，只轻轻抖动，再叠颗粒、灰尘、毛发丝、忽明忽暗、竖划痕和暗角。
 * amount 是效果强弱 0 到 1。
 */
export function oldFilm(ctx, abs, draw, _key = "film", amount = 1) {
  const f = Math.floor(abs * 18);
  ctx.save();
  ctx.translate((hash(f * 1.3) - 0.5) * 2.5 * amount, (hash(f * 2.1) - 0.5) * 2.5 * amount);
  draw(ctx);
  ctx.restore();
  // 颗粒
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = 0.34 * amount;
  ctx.translate(-((f * 97) % 256), -((f * 61) % 256));
  ctx.scale(1.5, 1.5);
  ctx.fillStyle = ctx.createPattern(grainTiles()[f % 4], "repeat");
  ctx.fillRect(0, 0, W + 400, H + 400);
  ctx.restore();
  ctx.save();
  // 曝光忽明忽暗，只变明暗不偏色
  const fl = (hash(f * 3.7) - 0.5) * 0.06 * amount;
  ctx.globalAlpha = Math.abs(fl);
  ctx.fillStyle = fl > 0 ? "#fff" : "#000";
  ctx.fillRect(-60, -60, W + 120, H + 120);
  // 灰尘、毛发丝、偶尔一道划痕；用深灰不用白，白点在手机上像头皮屑
  ctx.globalAlpha = 0.55 * amount;
  ctx.fillStyle = "#1c1c1c";
  for (let i = 0; i < 8; i++) {
    if (hash(f + i * 9.7) < 0.55) continue;
    ctx.beginPath();
    ctx.arc(
      hash(f * 7.1 + i) * W,
      hash(f * 3.3 + i * 2) * H,
      1.5 + hash(f + i) * 3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  if (hash(f * 0.61) > 0.8) {
    const hx = hash(f * 2.9) * W,
      hy = hash(f * 4.3) * H;
    ctx.strokeStyle = "rgba(20,20,20,0.6)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.bezierCurveTo(hx + 30, hy - 20, hx + 50, hy + 30, hx + 80, hy + 10);
    ctx.stroke();
  }
  ctx.restore();
  // 随机出现的竖线：两条慢慢游走、时有时无，另有一到三条每帧换位置，偶尔一下子冒出一批。
  // 和进回忆转场里的竖线是一个样子，画面中间淡、越靠边越明显。
  const burst = hash(Math.floor(abs * 3) * 1.37) > 0.72 && (abs * 3) % 1 < 0.35;
  const lines = (hash(f * 0.37) > 0.45 ? 1 + Math.floor(hash(f * 0.91) * 3) : 0) + (burst ? 10 : 0);
  linesOutsideCentre(ctx, (c) => {
    for (let k = 0; k < 2; k++) {
      if (Math.sin(abs * (0.9 + k * 0.7) + k * 2.1) < 0.1) continue;
      c.globalAlpha = (0.3 + 0.25 * hash(f + k * 3.3)) * amount;
      c.fillStyle = k ? "#f3efe6" : "#0c0c0c";
      c.fillRect(
        W * (0.25 + 0.5 * hash(k * 5.3)) +
          Math.sin(abs * (1.3 + k)) * 160 +
          (hash(f * 1.1 + k) - 0.5) * 6,
        -60,
        1.5 + k,
        H + 120,
      );
    }
    for (let k = 0; k < lines; k++) {
      c.globalAlpha = (0.25 + 0.5 * hash(f * 2.3 + k)) * amount;
      c.fillStyle = hash(k * 9.1 + f) > 0.45 ? "#0c0c0c" : "#f3efe6";
      c.fillRect(
        hash(f * 3.1 + k * 7.3) * W,
        -60,
        1 + hash(f + k * 1.7) * (k % 6 === 0 ? 5 : 2),
        H + 120,
      );
    }
  });
  // 淡淡的暗角；压得重了画面不好看
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.8);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${(0.38 * amount).toFixed(2)})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(-60, -60, W + 120, H + 120);
  ctx.restore();
}

/** 把 draw 画的竖线叠到画面上，用圆形渐变蒙一下：中间圆圈里几乎看不见，越到边缘越明显。 */
export function linesOutsideCentre(ctx, draw, key = "lines") {
  filtered(
    ctx,
    "none",
    (c) => {
      draw(c);
      c.save();
      c.globalAlpha = 1;
      c.globalCompositeOperation = "destination-in";
      const g = c.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.78);
      g.addColorStop(0, "rgba(0,0,0,0.08)");
      g.addColorStop(1, "rgba(0,0,0,1)");
      c.fillStyle = g;
      c.fillRect(-100, -100, W + 200, H + 200);
      c.restore();
    },
    key,
  );
}

// ---------------------------------------------------------------- 进回忆的转场、给人打光和投影
/**
 * 像老屏幕一样切进回忆，p 从 0 到 1。现在的画面抖起来、冒出竖线，在 at（0 到 1）前后化成回忆（带胶片质感），
 * 竖线再慢慢变少。drawNow(c)、drawMemory(c) 各画一边；两边同一样东西放在同样的位置和大小时接得最顺。
 */
export function oldScreenCut(ctx, abs, p, drawNow, drawMemory, at = 0.5) {
  const dens = Math.sin(Math.PI * Math.min(1, clamp(p) * 1.15));
  const f = Math.floor(abs * 24);
  const u = clamp((p - at + 0.115) / 0.27);
  const mix = u * u * (3 - 2 * u);
  ctx.save();
  ctx.translate((hash(f * 1.9) - 0.5) * 7 * dens, (hash(f * 2.7) - 0.5) * 3 * dens);
  if (mix < 1) drawNow(ctx);
  if (mix > 0) filtered(ctx, "none", (c) => oldFilm(c, abs, drawMemory), "xfade", mix);
  ctx.restore();
  // 竖线有深有浅，多数细、少数粗，每帧换位置，切换当中最密
  const n = Math.floor(8 + 40 * dens);
  linesOutsideCentre(ctx, (c) => {
    for (let k = 0; k < n; k++) {
      c.globalAlpha = (0.3 + 0.6 * hash(f * 2.3 + k)) * (0.35 + 0.65 * dens);
      c.fillStyle = hash(k * 9.1 + f) > 0.45 ? "#0c0c0c" : "#f3efe6";
      c.fillRect(
        hash(f * 3.1 + k * 7.3) * W,
        -60,
        1 + hash(f + k * 1.7) * (k % 6 === 0 ? 7 : 2.5),
        H + 120,
      );
    }
  });
  // 屏幕跟着闪
  ctx.save();
  ctx.globalAlpha = 0.3 * dens * hash(f * 5.7);
  ctx.fillStyle = "#fff";
  ctx.fillRect(-60, -60, W + 120, H + 120);
  ctx.restore();
}

/**
 * 按赛璐珞的方式给人打光：先用 draw 画人，再只在人身上压暗、加点光源和勾边光。
 * o.shade 是压暗多少（颜色 o.shadeCol）；o.lights 是 [{ x, y, r, rgb, a }]，灯要小而淡，不然墨线发灰；
 * o.rim 是 { ux, uy, rgb, a, width }。要压暗房间就在画人之前压，之后压会盖掉勾边光。
 */
export function litFigure(ctx, draw, o = {}) {
  draw(ctx);
  const m = figureMask(ctx, draw, "lit");
  if (o.shade)
    onFigure(
      ctx,
      m,
      (k) => {
        k.fillStyle = o.shadeCol ?? "rgb(10,12,30)";
        k.fillRect(-200, -200, W + 400, H + 400);
      },
      "source-over",
      o.shade,
    );
  for (const L of o.lights ?? [])
    onFigure(
      ctx,
      m,
      (k) => {
        const g = k.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r);
        g.addColorStop(0, `rgba(${L.rgb},1)`);
        g.addColorStop(0.5, `rgba(${L.rgb},0.45)`);
        g.addColorStop(1, `rgba(${L.rgb},0)`);
        k.fillStyle = g;
        k.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2);
      },
      "screen",
      L.a,
    );
  if (o.rim) rimLight(ctx, m, o.rim.ux, o.rim.uy, o.rim.width ?? 7, `rgb(${o.rim.rgb})`, o.rim.a);
}

/**
 * 灯或太阳在地上投出的人影：把剪影斜着压到地面上，脚在 foot 不动，头顶（脚上方 height 处）落到 tip。
 * tip 在背光的方向，光越低越近影子越长。sx 调宽窄，soft 是虚多少。要在画人之前画。
 */
export function groundShadow(
  ctx,
  draw,
  foot,
  height,
  tip,
  alpha = 0.5,
  soft = 4,
  sx = 1,
  color = "#04050b",
) {
  if (alpha <= 0.02) return;
  const [fx, fy] = foot;
  const kx = (tip[0] - fx) / -height,
    ky = (tip[1] - fy) / -height;
  const b = buffer(ctx, "groundShadow");
  b.save();
  b.transform(sx, 0, kx, ky, fx - sx * fx - kx * fy, fy - ky * fy);
  draw(b);
  b.restore();
  b.save();
  b.setTransform(1, 0, 0, 1, 0, 0);
  b.globalCompositeOperation = "source-in";
  b.fillStyle = color;
  b.fillRect(0, 0, b.canvas.width, b.canvas.height);
  b.restore();
  blit(ctx, b, "source-over", alpha, `blur(${(soft * devScale(ctx)).toFixed(1)}px)`);
}

/** 每一帧开始时调用：一个单位占几个像素、手绘的线抖到第几步。 */
export function openFrame(scale, abs) {
  ROOT = scale;
  boil = Math.floor(abs * 8);
}
