// 三处布景：夜里的卫生间、走廊里的穿衣镜（连同盖上去的床单）、白天的教室。要改这些地方的摆设和灯光时来这里。
import {
  blob,
  blurred,
  devScale,
  fitLines,
  glow,
  H,
  hash,
  inkLine,
  lightShaft,
  measure,
  oval,
  paint,
  poly,
  rbox,
  ROW,
  shaded,
  text,
  vgrad,
  W,
} from "./draw.js";
import { FONT, INK } from "./look.js";
import { newspaper, tape } from "./story.js";

// ================================================================ 夜里的卫生间
/**
 * 卫生间里几样东西的位置，一点透视，消失点是 vp。后墙是洗手台上方的镜子，两边墙和地面朝镜头伸过来。
 * 灯只有镜子两边两盏冷色的长壁灯（镜子正上方不放灯，开头特写上面压大字的地方保持干净），
 * 和左边靠近镜头那扇虚掩的门漏进来的暖光。back、frame、glass 是 [左, 上, 右, 下]。
 */
export const BATH = {
  vp: [540, 830],
  back: [210, 470, 870, 1190],
  frame: [330, 598, 750, 962],
  glass: [340, 608, 740, 952],
  /** 两盏壁灯的中心；lamp 是灯光合起来的中心 */
  sconces: [
    [300, 780],
    [780, 780],
  ],
  lamp: [540, 790],
};

/** 消失点，就是 BATH.vp。 */
export const VP = BATH.vp;

/** 从消失点穿过 p 的射线上的一点：t = 1 在后墙这个平面上，t 越大离镜头越近。 */
export const ray = (p, t) => [VP[0] + (p[0] - VP[0]) * t, VP[1] + (p[1] - VP[1]) * t];

/** 后墙瓷砖、侧墙瓷砖和砖缝的颜色。 */
export const TILE = "#b7c6cd",
  TILE_SIDE = "#a6b6be",
  GROUT = "rgba(70,92,104,0.42)";

/** 按这几个点开一条封闭的直边路径。 */
export function quad(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/** 一面侧墙和上面的瓷砖缝，side 是 -1（左）或 1（右）。 */
export function sideWall(ctx, side) {
  const [bx0, by0, bx1, by1] = BATH.back;
  const ex = side < 0 ? bx0 : bx1;
  const T = 2.6;
  const top = [ex, by0],
    bot = [ex, by1];
  quad(ctx, [top, ray(top, T), ray(bot, T), bot]);
  ctx.fillStyle = TILE_SIDE;
  ctx.fill();
  ctx.save();
  quad(ctx, [top, ray(top, T), ray(bot, T), bot]);
  ctx.clip();
  // 横缝指向消失点，竖缝越靠近镜头隔得越开
  ctx.strokeStyle = GROUT;
  ctx.lineWidth = 2;
  for (let y = by0 + 60; y < by1; y += 60) {
    ctx.beginPath();
    ctx.moveTo(ex, y);
    const q = ray([ex, y], T);
    ctx.lineTo(q[0], q[1]);
    ctx.stroke();
  }
  for (let j = 1; j < 14; j++) {
    const t = 1 + 0.11 * j + 0.012 * j * j;
    if (t > T) break;
    const a = ray(top, t),
      b = ray(bot, t);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  // 离灯越远（越靠近镜头）墙越暗
  const g = ctx.createLinearGradient(ex, 0, ray(top, T)[0], 0);
  g.addColorStop(0, "rgba(10,16,26,0.08)");
  g.addColorStop(1, "rgba(10,16,26,0.55)");
  ctx.fillStyle = g;
  ctx.fillRect(-400, -400, W + 800, H + 800);
  ctx.restore();
  inkLine(ctx, [top, bot], 7000 + side, 4, "rgba(23,22,26,0.7)", 0.8);
}

/** 整个卫生间，不含镜子里照出的内容（场景自己画）、人和灯光。abs 是全片的时间（秒）。 */
export function bathroom(ctx, abs) {
  const [bx0, by0, bx1, by1] = BATH.back;
  // 天花板，先铺满整个画面，墙盖在上面
  ctx.fillStyle = vgrad(ctx, -300, by0, [
    [0, "#1d242b"],
    [1, "#46535c"],
  ]);
  ctx.fillRect(-400, -400, W + 800, H + 800);
  sideWall(ctx, -1);
  sideWall(ctx, 1);
  // 地砖
  const T2 = 4.2;
  const fl = [[bx0, by1], [bx1, by1], ray([bx1, by1], T2), ray([bx0, by1], T2)];
  quad(ctx, fl);
  ctx.fillStyle = "#7f8f97";
  ctx.fill();
  ctx.save();
  quad(ctx, fl);
  ctx.clip();
  ctx.strokeStyle = "rgba(50,64,72,0.45)";
  ctx.lineWidth = 2.4;
  for (let x = bx0; x <= bx1 + 1; x += 66) {
    const q = ray([x, by1], T2);
    ctx.beginPath();
    ctx.moveTo(x, by1);
    ctx.lineTo(q[0], q[1]);
    ctx.stroke();
  }
  for (let j = 1; j < 16; j++) {
    const t = 1 + 0.16 * j + 0.03 * j * j;
    if (t > T2) break;
    const a = ray([bx0, by1], t),
      b = ray([bx1, by1], t);
    ctx.beginPath();
    ctx.moveTo(a[0] - 400, a[1]);
    ctx.lineTo(b[0] + 400, b[1]);
    ctx.stroke();
  }
  ctx.restore();
  // 后墙瓷砖
  ctx.fillStyle = TILE;
  ctx.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
  ctx.strokeStyle = GROUT;
  ctx.lineWidth = 2;
  for (let x = bx0 + 60; x < bx1; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x, by0);
    ctx.lineTo(x, by1);
    ctx.stroke();
  }
  for (let y = by0 + 60; y < by1; y += 60) {
    ctx.beginPath();
    ctx.moveTo(bx0, y);
    ctx.lineTo(bx1, y);
    ctx.stroke();
  }
  inkLine(
    ctx,
    [
      [bx0, by0],
      [bx1, by0],
    ],
    7003,
    4,
    "rgba(23,22,26,0.7)",
    0.8,
  );
  inkLine(
    ctx,
    [
      [bx0, by1],
      [bx1, by1],
    ],
    7004,
    4,
    "rgba(23,22,26,0.7)",
    0.8,
  );
  // 镜子两边的磨砂长壁灯
  for (const [sx, sy] of BATH.sconces) {
    rbox(ctx, sx - 9, sy - 150, 18, 300, 6, 7010 + sx, 0.6);
    paint(ctx, "#9aa6ac", INK, 3);
    rbox(ctx, sx - 16, sy - 130, 32, 260, 14, 7011 + sx, 0.8);
    paint(ctx, "#f2faff", INK, 4);
  }
  // 镜框（镜面由场景画）
  const [fx0, fy0, fx1, fy1] = BATH.frame;
  rbox(ctx, fx0, fy0, fx1 - fx0, fy1 - fy0, 10, 7012, 1);
  paint(ctx, "#eef2f3", INK, 5);
  // 镜子下面的玻璃搁板：杯子和牙刷
  rbox(ctx, 372, 968, 336, 12, 5, 7013, 0.6);
  paint(ctx, "rgba(220,240,248,0.85)", INK, 3);
  rbox(ctx, 560, 916, 46, 54, 8, 7014, 0.6);
  paint(ctx, "#8fb7d6", INK, 3.5);
  inkLine(
    ctx,
    [
      [586, 920],
      [598, 870],
    ],
    7015,
    6,
    "#f2f2f2",
  );
  inkLine(
    ctx,
    [
      [597, 874],
      [603, 860],
    ],
    7016,
    9,
    "#5fb6e8",
  );
  rbox(ctx, 640, 946, 52, 24, 8, 7017, 0.6);
  paint(ctx, "#f5e7c8", INK, 3);
  vanity(ctx);
  shavingMirror(ctx);
  towelMirror(ctx);
  door(ctx, abs);
}

/** 洗手台：台面、水盆、水龙头和下面的柜子。 */
export function vanity(ctx) {
  // 台面略带俯视，水盆嵌在里面
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [300, 996],
          [780, 996],
          [806, 1034],
          [274, 1034],
        ],
        7020,
        0.8,
      ),
    "#f2efe9",
    () => {
      oval(ctx, 540, 1014, 128, 13, 7021, 0.8);
      paint(ctx, "#c9d3d8", INK, 3.5);
      oval(ctx, 540, 1017, 104, 8, 7022, 0.6);
      paint(ctx, "#a9b7be", null);
    },
    INK,
    4.5,
  );
  // 水龙头
  rbox(ctx, 532, 966, 16, 34, 6, 7023, 0.5);
  paint(ctx, "#d7dde0", INK, 3);
  inkLine(
    ctx,
    [
      [540, 972],
      [566, 970],
      [570, 984],
    ],
    7024,
    7,
    "#d7dde0",
  );
  inkLine(
    ctx,
    [
      [540, 972],
      [566, 970],
      [570, 984],
    ],
    7024,
    2.4,
    INK,
  );
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [274, 1034],
          [806, 1034],
          [806, 1060],
          [274, 1060],
        ],
        7025,
        0.6,
      ),
    "#e3ddd2",
    null,
    INK,
    4,
  );
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [292, 1060],
          [788, 1060],
          [788, 1192],
          [292, 1192],
        ],
        7026,
        0.8,
      ),
    "#cfc6b6",
    () => {
      ctx.fillStyle = "rgba(0,0,0,0.14)";
      ctx.fillRect(292, 1060, 496, 16);
    },
    INK,
    4.5,
  );
  inkLine(
    ctx,
    [
      [540, 1064],
      [540, 1190],
    ],
    7027,
    3,
    "rgba(23,22,26,0.6)",
  );
  for (const hx of [512, 568]) {
    rbox(ctx, hx - 4, 1100, 8, 34, 4, 7028 + hx, 0.4);
    paint(ctx, "#9aa3a8", INK, 2.4);
  }
}

