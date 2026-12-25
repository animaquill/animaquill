// 过生日的东西：纸杯蛋糕、派对喇叭、彩纸、大蛋糕、横幅。几个镜头共用，改这里，每个镜头一起变。
import {
  blob,
  curve,
  fit,
  fitLines,
  glow,
  H,
  hash,
  inkLine,
  measure,
  oval,
  paint,
  poly,
  rbox,
  ROW,
  shaded,
  text,
  W,
} from "./draw.js";
import { FONT, INK } from "./look.js";
import { clamp } from "./math.js";
import { banner } from "./people.js";
import { AGE, CAKE_WORDS } from "./story.js";
import { idle } from "./timing.js";

/** 横幅上的字最大多大 */
const BANNER_WORDS = 96;

/** 横幅上的字离两头的卷轴，一共留多宽 */
const BANNER_ENDS = 80;

/** 横幅上的字折成两行时，一共最多多高 */
const BANNER_HIGH = 124;

/** 横幅上的字占到横幅宽的几成就算长：长的让开挡在前面的东西，短的留在正中间 */
const BANNER_LONG = 0.7;

/** 彩纸的几种颜色 */
const PAPER = ["#ff5a7a", "#ffd84a", "#59c3ff", "#7ee081", "#c58bff"];

/**
 * 插着蜡烛的纸杯蛋糕，x、y 是奶油和纸杯相接的地方。lit 是火苗多旺，0 灭 1 亮；smoke 是吹灭以后烟散到几成；
 * candles 是几根蜡烛。part 是 "body" 时不画火苗和它的光，是 "flame" 时只画这两样：画面褪了色，火还能是暖的。
 */
