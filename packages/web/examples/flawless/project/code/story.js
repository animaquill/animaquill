// 这部片子特有的东西：他的胎记和挡脸的打扮、她画的红枫叶、红笔批注、报纸、胶带和手。要改这些道具时来这里。
import {
  backOut,
  blob,
  curve,
  devScale,
  fitLines,
  hash,
  inkLine,
  measure,
  oval,
  paint,
  poly,
  rootScale,
  ROW,
  rrectPts,
  shaded,
  text,
  tubePts,
  writeRows,
} from "./draw.js";
import { HIM, INK, penFont } from "./look.js";
import { clamp } from "./math.js";

// ---------------------------------------------------------------- 他的胎记
/** 脸的轮廓（头的坐标），和 kid.js 里的脸形一样：胎记用同一个种子裁在里面，正好停在下巴线上。 */
export const FACE = [
  [-60, -106],
  [-104, -74],
  [-118, -20],
  [-116, 34],
  [-104, 78],
  [-80, 106],
  [-42, 124],
  [0, 130],
  [42, 122],
  [80, 104],
  [104, 76],
  [116, 32],
  [118, -20],
  [104, -74],
  [60, -106],
  [0, -114],
];

/**
 * 他左脸上的红胎记（正对镜头时在画面右边）：从眼睛下面过脸颊到下巴，朝着耳朵。头的坐标。
 * 她把它画成一片小红枫叶。
 */
export const MARK = [
  [34, 66],
  [44, 58],
  [56, 62],
  [66, 55],
  [78, 58],
  [90, 53],
  [102, 54],
  [108, 40],
  [117, 42],
  [121, 58],
  [118, 74],
  [123, 88],
  [115, 102],
  [107, 116],
  [93, 119],
  [84, 129],
  [70, 125],
  [60, 117],
  [50, 121],
  [43, 109],
  [37, 97],
  [41, 85],
  [31, 77],
];

/** 胎记边上的几个小点：圆心 x、y 和半径。 */
export const SPOTS = [
  [27, 92, 4.5],
  [113, 30, 4],
  [99, 128, 3.5],
  [44, 128, 3],
];

/** 胎记的中心（头的坐标），画圈、画箭头时对准它。 */
export const MARK_AT = [80, 86];

/** 在用同样的 x、y、s、姿势 p 画出的 drawKid 上面盖胎记。用正片叠底，脸上的墨线还是黑的；背面和女生不画。 */
export function birthmark(ctx, x, y, s, p = {}, alpha = 1) {
  if (alpha <= 0.01 || p.view === "back" || p.who === "girl") return;
  const seed = p.seed ?? 11;
  const fx = (p.turn ?? 0) * 20;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.translate(p.headX ?? 0, p.headY ?? 0);
  ctx.rotate(p.tilt ?? 0);
  blob(ctx, FACE, seed + 5, 1.1);
  ctx.clip();
  ctx.translate(fx * 0.7, 0);
  const k = devScale(ctx);
  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha *= alpha;
  // 深酒红色，边缘清楚、略虚，像地图的边，这样不会看成腮红
  ctx.filter = `blur(${Math.max(0.4, 1.5 * k).toFixed(1)}px)`;
  ctx.fillStyle = "rgba(180,60,110,0.86)";
  blob(ctx, MARK, 7100, 1.2);
  ctx.fill();
  for (const [sx, sy, r] of SPOTS) {
    oval(ctx, sx, sy, r, r * 0.9, 7105 + sx, 0.4);
    ctx.fill();
  }
  // 里面颜色更深的几块
  ctx.filter = `blur(${Math.max(0.5, 4 * k).toFixed(1)}px)`;
  ctx.fillStyle = "rgba(150,40,90,0.45)";
  oval(ctx, 76, 84, 24, 17, 7110, 1.2, -0.4);
  ctx.fill();
  oval(ctx, 106, 92, 12, 18, 7111, 1, 0.3);
  ctx.fill();
  oval(ctx, 58, 106, 9, 8, 7112, 0.8);
  ctx.fill();
  ctx.filter = "none";
  ctx.restore();
}

// ---------------------------------------------------------------- 他挡脸的打扮
/** 把当前坐标系绕 (0, y) 转 rot 弧度。 */
export function turnAbout(ctx, y, rot) {
  if (!rot) return;
  ctx.translate(0, y);
  ctx.rotate(rot);
  ctx.translate(0, -y);
}