/** 左墙上带支臂的圆形刮脸镜，糊着报纸，胶带贴成叉。 */
export function shavingMirror(ctx) {
  const mount = [118, 840];
  inkLine(ctx, [mount, [150, 846], [176, 842]], 7030, 10, "#c9d0d4");
  inkLine(ctx, [mount, [150, 846], [176, 842]], 7030, 3, INK);
  rbox(ctx, 104, 812, 22, 58, 8, 7031, 0.5);
  paint(ctx, "#c9d0d4", INK, 3.5);
  ctx.save();
  ctx.translate(196, 838);
  ctx.rotate(0.08);
  oval(ctx, 0, 0, 40, 60, 7032, 0.8);
  paint(ctx, "#dfe5e8", INK, 4.5);
  ctx.save();
  oval(ctx, 0, 0, 33, 52, 7033, 0.6);
  ctx.clip();
  newspaper(ctx, -40, -60, 80, 120, 0.05, 7034);
  ctx.restore();
  tape(ctx, 0, 0, 92, 16, 0.9, 7035);
  tape(ctx, 0, 0, 92, 16, -0.9, 7036);
  ctx.restore();
}

/** 右墙上的小镜子，用一条擦手巾挂着遮住。 */
export function towelMirror(ctx) {
  // 毛巾四周露出的镜框，按右墙的透视
  quad(ctx, [
    [920, 640],
    [1004, 612],
    [1004, 812],
    [920, 790],
  ]);
  paint(ctx, "#e4eaec", INK, 4);
  // 挂钩上垂下来的毛巾
  oval(ctx, 960, 618, 7, 7, 7040, 0.3);
  paint(ctx, "#c9d0d4", INK, 3);
  shaded(
    ctx,
    () =>
      blob(
        ctx,
        [
          [930, 622],
          [990, 612],
          [1012, 700],
          [1010, 830],
          [986, 852],
          [960, 836],
          [934, 846],
          [914, 820],
          [912, 700],
        ],
        7041,
        1.2,
      ),
    "#e9a7b3",
    () => {
      for (let k = 0; k < 4; k++)
        inkLine(
          ctx,
          [
            [930 + k * 18, 640],
            [928 + k * 20, 740],
            [934 + k * 18, 830],
          ],
          7042 + k,
          2.2,
          "rgba(150,70,90,0.35)",
        );
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.fillRect(912, 800, 110, 10);
    },
    INK,
    4.5,
  );
  // 毛巾下面的横杆
  inkLine(
    ctx,
    [
      [924, 900],
      [1010, 878],
    ],
    7046,
    8,
    "#c9d0d4",
  );
  inkLine(
    ctx,
    [
      [924, 900],
      [1010, 878],
    ],
    7046,
    2.4,
    INK,
  );
}