export function cupcake(ctx, x, y, s, abs, lit, smoke = 0, candles = 1, part = "all") {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const body = part !== "flame",
    flame = part !== "body";
  if (body) {
    // 纸杯
    poly(
      ctx,
      [
        [-110, -10],
        [110, -10],
        [84, 130],
        [-84, 130],
      ],
      31,
      1.5,
    );
    paint(ctx, "#ff8fb8", INK, 6);
    for (let i = -3; i <= 3; i++)
      inkLine(
        ctx,
        [
          [i * 30, -6],
          [i * 23, 126],
        ],
        32 + i,
        3,
        "#d9658f",
      );
    // 奶油和糖粒
    blob(
      ctx,
      [
        [-128, -6],
        [-120, -60],
        [-70, -100],
        [-20, -90],
        [10, -130],
        [60, -100],
        [112, -70],
        [130, -10],
        [0, 4],
      ],
      33,
      2,
    );
    paint(ctx, "#fff3f6", INK, 6);
    for (let i = 0; i < 8; i++) {
      oval(ctx, -80 + hash(i) * 160, -70 + hash(i * 3) * 50, 7, 4, 34 + i, 0.4, hash(i * 5) * 3);
      paint(ctx, ["#ff5a7a", "#ffd84a", "#59c3ff", "#7ee081"][i % 4], null);
    }
  }
  for (let c = 0; c < candles; c++) {
    const cx = candles === 1 ? 0 : (c - (candles - 1) / 2) * 50;
    if (body) {
      rbox(ctx, cx - 11, -230, 22, 130, 4, 40 + c, 1);
      paint(ctx, "#cfe8ff", INK, 4);
      ctx.save();
      rbox(ctx, cx - 11, -230, 22, 130, 4, 40 + c, 1);
      ctx.clip();
      for (let k = 0; k < 5; k++) {
        ctx.strokeStyle = "#5aa7ff";
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(cx - 20, -230 + k * 30);
        ctx.lineTo(cx + 20, -210 + k * 30);
        ctx.stroke();
      }
      ctx.restore();
      inkLine(
        ctx,
        [
          [cx, -232],
          [cx + 2, -250],
        ],
        45 + c,
        3,
      );
    }
    if (flame && lit > 0.01) {
      const fl = 1 + Math.sin(idle(abs) * 23 + c) * 0.08 + Math.sin(idle(abs) * 37) * 0.05;
      glow(ctx, cx, -290, 150, "rgba(255,190,90,0.35)", lit);
      ctx.save();
      ctx.translate(cx, -252);
      ctx.scale(lit * fl, lit * (fl + Math.sin(idle(abs) * 17) * 0.06));
      ctx.rotate(Math.sin(idle(abs) * 5 + c) * 0.08);
      blob(
        ctx,
        [
          [0, -78],
          [22, -30],
          [20, 0],
          [0, 12],
          [-20, 0],
          [-22, -30],
        ],
        46 + c,
        1.2,
      );
      paint(ctx, "#ffb43a", "#e0701a", 3);
      blob(
        ctx,
        [
          [0, -46],
          [11, -16],
          [0, 2],
          [-11, -16],
        ],
        47 + c,
        0.8,
      );
      paint(ctx, "#fff6c2", null);
      ctx.restore();
    }
    if (body && smoke > 0) {
      ctx.save();
      ctx.globalAlpha = (1 - smoke) * 0.8;
      const pts = [];
      for (let k = 0; k < 7; k++)
        pts.push([
          cx + Math.sin(k * 1.3 + smoke * 6) * (10 + k * 6),
          -260 - k * 40 * (0.4 + smoke),
        ]);
      curve(ctx, pts, 48 + c, 1.5);
      paint(ctx, null, "rgba(220,220,230,0.9)", 6);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** 派对喇叭的纸卷：全吹直有多长，有多宽，卷起来最里面一圈的半径 */
const ROLL = { long: 200, wide: 17, radius: 15 };

/** 纸卷按这么长一步算出弯的样子 */
const ROLL_STEP = 4;

/** 几步连成一段画 */
const ROLL_PIECE = 6;

/**
 * 叼在嘴里的派对喇叭（吹龙），嘴在 x, y。u 是吹开多少，0 卷着，1 全吹直；droop 是没气了往下耷拉多少；dir 是朝哪边。
 * 一小段一小段地画，卷起来的地方才压得住自己的描边。
 */
export function partyHorn(c, x, y, u, droop, abs, dir = 0.3) {
  const straight = Math.max(1, ROLL.long * u);
  const points = [];
  let angle = dir,
    px = x + Math.cos(dir) * 24,
    py = y + Math.sin(dir) * 24;
  for (let s = 0; s <= ROLL.long; s += ROLL_STEP) {
    points.push([px, py]);
    // 吹直的一段只是微微颤、往下弯；剩下的越往里卷得越紧
    const curled = (s - straight) / Math.max(1, ROLL.long - straight);
    const bend =
      s < straight
        ? droop * 0.014 * Math.pow(s / straight, 0.8) +
          0.002 * u * Math.sin(idle(abs) * 11 + s * 0.05)
        : 1 / (ROLL.radius * (1 - 0.72 * curled));
    angle += bend * ROLL_STEP;
    px += Math.cos(angle) * ROLL_STEP;
    py += Math.sin(angle) * ROLL_STEP;
  }
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  for (let i = 0; i < points.length - 1; i += ROLL_PIECE) {
    const piece = points.slice(i, Math.min(points.length, i + ROLL_PIECE + 1));
    const path = () => {
      c.beginPath();
      piece.forEach(([a, b], j) => (j ? c.lineTo(a, b) : c.moveTo(a, b)));
    };
    path();
    c.strokeStyle = INK;
    c.lineWidth = ROLL.wide + 7;
    c.stroke();
    path();
    c.strokeStyle = "#ff8fb8";
    c.lineWidth = ROLL.wide;
    c.stroke();
    path();
    c.setLineDash([9, 13]);
    c.lineDashOffset = -i * ROLL_STEP;
    c.strokeStyle = "#ffd84a";
    c.lineWidth = ROLL.wide - 2;
    c.stroke();
    c.setLineDash([]);
  }
  // 嘴里叼着的那一截
  c.translate(x, y);
  c.rotate(dir);
  rbox(c, -6, -10, 32, 20, 5, 3201, 0.4);
  paint(c, "#f4f1ea", INK, 3.5);
  c.restore();
}

/** 从画面下边喷上来、再慢慢飘落的彩纸。t0 是喷的那一刻，count 是几片，seed 让每一阵不一样 */
export function confetti(ctx, abs, t0, count = 90, seed = 7) {
  const t = abs - t0;
  if (t < 0) return;
  for (let i = 0; i < count; i++) {
    const sx = hash(seed + i) * W;
    const vx = (hash(seed + i * 2) - 0.5) * 500;
    const vy = -600 - hash(seed + i * 3) * 900;
    const x = W / 2 + (sx - W / 2) * 0.3 + vx * t;
    const y = 1500 + vy * t + 900 * t * t;
    const fall = Math.max(0, t - 1.2);
    const yy = Math.min(y, 1500 + vy * 1.2 + 900 * 1.44) + fall * (120 + hash(i) * 120);
    const yf = t < 1.2 ? y : yy;
    if (yf > H + 40) continue;
    ctx.save();
    ctx.translate(x + Math.sin(idle(abs) * 3 + i) * 30 * clamp(t - 0.8), yf);
    ctx.rotate(idle(abs) * (2 + hash(i * 9) * 4) + i);
    // 每一片都在翻：侧着时很窄，背面暗一点，正对着光时闪一下
    const flip = Math.cos(idle(abs) * (5 + hash(i * 5.3) * 7) + i * 1.7);
    ctx.scale(1, Math.max(0.12, Math.abs(flip)));
    ctx.fillStyle = PAPER[i % PAPER.length];
    ctx.fillRect(-9, -5, 18, 10);
    if (flip < 0) {
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(-9, -5, 18, 10);
    } else if (flip > 0.93) {
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.fillRect(-9, -5, 18, 10);
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      glow(
        ctx,
        x + Math.sin(idle(abs) * 3 + i) * 30 * clamp(t - 0.8),
        yf,
        26,
        "rgba(255,250,230,0.5)",
      );
    }
    ctx.restore();
  }
}

/**
 * 两层的生日蛋糕：橱窗里他买不起的那一个，也是同学们捧到楼下的那一个。x, y 是蛋糕架的底，s 是 1 时宽约 500、高约 480。
 * opts.candle17 插上金色的数字蜡烛（再高 160），opts.lit 是它的火苗多旺，0 灭 1 亮。
 */
export function bigCake(ctx, x, y, s, abs, opts = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  // 蛋糕架
  shaded(
    ctx,
    () =>
      blob(
        ctx,
        [
          [-64, 0],
          [64, 0],
          [36, -34],
          [18, -52],
          [-18, -52],
          [-36, -34],
        ],
        2001,
        1,
      ),
    "#f2f2f5",
    () => {
      ctx.fillStyle = "rgba(0,0,0,0.1)";
      ctx.fillRect(10, -60, 60, 60);
    },
    INK,
    5,
  );
  oval(ctx, 0, -58, 250, 24, 2002, 1.4);
  paint(ctx, "#fbfbfd", INK, 5);
  // 一层蛋糕：宽 w、高 h，底在 by
  const tier = (w, h, by, seed) => {
    shaded(
      ctx,
      () => rbox(ctx, -w / 2, by - h, w, h, 26, seed, 1.2),
      "#fff6f0",
      () => {
        ctx.fillStyle = "rgba(200,165,150,0.25)";
        ctx.fillRect(w / 2 - 64, by - h, 64, h);
        // 从上沿流下来的粉色糖霜
        const pts = [[-w / 2 - 12, by - h - 24]];
        for (let i = 0; i <= 12; i++)
          pts.push([-w / 2 + (i / 12) * w, by - h + (i % 2 ? 28 + hash(seed + i) * 44 : 14)]);
        pts.push([w / 2 + 12, by - h - 24]);
        blob(ctx, pts, seed + 1, 1.2);
        paint(ctx, "#ff9cc3", null);
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fillRect(-w / 2 + 18, by - h + 50, 14, h - 70);
      },
      INK,
      5,
    );
  };
  tier(400, 200, -60, 2003);
  tier(270, 150, -260, 2005);
  // 两层上沿挤的一圈奶油
  for (let i = 0; i < 9; i++) {
    oval(ctx, -180 + i * 45, -262, 18, 12, 2010 + i, 0.6);
    paint(ctx, "#fffaf6", INK, 3);
  }
  for (let i = 0; i < 6; i++) {
    oval(ctx, -112 + i * 45, -412, 16, 11, 2020 + i, 0.6);
    paint(ctx, "#fffaf6", INK, 3);
  }
  text(ctx, CAKE_WORDS, 0, -150, {
    size: fit(ctx, CAKE_WORDS, 42, 350, FONT.en),
    font: FONT.en,
    fill: "#e8508a",
  });
  // 顶上的草莓
  for (let i = 0; i < 5; i++) {
    const sx = -90 + i * 45,
      sy = -432 - (i % 2) * 10;
    blob(
      ctx,
      [
        [sx - 16, sy - 6],
        [sx + 16, sy - 6],
        [sx + 10, sy + 16],
        [sx, sy + 24],
        [sx - 10, sy + 16],
      ],
      2030 + i,
      0.8,
    );
    paint(ctx, "#e8343c", INK, 3);
    poly(
      ctx,
      [
        [sx - 12, sy - 8],
        [sx, sy - 18],
        [sx + 12, sy - 8],
        [sx, sy - 4],
      ],
      2040 + i,
      0.5,
    );
    paint(ctx, "#5aa36b", INK, 2);
  }
  if (opts.candle17) {
    // 金色的数字蜡烛，两个数字上各有一朵火苗
    ctx.save();
    ctx.translate(0, -500);
    ctx.font = `400 120px ${FONT.marker}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 14;
    ctx.strokeStyle = INK;
    ctx.strokeText(AGE, 0, 0);
    ctx.fillStyle = "#f2c14e";
    ctx.fillText(AGE, 0, 0);
    const lit = opts.lit ?? 1;
    if (lit > 0.01)
      for (const fx of [-26, 24]) {
        const fl = 1 + Math.sin(idle(abs) * 23 + fx) * 0.08;
        glow(ctx, fx, -96, 70, "rgba(255,190,90,0.5)", lit);
        ctx.save();
        ctx.translate(fx, -76);
        ctx.scale(lit * fl * 0.55, lit * fl * 0.55);
        blob(
          ctx,
          [
            [0, -78],
            [22, -30],
            [20, 0],
            [0, 12],
            [-20, 0],
            [-22, -30],
          ],
          2050 + fx,
          1.2,
        );
        paint(ctx, "#ffb43a", "#e0701a", 3);
        ctx.restore();
      }
    ctx.restore();
  }
  ctx.restore();
}

/**
 * 粉色的横幅，中心在 x, y，宽 w；open 是从两头的卷轴里拉开了几成，拉开一半多，字才显出来，还卷着的地方没有字。
 * 字太长就写小一点，再长折成两行；words 里的换行当空格。covered 是横幅的上边、下边各被前面的东西挡住多高，
 * 长的字写在它们中间。
 */
export function birthdayBanner(ctx, x, y, w, open, words, seed, covered = [0, 0]) {
  banner(ctx, x, y, w, open, "", seed, FONT.cn);
  if (open <= 0.6) return;
  const line = words.replaceAll("\n", " ");
  const long = measure(ctx, line, BANNER_WORDS) > w * BANNER_LONG;
  const [top, bottom] = long ? covered : [0, 0];
  const room = [w - BANNER_ENDS, BANNER_HIGH - top - bottom];
  const { size, rows } = fitLines(ctx, line, BANNER_WORDS, room);
  ctx.save();
  if (open < 1) {
    ctx.beginPath();
    ctx.rect(x - (w * open) / 2, y - BANNER_HIGH, w * open, BANNER_HIGH * 2);
    ctx.clip();
  }
  rows.forEach((row, i) =>
    text(ctx, row, x, y + 6 + (top - bottom) / 2 + (i - (rows.length - 1) / 2) * ROW * size, {
      size,
      fill: "#fff6c9",
      stroke: INK,
      lw: (10 * size) / BANNER_WORDS,
      alpha: (open - 0.6) / 0.4,
    }),
  );
  ctx.restore();
}