/** 从背后看的帽子：帽顶和压在后脑头发上的扣带。在头的坐标里画。 */
export function capBack(ctx, seed) {
  shaded(
    ctx,
    () =>
      blob(
        ctx,
        [
          [-122, -40],
          [-116, -112],
          [-72, -164],
          [0, -180],
          [72, -164],
          [116, -112],
          [122, -40],
        ],
        seed + 30,
        1.2,
      ),
    "#2a2d36",
    () => {
      inkLine(
        ctx,
        [
          [0, -178],
          [0, -46],
        ],
        seed + 31,
        2.4,
        "rgba(255,255,255,0.14)",
      );
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(40, -190, 100, 160);
    },
    INK,
    5,
  );
  shaded(
    ctx,
    () =>
      blob(
        ctx,
        [
          [-40, -74],
          [40, -74],
          [36, -44],
          [-36, -44],
        ],
        seed + 35,
        0.6,
      ),
    "#3c4050",
    null,
    INK,
    3.5,
  );
}

/**
 * 在同样参数的 drawKid 和 birthmark 上面画打扮。d 里 concealer（遮瑕）、mask（口罩）、shades（墨镜）、cap（帽子）
 * 是 0 到 1 的不透明度，maskX、maskY、maskRot 这类让它挪开或歪掉。口罩和墨镜都戴上时胎记被盖住了，birthmark 的 alpha 传 0。
 */