/** 左边靠近镜头、虚掩着的门，门缝里是走廊的暖光。 */
export function door(ctx, abs) {
  const t0 = 1.5,
    t1 = 1.86;
  const topAt = (t) => [VP[0] - 330 * t, VP[1] - 360 * t * 0.66];
  const botAt = (t) => [VP[0] - 330 * t, VP[1] + 360 * t];
  const fr = [topAt(t0), topAt(t1), botAt(t1), botAt(t0)];
  quad(ctx, fr);
  paint(ctx, "#2a2321", INK, 5);
  // 门缝
  const a = topAt(t0),
    b = botAt(t0);
  const fl = 1 + 0.02 * Math.sin(abs * 3);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  inkLine(
    ctx,
    [
      [a[0] - 2, a[1] + 8],
      [b[0] - 4, b[1] - 6],
    ],
    7050,
    12,
    `rgba(255,190,110,${(0.75 * fl).toFixed(3)})`,
    0.6,
  );
  glow(ctx, a[0] - 20, (a[1] + b[1]) / 2, 330, "rgba(255,160,80,0.22)");
  ctx.restore();
  // 门扇，只差一点关上
  quad(ctx, [
    topAt(t0 + 0.02),
    [topAt(t1)[0] + 6, topAt(t1)[1] + 10],
    [botAt(t1)[0] + 6, botAt(t1)[1] - 8],
    botAt(t0 + 0.02),
  ]);
  paint(ctx, "#d9cfc0", INK, 4.5);
  oval(ctx, topAt(t1)[0] + 40, (topAt(t1)[1] + botAt(t1)[1]) / 2 + 30, 9, 9, 7051, 0.4);
  paint(ctx, "#b8a98f", INK, 3);
}

/** 门缝照到地上的暖光，画完房间之后铺。 */
export function bathDoorLight(ctx) {
  lightShaft(
    ctx,
    [
      [60, 1370],
      [-80, 1520],
      [330, 1820],
      [420, 1560],
    ],
    30,
    1420,
    360,
    1700,
    "255,170,90",
    0.32,
    30,
    "doorLight",
  );
}

/** 壁灯的光：照亮墙和镜子，别处落进偏冷的暗里。画在房间和人之后。 */
export function bathLight(ctx, abs) {
  const [lx, ly] = BATH.lamp;
  const hum = 1 + 0.01 * Math.sin(abs * 50);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const [sx, sy] of BATH.sconces) {
    glow(ctx, sx, sy, 420, `rgba(200,225,255,${(0.16 * hum).toFixed(3)})`);
    glow(ctx, sx, sy, 120, "rgba(235,248,255,0.5)");
  }
  ctx.restore();
  // 灯照不到的地方
  const g = ctx.createRadialGradient(lx, ly, 200, lx, ly, 1250);
  g.addColorStop(0, "rgba(6,10,20,0)");
  g.addColorStop(0.45, "rgba(6,10,20,0.24)");
  g.addColorStop(1, "rgba(6,10,20,0.8)");
  ctx.fillStyle = g;
  ctx.fillRect(-500, -500, W + 1000, H + 1000);
  // 暗处偏冷
  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  const st = ctx.createRadialGradient(lx, ly, 220, lx, ly, 1100);
  st.addColorStop(0, "rgba(40,70,140,0)");
  st.addColorStop(1, "rgba(40,70,140,0.55)");
  ctx.fillStyle = st;
  ctx.fillRect(-500, -500, W + 1000, H + 1000);
  ctx.restore();
}

// ================================================================ 夜里的走廊和穿衣镜
/**
 * 走廊里几样东西的位置，正对走廊尽头：离墙立着一面拱顶的落地穿衣镜（镜面和盖在上面的东西由场景画），
 * 左边是暖色壁灯，右边是窗，月光落在地板上。mirror 里 x0、x1 是左右边，cy 是拱的圆心高度，
 * foot 是镜子底，fw 是框宽；win 是 [左, 上, 右, 下]。
 */
export const HALL = {
  vp: [500, 900],
  foot: 1500, // 墙和地相接处
  rail: 1150, // 腰线
  mirror: { x0: 250, x1: 650, cy: 620, foot: 1592, fw: 26 },
  lamp: [112, 640],
  win: [756, 440, 1040, 1120],
};

/** 往当前路径里加一个拱形：两条直边从 foot 到 cy，上面是跨 x0 到 x1 的半圆。 */
export function archPath(ctx, x0, x1, cy, foot) {
  const r = (x1 - x0) / 2;
  ctx.moveTo(x0, foot);
  ctx.lineTo(x0, cy);
  ctx.arc(x0 + r, cy, r, Math.PI, 0);
  ctx.lineTo(x1, foot);
  ctx.closePath();
}

/** 开一条路径圈出穿衣镜的镜面，画镜中影像前拿它 clip。 */
export function hallGlass(ctx) {
  const { x0, x1, cy, foot, fw } = HALL.mirror;
  ctx.beginPath();
  archPath(ctx, x0 + fw, x1 - fw, cy, foot - fw - 6);
}

/** 夜里的窗：星星、月亮、楼房和窗框。第三个参数是 [左, 上, 右, 下]，abs 让星星闪。 */
export function nightWindow(ctx, abs, [x0, y0, x1, y1], seed) {
  const f = 22;
  const gx0 = x0 + f,
    gy0 = y0 + f,
    gx1 = x1 - f,
    gy1 = y1 - f;
  ctx.save();
  ctx.beginPath();
  ctx.rect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  ctx.clip();
  ctx.fillStyle = vgrad(ctx, gy0, gy1, [
    [0, "#0b1834"],
    [0.62, "#1c3866"],
    [1, "#48699c"],
  ]);
  ctx.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  for (let i = 0; i < 16; i++) {
    const sx = gx0 + hash(seed + i) * (gx1 - gx0),
      sy = gy0 + hash(seed + i * 3.1) * (gy1 - gy0) * 0.5;
    const tw = 0.5 + 0.5 * Math.sin(abs * 3 + i * 1.7);
    ctx.fillStyle = `rgba(255,252,235,${(0.3 + 0.55 * tw).toFixed(2)})`;
    ctx.fillRect(sx, sy, 3.2, 3.2);
  }
  // 月亮
  const mx = gx0 + (gx1 - gx0) * 0.7,
    my = gy0 + 120;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, mx, my, 210, "rgba(190,215,255,0.32)");
  glow(ctx, mx, my, 70, "rgba(255,250,230,0.5)");
  ctx.restore();
  oval(ctx, mx, my, 36, 36, seed + 40, 0.3);
  paint(ctx, "#fff5d8", null);
  oval(ctx, mx + 9, my - 6, 9, 7, seed + 41, 0.3);
  paint(ctx, "rgba(220,210,180,0.5)", null);
  // 楼顶和几扇亮着的窗
  let x = gx0 - 10;
  for (let i = 0; x < gx1; i++) {
    const bw = 46 + hash(seed + 50 + i) * 58,
      bh = 70 + hash(seed + 70 + i) * 150;
    ctx.fillStyle = i % 2 ? "#101a33" : "#15203d";
    ctx.fillRect(x, gy1 - bh, bw, bh + 4);
    for (let wy = gy1 - bh + 14; wy < gy1 - 10; wy += 22)
      for (let wx = x + 9; wx < x + bw - 10; wx += 16) {
        if (hash(seed + wx * 0.37 + wy * 0.11) > 0.3) continue;
        ctx.fillStyle = hash(wx + wy) > 0.5 ? "rgba(255,206,120,0.9)" : "rgba(255,236,190,0.75)";
        ctx.fillRect(wx, wy, 7, 9);
      }
    x += bw + 4;
  }
  ctx.restore();
  // 窗框、窗格、窗台
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.rect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  ctx.fillStyle = "#7d8496";
  ctx.fill("evenodd");
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.5;
  ctx.stroke();
  const mxw = (x0 + x1) / 2,
    myw = y0 + (y1 - y0) * 0.42;
  rbox(ctx, mxw - 6, gy0, 12, gy1 - gy0, 2, seed + 60, 0.3);
  paint(ctx, "#7d8496", INK, 3.5);
  rbox(ctx, gx0, myw - 6, gx1 - gx0, 12, 2, seed + 61, 0.3);
  paint(ctx, "#7d8496", INK, 3.5);
  rbox(ctx, x0 - 18, y1 - 4, x1 - x0 + 36, 22, 4, seed + 62, 0.4);
  paint(ctx, "#8d93a3", INK, 4);
}

/** 从 top 垂到 bottom 的薄纱帘，上边在 xl 到 xr 之间，下摆随时间飘动。 */
export function sheerCurtain(ctx, abs, xl, xr, top, bottom, seed) {
  const sway = (k) => Math.sin(abs * 1.3 + k) * 16 + Math.sin(abs * 2.9 + k * 2) * 5;
  const n = 7;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(xl, top);
  for (let i = 1; i <= n; i++)
    ctx.quadraticCurveTo(xl + ((i - 0.5) / n) * (xr - xl), top + 12, xl + (i / n) * (xr - xl), top);
  ctx.bezierCurveTo(
    xr + 10,
    top + 300,
    xr + sway(1) * 0.6,
    bottom - 300,
    xr + 40 + sway(1),
    bottom,
  );
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    ctx.quadraticCurveTo(
      xr + 40 + sway(1) + (xl - 50 - xr - 40) * (u - 0.5 / n),
      bottom + 16 * Math.sin(abs * 2 + i),
      xr + 40 + sway(1) + (xl - 50 + sway(0) - xr - 40 - sway(1)) * u,
      bottom,
    );
  }
  ctx.bezierCurveTo(xl - 50 + sway(0) * 0.5, bottom - 300, xl - 8, top + 300, xl, top);
  ctx.closePath();
  ctx.fillStyle = "rgba(222,230,255,0.24)";
  ctx.fill();
  ctx.clip();
  for (let i = 0; i < 6; i++) {
    const u = (i + 0.5) / 6;
    const xt = xl + (xr - xl) * u,
      xb = xl - 50 + (xr - xl + 90) * u + sway(u * 2) * u;
    inkLine(
      ctx,
      [
        [xt, top],
        [(xt + xb) / 2 + 6, (top + bottom) / 2],
        [xb, bottom],
      ],
      seed + i,
      10,
      "rgba(255,255,255,0.16)",
      0.4,
    );
    inkLine(
      ctx,
      [
        [xt + 14, top],
        [(xt + xb) / 2 + 22, (top + bottom) / 2],
        [xb + 16, bottom],
      ],
      seed + 10 + i,
      6,
      "rgba(120,135,180,0.18)",
      0.4,
    );
  }
  ctx.restore();
}