export function disguise(ctx, x, y, s, p, d, seed = 7800) {
  if (p.who === "girl") return;
  const fx = (p.turn ?? 0) * 20;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.translate(p.headX ?? 0, p.headY ?? 0);
  ctx.rotate(p.tilt ?? 0);
  if (p.view === "back") {
    if (d.cap && d.cap > 0.01) {
      ctx.globalAlpha *= d.cap;
      capBack(ctx, seed);
    }
    ctx.restore();
    return;
  }
  if (d.concealer && d.concealer > 0.01) {
    ctx.save();
    blob(ctx, FACE, (p.seed ?? 11) + 5, 1.1);
    ctx.clip();
    ctx.translate(fx * 0.7, 0);
    ctx.globalAlpha *= d.concealer;
    // 偏橙一号的一块盖在胎记中间，四周那几瓣还露着
    oval(ctx, 80, 88, 30, 26, seed, 1.2, -0.3);
    ctx.fillStyle = "#f4c08e";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(190,120,80,0.6)";
    ctx.stroke();
    // 用手指点上去的
    for (let i = 0; i < 4; i++) {
      oval(
        ctx,
        68 + (i % 2) * 22 + hash(seed + i) * 4,
        78 + Math.floor(i / 2) * 18 + hash(seed + 9 + i) * 4,
        7,
        5,
        seed + 1 + i,
        0.4,
      );
      ctx.fillStyle = "rgba(255,226,190,0.7)";
      ctx.fill();
    }
    ctx.restore();
  }
  if (d.mask && d.mask > 0.01) {
    ctx.save();
    ctx.translate(fx * 0.8 + (d.maskX ?? 0), d.maskY ?? 0);
    turnAbout(ctx, 100, d.maskRot);
    ctx.globalAlpha *= d.mask;
    for (const sd of [-1, 1])
      inkLine(
        ctx,
        [
          [sd * 104, 76],
          [sd * 120, 48],
          [sd * 112, 24],
        ],
        seed + 10 + sd,
        3.2,
        "#cfd5dc",
        0.4,
      );
    shaded(
      ctx,
      () =>
        blob(
          ctx,
          [
            [-110, 86],
            [-58, 70],
            [0, 56],
            [58, 70],
            [110, 86],
            [106, 118],
            [62, 138],
            [0, 146],
            [-62, 138],
            [-106, 118],
          ],
          seed + 12,
          1,
        ),
      "#eef1f4",
      () => {
        for (const yy of [86, 104, 122])
          inkLine(
            ctx,
            [
              [-96, yy],
              [0, yy + 6],
              [96, yy],
            ],
            seed + yy,
            2.4,
            "rgba(120,134,150,0.5)",
            0.5,
          );
        ctx.fillStyle = "rgba(140,156,176,0.28)";
        ctx.fillRect(20, 50, 100, 100);
      },
      INK,
      4.5,
    );
    ctx.restore();
  }
  if (d.shades && d.shades > 0.01) {
    ctx.save();
    ctx.translate(fx + (d.shadesX ?? 0), d.shadesY ?? 0);
    turnAbout(ctx, 39, d.shadesRot);
    ctx.globalAlpha *= d.shades;
    for (const sd of [-1, 1])
      inkLine(
        ctx,
        [
          [sd * 92, 28],
          [sd * 118, 22],
        ],
        seed + 20 + sd,
        4.5,
      );
    inkLine(
      ctx,
      [
        [-10, 28],
        [0, 23],
        [10, 28],
      ],
      seed + 23,
      4.5,
    );
    for (const sd of [-1, 1]) {
      blob(ctx, rrectPts(sd * 50 - 44, 10, 88, 58, 24), seed + 24 + sd, 0.8);
      paint(ctx, "#15151b", INK, 4.5);
      inkLine(
        ctx,
        [
          [sd * 50 - 28, 24],
          [sd * 50 - 8, 19],
        ],
        seed + 27 + sd,
        4.5,
        "rgba(255,255,255,0.45)",
        0.3,
      );
    }
    ctx.restore();
  }
  if (d.cap && d.cap > 0.01) {
    ctx.save();
    ctx.translate(d.capX ?? 0, d.capY ?? 0);
    turnAbout(ctx, -100, d.capRot);
    ctx.globalAlpha *= d.cap;
    shaded(
      ctx,
      () =>
        blob(
          ctx,
          [
            [-120, -60],
            [-114, -118],
            [-72, -166],
            [0, -182],
            [72, -166],
            [114, -118],
            [120, -60],
          ],
          seed + 30,
          1.2,
        ),
      "#2a2d36",
      () => {
        inkLine(
          ctx,
          [
            [0, -180],
            [0, -66],
          ],
          seed + 31,
          2.4,
          "rgba(255,255,255,0.14)",
        );
        inkLine(
          ctx,
          [
            [-60, -170],
            [-84, -66],
          ],
          seed + 32,
          2.4,
          "rgba(255,255,255,0.1)",
        );
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.fillRect(40, -190, 100, 140);
      },
      INK,
      5,
    );
    oval(ctx, 0, -180, 10, 6, seed + 33, 0.4);
    paint(ctx, "#2a2d36", INK, 3);
    shaded(
      ctx,
      () =>
        blob(
          ctx,
          [
            [-124, -66],
            [0, -80],
            [124, -66],
            [134, -46],
            [0, -30],
            [-134, -46],
          ],
          seed + 34,
          1,
        ),
      "#1f2229",
      null,
      INK,
      5,
    );
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- 她画的红枫叶
/** 枫叶的轮廓，半径是 1。 */
export const LEAF = [
  [0, -1],
  [0.13, -0.62],
  [0.36, -0.76],
  [0.3, -0.42],
  [0.7, -0.52],
  [0.58, -0.27],
  [0.94, -0.12],
  [0.52, 0.06],
  [0.6, 0.3],
  [0.2, 0.22],
  [0.07, 0.46],
  [0.05, 0.94],
  [-0.05, 0.94],
  [-0.07, 0.46],
  [-0.2, 0.22],
  [-0.6, 0.3],
  [-0.52, 0.06],
  [-0.94, -0.12],
  [-0.58, -0.27],
  [-0.7, -0.52],
  [-0.3, -0.42],
  [-0.36, -0.76],
  [-0.13, -0.62],
];

/** 一片小红枫叶，中心 (x, y)，size 是半径，rot 是弧度。p 从 0 到 1 时它长出来；lw 是墨线宽度。 */
export function mapleLeaf(ctx, x, y, size, rot, seed, p = 1, color = "#e2483f", lw = 3) {
  if (p <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const k = size * backOut(Math.min(1, p));
  ctx.scale(k, k);
  poly(ctx, LEAF, seed, 0.012);
  paint(ctx, color, INK, lw / size);
  ctx.strokeStyle = "rgba(120,20,20,0.55)";
  ctx.lineWidth = (lw * 0.6) / size;
  ctx.lineCap = "round";
  for (const [tx, ty] of [
    [0, -0.8],
    [0.74, -0.16],
    [-0.74, -0.16],
    [0.46, 0.22],
    [-0.46, 0.22],
  ]) {
    ctx.beginPath();
    ctx.moveTo(0, 0.36);
    ctx.lineTo(tx * 0.85, ty * 0.85 + 0.05);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- 红笔批注
/** ctx 当前坐标里的一个点，在画面上是哪里（设计坐标）。 */
export function toDesign(ctx, x, y) {
  const m = ctx.getTransform();
  const r = rootScale();
  return [(m.a * x + m.c * y + m.e) / r, (m.b * x + m.d * y + m.f) / r];
}

/** 把画面上的 v 个设计单位换成 ctx 当前坐标里的长度，线宽这样算，镜头怎么缩放看起来都一样粗。 */
export const px = (ctx, v) => (v * rootScale()) / devScale(ctx);

/**
 * 红笔画圈，p 是 0 到 1 的进度，像在纸上圈东西那样绕一圈多一点。位置和半径用当前坐标，lw 按画面上的设计单位。
 * 底下垫一条深色的线，什么画面上都看得清。
 */
export function penRing(ctx, cx, cy, rx, ry, p, seed, color, lw, rot = -0.25) {
  if (p <= 0) return;
  const n = 36;
  const turns = 1.16;
  const m = Math.max(2, Math.ceil(n * clamp(p)));
  const pts = [];
  for (let i = 0; i <= m; i++) {
    const u = (i / n) * turns;
    const a = -2.3 + u * Math.PI * 2;
    const grow = 1 + 0.06 * Math.sin(u * 7 + seed) + 0.5 * Math.max(0, u - 0.96);
    const x = Math.cos(a) * rx * grow,
      y = Math.sin(a) * ry * grow;
    pts.push([
      cx + x * Math.cos(rot) - y * Math.sin(rot),
      cy + x * Math.sin(rot) + y * Math.cos(rot),
    ]);
  }
  ctx.save();
  curve(ctx, pts, seed, 0.5);
  paint(ctx, null, "rgba(16,14,22,0.45)", px(ctx, lw + 5));
  curve(ctx, pts, seed, 0.5);
  paint(ctx, null, color, px(ctx, lw));
  ctx.restore();
}

/** 弹出来的手绘小爱心，p 是 0 到 1。(x, y) 是中心，size 按画面上的设计单位。 */
export function penHeart(ctx, x, y, size, p, seed, color = "#ff7aa2", rot = -0.2) {
  if (p <= 0) return;
  const k = px(ctx, size) * backOut(p);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(k, k);
  const pts = [
    [0, 0.42],
    [-0.34, 0.12],
    [-0.5, -0.12],
    [-0.4, -0.38],
    [-0.16, -0.44],
    [0, -0.26],
    [0.16, -0.44],
    [0.4, -0.38],
    [0.5, -0.12],
    [0.34, 0.12],
  ];
  blob(ctx, pts, seed, 0.025);
  paint(ctx, color, INK, 0.11);
  blob(
    ctx,
    [
      [-0.3, -0.24],
      [-0.2, -0.32],
      [-0.14, -0.22],
    ],
    seed + 1,
    0.01,
  );
  paint(ctx, "rgba(255,255,255,0.8)", null);
  ctx.restore();
}

/**
 * 红笔字 words 写进 room（[宽, 高]）里，返回给 redNote 用的样子：size 和 rows 见 fitLines，wide、high 是写好以后
 * 的宽和高，last 是最后一行的宽。
 */
export function layNote(ctx, words, size, room) {
  const family = penFont(words);
  const made = fitLines(ctx, words, size, room, family);
  const widths = made.rows.map((row) => measure(ctx, row, made.size, family));
  const high = ((made.rows.length - 1) * ROW + 1) * made.size;
  return { ...made, wide: Math.max(...widths), high, last: widths.at(-1) };
}

/**
 * 盖在画面上的红笔手写字，设计坐标。note 是 layNote 排好的字，左边对齐在 x，最后一行的下边在 bottom，折成几行就往上
 * 长。p 从 0 到 1 时一个字一个字写出来。
 */
export function redNote(ctx, { size, rows }, x, bottom, p, rot = -0.06, color = "#ff3b3b") {
  if (p <= 0) return;
  ctx.save();
  ctx.translate(x, bottom - size / 2);
  ctx.rotate(rot);
  writeRows(rows, p).forEach((row, i) =>
    text(ctx, row, 0, (i + 1 - rows.length) * ROW * size, {
      size,
      font: penFont(rows.join("")),
      fill: color,
      stroke: "#fff",
      lw: Math.min(14, size * 0.14),
      align: "left",
    }),
  );
  ctx.restore();
}

/** 红笔箭头，从 a 弯到 b（设计坐标），p 是 0 到 1 的进度，快画完时出现箭头尖。 */
export function redArrow(ctx, a, b, p, seed, color = "#ff3b3b", lw = 8) {
  if (p <= 0) return;
  const q = clamp(p);
  const mid = [(a[0] + b[0]) / 2 + (b[1] - a[1]) * 0.18, (a[1] + b[1]) / 2 - (b[0] - a[0]) * 0.18];
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = (i / 12) * q;
    pts.push([
      (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * mid[0] + t * t * b[0],
      (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * mid[1] + t * t * b[1],
    ]);
  }
  ctx.save();
  for (const [col, w] of [
    ["#fff", lw + 8],
    [color, lw],
  ]) {
    curve(ctx, pts, seed, 1);
    paint(ctx, null, col, w);
    if (q > 0.92) {
      const e = pts[pts.length - 1],
        d = pts[pts.length - 3];
      const ang = Math.atan2(e[1] - d[1], e[0] - d[0]);
      for (const s of [-1, 1]) {
        curve(
          ctx,
          [e, [e[0] - 30 * Math.cos(ang + s * 0.5), e[1] - 30 * Math.sin(ang + s * 0.5)]],
          seed + 3 + s,
          0.6,
        );
        paint(ctx, null, col, w);
      }
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- 道具
/** 一张报纸：(x, y) 是左上角，绕中心转 rot。上面有分栏、标题和照片的色块（没有真的字）、一道折痕。 */
export function newspaper(ctx, x, y, w, h, rot, seed) {
  const hw = w / 2,
    hh = h / 2;
  ctx.save();
  ctx.translate(x + hw, y + hh);
  ctx.rotate(rot);
  const outline = [
    [-hw, -hh],
    [0, -hh - 1.5],
    [hw, -hh + 1],
    [hw + 1, 0],
    [hw, hh],
    [0, hh + 1],
    [-hw, hh - 1],
    [-hw - 1, 0],
  ];
  shaded(
    ctx,
    () => poly(ctx, outline, seed, 0.8),
    "#e6dfca",
    () => {
      const g = ctx.createLinearGradient(-hw, -hh, hw, hh);
      g.addColorStop(0, "rgba(255,250,230,0.35)");
      g.addColorStop(1, "rgba(170,140,90,0.18)");
      ctx.fillStyle = g;
      ctx.fillRect(-hw - 4, -hh - 4, w + 8, h + 8);
      const ink = "rgba(58,54,50,0.62)";
      const cols = Math.max(2, Math.round(w / 46));
      const cw = (w - 16) / cols;
      let yy = -hh + 12;
      // 标题
      if (h > 120) {
        ctx.fillStyle = "rgba(40,38,36,0.8)";
        for (let i = 0; i < 2; i++)
          ctx.fillRect(-hw + 10, yy + i * 15, (w - 20) * (0.92 - i * 0.3), 9);
        yy += 36;
      }
      ctx.fillStyle = ink;
      for (let c = 0; c < cols; c++) {
        const x0 = -hw + 8 + c * cw + 3;
        const photo = hash(seed + c * 3.3) > 0.62;
        for (let ly = yy; ly < hh - 8; ly += 8) {
          if (photo && ly > yy + 20 && ly < yy + 70) {
            if (ly < yy + 28) {
              ctx.fillStyle = "rgba(92,90,88,0.55)";
              ctx.fillRect(x0, ly, cw - 6, 44);
              ctx.fillStyle = ink;
            }
            continue;
          }
          const len = (cw - 6) * (0.55 + 0.45 * hash(seed + c * 17.1 + ly));
          ctx.fillRect(x0, ly, len, 2.6);
        }
      }
      // 折痕
      inkLine(
        ctx,
        [
          [-hw, hh * 0.08],
          [0, hh * 0.1],
          [hw, hh * 0.06],
        ],
        seed + 9,
        2,
        "rgba(120,104,80,0.45)",
        0.6,
      );
    },
    "rgba(70,62,52,0.6)",
    2.2,
  );
  ctx.restore();
}

/** 一条美纹胶带：中心 (x, y)，两头是撕开的边，a 是透明度。 */
export function tape(ctx, x, y, w, h, rot, seed, a = 1) {
  if (a <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha *= a;
  const pts = [];
  const n = 4;
  for (let i = 0; i <= n; i++) pts.push([-w / 2 + (i % 2 ? 2.5 : -1.5), -h / 2 + (i * h) / n]);
  for (let i = n; i >= 0; i--) pts.push([w / 2 + (i % 2 ? -2.5 : 1.5), -h / 2 + (i * h) / n]);
  poly(ctx, pts, seed, 0.5);
  paint(ctx, "rgba(232,214,160,0.86)", "rgba(150,128,80,0.55)", 1.6);
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  ctx.fillRect(-w / 2 + 3, -h / 2 + 2, w - 6, h * 0.25);
  ctx.restore();
}

/** 卫衣袖口上一只简单的圆手，特写里够用了。袖子从 from 伸到手心 at，r 是手的半径。 */
export function sleeveHand(
  ctx,
  from,
  at,
  r,
  seed,
  sleeve = HIM.hoodie,
  cuff = HIM.hoodieDark,
  skin = HIM.skin,
) {
  const ang = Math.atan2(at[1] - from[1], at[0] - from[0]);
  const cuffAt = [at[0] - Math.cos(ang) * r * 0.9, at[1] - Math.sin(ang) * r * 0.9];
  const cuffStart = [cuffAt[0] - Math.cos(ang) * r * 0.55, cuffAt[1] - Math.sin(ang) * r * 0.55];
  shaded(
    ctx,
    () => blob(ctx, tubePts([from, cuffStart], [r * 2.3, r * 2.1], false, false), seed, 1),
    sleeve,
    () => {
      blob(
        ctx,
        tubePts(
          [
            [from[0], from[1] + r * 0.5],
            [cuffStart[0], cuffStart[1] + r * 0.5],
          ],
          [r * 1.2, r * 1.1],
          false,
          false,
        ),
        seed + 1,
        1,
      );
      paint(ctx, cuff, null);
    },
    INK,
    5,
  );
  blob(ctx, tubePts([cuffStart, cuffAt], [r * 2.1, r * 2], false, false), seed + 2, 0.8);
  paint(ctx, cuff, INK, 4.5);
  shaded(
    ctx,
    () => oval(ctx, at[0], at[1], r, r * 0.94, seed + 3, 0.8),
    skin,
    () => {
      oval(ctx, at[0] + r * 0.45, at[1] + r * 0.5, r * 0.8, r * 0.7, seed + 4, 0.6);
      paint(ctx, "rgba(196,150,96,0.38)", null);
    },
    INK,
    5,
  );
}

/**
 * 他从画面外伸进来的一只手，袖子从 from 到手 at，r 是手的半径。hand 是手自己（actor），handle 是它手柄的中心和宽高。
 * on(ctx, draw) 是手按着的东西：它挪走，手跟着；手挪到哪里，袖子都还从 from 伸过来，不会露出断口。
 */
export function reachIn(ctx, on, hand, handle, from, at, r, seed) {
  const still = ctx.getTransform();
  on(ctx, (held) =>
    hand(held, ...handle, (c) => {
      const here = c.getTransform();
      const start = here.inverse().multiply(still).transformPoint({ x: from[0], y: from[1] });
      // 袖子拉长了会从手的前头冒出一截：手的前面只留手那么大一圈
      c.save();
      c.translate(at[0], at[1]);
      c.rotate(Math.atan2(at[1] - start.y, at[0] - start.x));
      c.beginPath();
      c.rect(-4000, -4000, 4000, 8000);
      c.moveTo(r + 4, 0);
      c.arc(0, 0, r + 4, 0, Math.PI * 2);
      c.clip();
      c.setTransform(here);
      sleeveHand(c, [start.x, start.y], at, r, seed);
      c.restore();
    }),
  );
}