/** 走廊的墙、地板、窗和壁灯，不含穿衣镜，也还没打灯。 */
export function hallRoom(ctx, abs) {
  const { foot, rail, vp, win } = HALL;
  ctx.fillStyle = vgrad(ctx, -400, foot, [
    [0, "#1d2231"],
    [0.6, "#2a3041"],
    [1, "#313647"],
  ]);
  ctx.fillRect(-600, -600, W + 1200, foot + 600);
  // 墙纸上淡淡的菱形花纹
  ctx.fillStyle = "rgba(190,200,235,0.07)";
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < 18; i++) {
      const x = -400 + i * 110 + (j % 2) * 55,
        y = -420 + j * 105;
      if (y > rail - 30) continue;
      ctx.beginPath();
      ctx.moveTo(x, y - 10);
      ctx.lineTo(x + 6, y);
      ctx.lineTo(x, y + 10);
      ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.fill();
    }
  // 腰线下面的护墙板
  ctx.fillStyle = vgrad(ctx, rail, foot, [
    [0, "#292e3d"],
    [1, "#222735"],
  ]);
  ctx.fillRect(-600, rail, W + 1200, foot - rail);
  for (let i = -3; i < 7; i++) {
    rbox(ctx, -60 + i * 270, rail + 50, 210, foot - rail - 110, 6, 7600 + i, 0.5);
    paint(ctx, null, "rgba(8,10,18,0.5)", 3);
    inkLine(
      ctx,
      [
        [-56 + i * 270, foot - 64],
        [-56 + i * 270, rail + 54],
        [146 + i * 270, rail + 54],
      ],
      7590 + i,
      2.5,
      "rgba(170,180,215,0.12)",
      0.3,
    );
  }
  rbox(ctx, -600, rail - 14, W + 1200, 26, 4, 7610, 0.4);
  paint(ctx, "#3b4154", INK, 4);
  ctx.fillStyle = "#343a4a";
  ctx.fillRect(-600, foot - 38, W + 1200, 38);
  inkLine(
    ctx,
    [
      [-600, foot - 38],
      [W + 600, foot - 38],
    ],
    7611,
    3,
    "rgba(8,10,18,0.6)",
    0.3,
  );
  // 地板朝消失点伸过去
  ctx.fillStyle = vgrad(ctx, foot, 2400, [
    [0, "#3a2b25"],
    [1, "#1b1412"],
  ]);
  ctx.fillRect(-600, foot, W + 1200, 1600);
  ctx.strokeStyle = "rgba(0,0,0,0.34)";
  ctx.lineWidth = 3;
  for (let xb = -2800; xb <= 3800; xb += 190) {
    const xt = vp[0] + (xb - vp[0]) * ((foot - vp[1]) / (2600 - vp[1]));
    ctx.beginPath();
    ctx.moveTo(xt, foot);
    ctx.lineTo(xb, 2600);
    ctx.stroke();
  }
  inkLine(
    ctx,
    [
      [-600, foot],
      [W + 600, foot],
    ],
    7612,
    4.5,
    INK,
    0.3,
  );
  // 窗和纱帘
  inkLine(
    ctx,
    [
      [win[0] - 70, win[1] - 40],
      [win[2] + 50, win[1] - 40],
    ],
    7615,
    7,
    "#2a2422",
    0.2,
  );
  nightWindow(ctx, abs, win, 7620);
  sheerCurtain(ctx, abs, win[0] - 34, win[0] + 104, win[1] - 40, win[3] + 70, 7680);
  // 壁灯，布罩从里面透亮
  const [lx, ly] = HALL.lamp;
  oval(ctx, lx, ly + 52, 15, 24, 7650, 0.3);
  paint(ctx, "#4a3d33", INK, 3.5);
  inkLine(
    ctx,
    [
      [lx, ly + 50],
      [lx + 12, ly + 20],
      [lx + 6, ly - 6],
    ],
    7651,
    6,
    "#2f2723",
    0.3,
  );
  poly(
    ctx,
    [
      [lx - 48, ly - 92],
      [lx + 56, ly - 92],
      [lx + 72, ly - 6],
      [lx - 64, ly - 6],
    ],
    7652,
    0.8,
  );
  const sh = ctx.createLinearGradient(0, ly - 92, 0, ly - 6);
  sh.addColorStop(0, "#ffe6bd");
  sh.addColorStop(1, "#ffc77e");
  paint(ctx, sh, INK, 4);
}

/** 穿衣镜投在墙上和地上的虚影，灯在左边，影子偏右。 */
export function hallMirrorShadow(ctx) {
  const { x0, x1, cy } = HALL.mirror;
  blurred(
    ctx,
    26,
    (c) => {
      c.beginPath();
      archPath(c, x0 + 80, x1 + 90, cy + 30, HALL.foot);
      c.fillStyle = "rgba(4,6,14,0.5)";
      c.fill();
    },
    "hallMirrorShadow",
  );
  // 地上的影子做得宽一些，床单下摆底下也盖得住
  ctx.save();
  ctx.globalAlpha = 0.55;
  glow(ctx, (x0 + x1) / 2 + 30, HALL.mirror.foot + 6, 300, "rgba(0,0,0,0.9)");
  ctx.translate((x0 + x1) / 2 + 20, HALL.mirror.foot + 40);
  ctx.scale(1, 0.14);
  glow(ctx, 0, 0, 380, "rgba(0,0,0,0.95)");
  ctx.restore();
}

/** 穿衣镜的木框和脚，画在镜面之后。 */
export function hallMirrorFrame(ctx) {
  const { x0, x1, cy, foot, fw } = HALL.mirror;
  for (const fx of [x0 + 18, x1 - 52]) {
    rbox(ctx, fx, foot - 6, 34, 26, 5, 7660 + fx, 0.4);
    paint(ctx, "#3e281c", INK, 3.5);
  }
  ctx.beginPath();
  archPath(ctx, x0, x1, cy, foot);
  archPath(ctx, x0 + fw, x1 - fw, cy, foot - fw - 6);
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, "#93603c");
  g.addColorStop(0.5, "#6a4329");
  g.addColorStop(1, "#4a2e1f");
  ctx.fillStyle = g;
  ctx.fill("evenodd");
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.stroke();
  // 左边框上被灯照到的亮边
  ctx.save();
  ctx.beginPath();
  ctx.arc((x0 + x1) / 2, cy, (x1 - x0) / 2 - 8, Math.PI * 1.02, Math.PI * 1.42);
  ctx.moveTo(x0 + 8, cy + 6);
  ctx.lineTo(x0 + 8, foot - 20);
  ctx.strokeStyle = "rgba(255,206,150,0.55)";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();
  oval(ctx, (x0 + x1) / 2, cy - (x1 - x0) / 2 - 2, 13, 11, 7665, 0.3);
  paint(ctx, "#a06a40", INK, 3.5);
}

/**
 * 床单落定后盖住穿衣镜的形状：扔得有点歪，右角滑下来露出木框，一直垂到地上。
 * 依次是左上、右上、右下、左下四个角的 x、y，然后是上边拱起量（负数向上）、上边控制点的位置、两侧外鼓量、下摆波动幅度。
 */
export const SHEET_ON_MIRROR = [206, 600, 662, 800, 712, 1630, 170, 1630, -250, 0, 6, 10];

/** 一维三次贝塞尔曲线在 u（0 到 1）处的值。 */
export function bez(u, a, b, c, d) {
  const v = 1 - u;
  return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d;
}

/** 床单上边在 u（0 是左角，1 是右角）处的点。q 的格式见 SHEET_ON_MIRROR。 */
export function clothTop(q, u) {
  const [tlx, tly, trx, ty, , , , , top, sq] = q;
  const h = top / 0.75;
  return [
    bez(u, tlx, tlx + (trx - tlx) * sq, tlx + (trx - tlx) * (1 - sq), trx),
    bez(u, tly, tly + (ty - tly) * sq + h, tly + (ty - tly) * (1 - sq) + h, ty),
  ];
}

/** 开一条床单轮廓的路径，下摆随 abs 起伏。 */
export function clothPath(ctx, q, abs) {
  const [tlx, tly, trx, ty, brx, bry, blx, bly, top, sq, side, hem] = q;
  const h = top / 0.75;
  ctx.beginPath();
  ctx.moveTo(blx, bly);
  ctx.bezierCurveTo(
    blx - side,
    bly + (tly - bly) * 0.33,
    tlx - side,
    bly + (tly - bly) * 0.67,
    tlx,
    tly,
  );
  ctx.bezierCurveTo(
    tlx + (trx - tlx) * sq,
    tly + (ty - tly) * sq + h,
    tlx + (trx - tlx) * (1 - sq),
    tly + (ty - tly) * (1 - sq) + h,
    trx,
    ty,
  );
  ctx.bezierCurveTo(
    trx + side,
    ty + (bry - ty) * 0.33,
    brx + side,
    ty + (bry - ty) * 0.67,
    brx,
    bry,
  );
  const n = 30;
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const env = Math.sin(Math.PI * u);
    const w =
      (Math.sin(u * Math.PI * 5 + abs * 7) + 0.5 * Math.sin(u * Math.PI * 2.2 - abs * 3)) *
      hem *
      env;
    ctx.lineTo(brx + (blx - brx) * u, bry + (bly - bry) * u + w);
  }
  ctx.closePath();
}

/** 画床单：左边被壁灯照得发暖、透光，右边偏冷，带柔和的褶子。 */
export function clothSheet(ctx, q, abs, seed = 7700) {
  const [tlx, tly, trx, , brx, bry, blx, bly] = q;
  const minX = Math.min(tlx, blx),
    maxX = Math.max(trx, brx);
  ctx.save();
  clothPath(ctx, q, abs);
  const g = ctx.createLinearGradient(minX, 0, maxX, 0);
  g.addColorStop(0, "#fbe3c6");
  g.addColorStop(0.45, "#e7e3ea");
  g.addColorStop(1, "#aebcd8");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();
  // 褶子：从上边到下摆的虚暗条，每条旁边一道亮脊
  const k = devScale(ctx);
  ctx.lineCap = "round";
  for (let i = 0; i < 7; i++) {
    const u = (i + 0.5) / 7 + Math.sin(i * 2.1 + seed) * 0.035;
    const a = clothTop(q, Math.min(0.97, Math.max(0.03, u)));
    const b = [brx + (blx - brx) * (1 - u), bry + (bly - bry) * (1 - u)];
    const sw = Math.sin(abs * 2.2 + i * 1.3) * 12;
    const m = [(a[0] + b[0]) / 2 + sw, (a[1] + b[1]) / 2];
    ctx.filter = `blur(${(9 * k).toFixed(1)}px)`;
    ctx.strokeStyle = "rgba(80,92,135,0.2)";
    ctx.lineWidth = 30;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.quadraticCurveTo(m[0], m[1], b[0], b[1] + 30);
    ctx.stroke();
    ctx.filter = `blur(${(3 * k).toFixed(1)}px)`;
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(a[0] + 22, a[1] + 10);
    ctx.quadraticCurveTo(m[0] + 24, m[1], b[0] + 26, b[1] + 30);
    ctx.stroke();
  }
  ctx.filter = "none";
  // 左边透过来的灯光
  ctx.globalCompositeOperation = "lighter";
  glow(
    ctx,
    minX - 60,
    (tly + bly) / 2 - 120,
    Math.max(300, (maxX - minX) * 0.8),
    "rgba(255,180,110,0.22)",
  );
  ctx.restore();
  clothPath(ctx, q, abs);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.stroke();
}

/** 走廊的灯光：壁灯的暖光、窗里斜进来的月光和地上那块光、角落里的冷色。画在最后。 */
export function hallLight(ctx, abs) {
  const [lx, ly] = HALL.lamp;
  const fl = 1 + 0.012 * Math.sin(abs * 2.3);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, lx, ly - 50, 860, `rgba(255,150,70,${(0.3 * fl).toFixed(3)})`);
  glow(ctx, lx, ly - 50, 280, "rgba(255,200,130,0.42)");
  glow(ctx, lx, ly - 46, 80, "rgba(255,240,210,0.85)");
  glow(ctx, lx + 120, HALL.foot + 80, 420, "rgba(255,150,80,0.14)");
  ctx.restore();
  const [wx0, wy0, wx1] = HALL.win;
  lightShaft(
    ctx,
    [
      [wx0 + 22, wy0 + 22],
      [wx1 - 22, wy0 + 22],
      [wx1 - 140, 2000],
      [wx0 - 380, 2000],
    ],
    (wx0 + wx1) / 2,
    wy0,
    520,
    1950,
    "165,195,255",
    0.09,
    40,
    "hallMoonVol",
  );
  lightShaft(
    ctx,
    [
      [wx0 - 10, HALL.foot + 8],
      [wx1, HALL.foot + 8],
      [wx1 - 150, 1960],
      [wx0 - 330, 1960],
    ],
    (wx0 + wx1) / 2,
    HALL.foot,
    560,
    1960,
    "185,210,255",
    0.24,
    20,
    "hallMoonFloor",
  );
  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  const st = ctx.createRadialGradient(lx + 300, ly + 200, 300, lx + 300, ly + 200, 1500);
  st.addColorStop(0, "rgba(40,70,140,0)");
  st.addColorStop(1, "rgba(30,55,130,0.6)");
  ctx.fillStyle = st;
  ctx.fillRect(-600, -600, W + 1200, H + 1200);
  ctx.restore();
}

/** 右下角靠近镜头的几片盆栽叶子，虚掉了画能拉开景深。 */
export function hallPlant(ctx, abs) {
  const leaf = (x, y, ang, len, wid, seed) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang + Math.sin(abs * 1.1 + seed) * 0.025);
    blob(
      ctx,
      [
        [0, 0],
        [len * 0.22, -wid * 0.5],
        [len * 0.6, -wid * 0.46],
        [len, 0],
        [len * 0.6, wid * 0.44],
        [len * 0.22, wid * 0.48],
      ],
      seed,
      1,
    );
    const g = ctx.createLinearGradient(0, -wid / 2, 0, wid / 2);
    g.addColorStop(0, "#2c4532");
    g.addColorStop(1, "#13201a");
    paint(ctx, g, INK, 5);
    inkLine(
      ctx,
      [
        [30, 0],
        [len * 0.5, -4],
        [len * 0.9, 0],
      ],
      seed + 1,
      4,
      "rgba(150,190,150,0.35)",
      0.5,
    );
    ctx.restore();
  };
  leaf(1110, 2060, -2.42, 420, 190, 7690);
  leaf(1090, 2080, -2.0, 520, 210, 7692);
  leaf(1130, 2060, -1.68, 470, 190, 7694);
  leaf(1100, 2100, -2.85, 380, 170, 7696);
}

/** 盖上床单之后的走廊整幅画面，一般虚掉当背景用。 */
export function hallwayNight(ctx, abs) {
  hallRoom(ctx, abs);
  hallMirrorShadow(ctx);
  hallMirrorFrame(ctx);
  clothSheet(ctx, SHEET_ON_MIRROR, abs);
  hallLight(ctx, abs);
}

// ================================================================ 白天的教室
/**
 * 教室的透视数据。从教室前面往后看，视线比坐着的人头略高（地平线 y = 520）：后墙有黑板报、钟和墙脚一排格子柜，
 * 左边是透进下午阳光的窗，下面是地板。学生和课桌由场景画：大小为 s 的坐着的人，头中心在 y = 520 + 264·s，
 * 课桌前沿在头中心下面 300·s。corner 是左墙角的 x，foot 是后墙脚的 y。
 */
export const CLASS = { vp: [600, 520], corner: 262, foot: 872 };

/** 过消失点和 (x0, y0) 的直线在 x 处的 y。 */
export const alongVp = (x0, y0, x) =>
  CLASS.vp[1] + ((y0 - CLASS.vp[1]) * (x - CLASS.vp[0])) / (x0 - CLASS.vp[0]);

/** 教室的后墙、窗户墙、天花板和地板，连黑板报、钟和格子柜，不含学生和课桌。坐标是画面的设计坐标。 */
export function classroomBack(ctx, abs, title) {
  const cx = CLASS.corner,
    fy = CLASS.foot,
    ceil = 104;
  // 后墙
  ctx.fillStyle = vgrad(ctx, 0, fy, [
    [0, "#f4ebd6"],
    [1, "#e7dabd"],
  ]);
  ctx.fillRect(-300, -300, W + 600, fy + 300);
  // 天花板和灯管
  poly(
    ctx,
    [
      [cx, ceil],
      [W + 300, ceil - 6],
      [W + 300, -800],
      [-300, -800],
      [-300, alongVp(cx, ceil, -300)],
    ],
    7200,
    1,
  );
  paint(ctx, "#f8f4ea", INK, 5);
  rbox(ctx, 470, 34, 320, 20, 10, 7201, 0.6);
  paint(ctx, "#fffdf4", INK, 3.5);
  // 带透视的窗户墙
  poly(
    ctx,
    [
      [cx, ceil],
      [cx, fy],
      [-300, alongVp(cx, fy, -300)],
      [-300, alongVp(cx, ceil, -300)],
    ],
    7202,
    1,
  );
  paint(ctx, "#e3d5b6", INK, 5);
  for (const [xa, xb, sd] of [
    [238, 150, 7203],
    [118, -20, 7206],
  ]) {
    const top = (x) => alongVp(cx, 182, x),
      bot = (x) => alongVp(cx, 700, x),
      mid = (x) => alongVp(cx, 420, x);
    const pane = [
      [xa, top(xa)],
      [xa, bot(xa)],
      [xb, bot(xb)],
      [xb, top(xb)],
    ];
    shaded(
      ctx,
      () => poly(ctx, pane, sd, 0.8),
      "#dff0f6",
      () => {
        // 窗外明亮的下午：天空和低处的树冠
        ctx.fillStyle = vgrad(ctx, -100, 860, [
          [0, "#cfe8f4"],
          [0.6, "#f4f6e8"],
          [1, "#fff4d8"],
        ]);
        ctx.fillRect(-300, -300, 700, 1300);
        for (let i = 0; i < 6; i++) {
          oval(
            ctx,
            xb + ((i * 53) % 120),
            bot(xa) - 70 - ((i * 37) % 90),
            46,
            40,
            sd + 10 + i,
            1.5,
          );
          paint(ctx, i % 2 ? "#b9d99b" : "#a5cd88", null);
        }
        glow(ctx, (xa + xb) / 2, (top(xa) + bot(xa)) / 2, 260, "rgba(255,252,236,0.75)");
      },
      INK,
      6,
    );
    inkLine(
      ctx,
      [
        [(xa + xb) / 2, top((xa + xb) / 2)],
        [(xa + xb) / 2, bot((xa + xb) / 2)],
      ],
      sd + 1,
      5,
      "#cdbf9f",
    );
    inkLine(
      ctx,
      [
        [xa, mid(xa)],
        [xb, mid(xb)],
      ],
      sd + 2,
      5,
      "#cdbf9f",
    );
    // 窗台
    poly(
      ctx,
      [
        [xa + 6, bot(xa)],
        [xb - 10, bot(xb) + 4],
        [xb - 10, bot(xb) + 26],
        [xa + 6, bot(xa) + 16],
      ],
      sd + 3,
      0.6,
    );
    paint(ctx, "#f2ead8", INK, 4);
  }
  // 黑板报：粉笔标题、太阳、彩旗、几行彩色粉笔“字”和小花
  rbox(ctx, 360, 282, 640, 268, 8, 7210, 1);
  paint(ctx, "#8a6844", INK, 5);
  rbox(ctx, 376, 298, 608, 236, 4, 7211, 0.8);
  paint(ctx, "#35574a", INK, 3.5);
  ctx.save();
  rbox(ctx, 376, 298, 608, 236, 4, 7211, 0.8);
  ctx.clip();
  const chalk = (pts, seed, col, lw = 4) => inkLine(ctx, pts, seed, lw, col);
  // 顶上的彩旗
  const flags = ["#ffb3c6", "#ffe08a", "#a8d8ff", "#c8f0b0"];
  for (let i = 0; i < 11; i++) {
    const x = 410 + i * 54,
      y = 318 + 10 * Math.sin((i / 10) * Math.PI);
    poly(
      ctx,
      [
        [x - 18, y],
        [x + 18, y + 2],
        [x, y + 30],
      ],
      7212 + i,
      0.6,
    );
    paint(ctx, flags[i % 4], null);
  }
  chalk(
    [
      [396, 318],
      [700, 330],
      [970, 318],
    ],
    7225,
    "rgba(255,255,255,0.7)",
    2.4,
  );
  // 标题写长了往右边长，再长就缩小、折成两行：上面是彩旗，右边是太阳，下面是粉笔“字”
  const { size, rows } = fitLines(ctx, title, 46, [450, 70]);
  const wide = Math.max(...rows.map((row) => measure(ctx, row, size)));
  const middle = Math.max(510, 390 + wide / 2);
  const first = rows.length > 1 ? 396 - ((rows.length - 1) * ROW * size) / 2 : 390;
  rows.forEach((row, i) =>
    text(ctx, row, middle, first + i * ROW * size, { size, font: FONT.cn, fill: "#ffe9a6" }),
  );
  // 带光芒的粉笔太阳
  oval(ctx, 900, 400, 30, 30, 7226, 0.8);
  paint(ctx, null, "#ffd27a", 4.5);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    chalk(
      [
        [900 + Math.cos(a) * 40, 400 + Math.sin(a) * 40],
        [900 + Math.cos(a) * 54, 400 + Math.sin(a) * 54],
      ],
      7227 + i,
      "#ffd27a",
      4,
    );
  }
  // 几行“字”
  const ink = ["rgba(255,255,255,0.82)", "#ffc2d4", "#bfe3ff", "rgba(255,255,255,0.82)"];
  for (let r = 0; r < 4; r++)
    for (let k = 0; k < 6; k++) {
      const x0 = 400 + k * 46 + (r % 2) * 10;
      chalk(
        [
          [x0, 438 + r * 24],
          [x0 + 30 + ((k * 7 + r * 3) % 10), 438 + r * 24],
        ],
        7240 + r * 6 + k,
        ink[r],
        3.6,
      );
    }
  // 花
  for (let i = 0; i < 3; i++) {
    const fx = 770 + i * 70,
      fyy = 492 - (i % 2) * 20;
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      oval(ctx, fx + Math.cos(a) * 12, fyy + Math.sin(a) * 12, 9, 9, 7270 + i * 5 + p, 0.4);
      paint(ctx, null, i === 1 ? "#ffe08a" : "#ffc2d4", 3);
    }
    chalk(
      [
        [fx, fyy + 14],
        [fx + 2, fyy + 44],
      ],
      7290 + i,
      "#c8f0b0",
      3.6,
    );
  }
  ctx.restore();
  // 钟
  oval(ctx, 958, 196, 40, 40, 7240, 0.8);
  paint(ctx, "#fbfaf4", INK, 5);
  inkLine(
    ctx,
    [
      [958, 196],
      [958, 170],
    ],
    7241,
    5,
  );
  inkLine(
    ctx,
    [
      [958, 196],
      [978, 206],
    ],
    7242,
    4,
  );
  // 墙脚的格子柜，里面塞着书包和书
  rbox(ctx, cx + 6, 738, W + 200 - cx, 134, 4, 7300, 0.8);
  paint(ctx, "#d8c296", INK, 5);
  const bags = ["#e58a7a", "#7fa7d4", "#f1cf72", "#8cc59a", "#c9a0d8", "#f0a35e", "#6f8fb8"];
  for (let i = 0; i < 12; i++) {
    const x0 = cx + 14 + i * 76;
    for (let r = 0; r < 2; r++) {
      rbox(ctx, x0, 748 + r * 62, 66, 54, 3, 7301 + i * 2 + r, 0.6);
      paint(ctx, "#9c8256", INK, 3);
      if ((i * 3 + r * 5) % 4 !== 0) {
        rbox(ctx, x0 + 8, 760 + r * 62, 48 - ((i + r) % 3) * 8, 42, 8, 7330 + i * 2 + r, 0.8);
        paint(ctx, bags[(i + r * 3) % bags.length], INK, 3);
      }
    }
  }
  // 地板，浅色木板朝后伸过去
  const floor = [
    [cx, fy],
    [W + 300, fy],
    [W + 300, H + 300],
    [-300, H + 300],
    [-300, alongVp(cx, fy, -300)],
  ];
  poly(ctx, floor, 7250, 1);
  paint(ctx, "#d2b78c", INK, 5);
  ctx.save();
  poly(ctx, floor, 7250, 1);
  ctx.clip();
  ctx.strokeStyle = "rgba(120,84,44,0.2)";
  ctx.lineWidth = 2.4;
  const [vx, vy] = CLASS.vp;
  for (let i = -6; i <= 12; i++) {
    const x = cx + i * 90;
    const t = (H + 300 - vy) / (fy - vy);
    ctx.beginPath();
    ctx.moveTo(x, fy);
    ctx.lineTo(vx + (x - vx) * t, H + 300);
    ctx.stroke();
  }
  ctx.restore();
  void abs;
}

/** 窗里照进来的下午阳光，画在后排之后：一道宽光落在窗边她的桌上、铺向地板，窗户墙发亮。 */
export function classroomSun(ctx, abs) {
  const sway = Math.sin(abs * 0.4) * 8;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, 90, 420, 420, "rgba(255,240,200,0.32)");
  ctx.restore();
  lightShaft(
    ctx,
    [
      [60, 120],
      [236, 200],
      [700 + sway, 1080],
      [300 + sway, 1180],
    ],
    150,
    170,
    520,
    1120,
    "255,232,180",
    0.38,
    40,
    "sunA",
  );
  lightShaft(
    ctx,
    [
      [-60, 300],
      [110, 330],
      [520 + sway, 1500],
      [140 + sway, 1580],
    ],
    30,
    320,
    330,
    1540,
    "255,232,180",
    0.22,
    40,
    "sunB",
  );
}

/** 从教室前面看到的一张课桌。(x, y) 是桌面前沿的中点，s 是大小；items 在桌面上画东西，坐标以这个中点为原点。 */
export function deskAt(ctx, x, y, s, seed, items) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  inkLine(
    ctx,
    [
      [-214, 140],
      [-220, 330],
    ],
    seed,
    11,
    "#5a5a62",
  );
  inkLine(
    ctx,
    [
      [214, 140],
      [220, 330],
    ],
    seed + 1,
    11,
    "#5a5a62",
  );
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-206, -64],
          [206, -64],
          [236, 0],
          [-236, 0],
        ],
        seed + 2,
        1,
      ),
    "#e4bd84",
    () => {
      inkLine(
        ctx,
        [
          [-180, -30],
          [190, -34],
        ],
        seed + 3,
        2.2,
        "rgba(120,80,40,0.3)",
      );
    },
    INK,
    5,
  );
  items?.(ctx);
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-236, 0],
          [236, 0],
          [228, 150],
          [-228, 150],
        ],
        seed + 4,
        1,
      ),
    "#c99a62",
    () => {
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(-240, 0, 480, 22);
    },
    INK,
    5,
  );
  ctx.restore();
}
