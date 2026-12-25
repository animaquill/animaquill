// 两栋楼之间的街：他的窗、她的窗，夜里和早上。
import {
  fillBg,
  glow,
  H,
  hash,
  inkLine,
  oval,
  paint,
  poly,
  rbox,
  rootScale,
  rr,
  vgrad,
  W,
} from "./draw.js";
import { INK } from "./look.js";
import { clamp } from "./math.js";
import { mix } from "./props.js";
import { through } from "./stage.js";

// ---------------------------------------------------------------- 两扇窗
/** 他的窗在街上的哪里、多大 */
export const HIS_WIN = { x: 150, y: 870, w: 72, h: 128 };

/** 她的窗，在街对面 */
export const HER_WIN = { x: 720, y: 1100, w: 72, h: 128 };

/** 一扇窗的中心 */
export const middleOf = (r) => [r.x + r.w / 2, r.y + r.h / 2];

/** 镜头推到这么近，一扇窗正好占满画面，窗框刚刚出画 */
export const FILLS = 16.2;

/** 屋里比窗户离得远：镜头推近时，屋里放大得比窗户慢，1 是一样快 */
const DEPTH = 0.75;

/** 窗户占满画面的那一刻，他的房间对着哪一点、放大几倍 */
const HIS_VIEW = { at: [760, 900], zoom: 1.08 };

/** 同一刻，她的房间对着哪一点、放大几倍 */
export const HER_VIEW = { at: [480, 860], zoom: 1.04 };

/** 这一帧里，画两扇窗时用的坐标（画布的变换） */
const views = new Map();

/**
 * 窗里的人只能在窗里挪：最多到窗边，人的框至少四分之三的宽、四分之三的高还在窗里；本来就更靠边的，留在原地。
 * win 是 HIS_WIN 或 HER_WIN，窗自己挪开、转动以后也对。建人的时候给：
 *   const he = person("he", "他", { within: insideWindow(HIS_WIN) });
 */
export const insideWindow =
  (win) =>
  (home, to, [width, height]) => {
    const view = views.get(win);
    if (!view) return to;
    const unit = rootScale();
    const onStreet = ([x, y]) => view.inverse().transformPoint({ x: x * unit, y: y * unit });
    const from = onStreet(home),
      there = onStreet(to),
      zoom = Math.hypot(view.a, view.b) / unit;
    const stop = (v, own, start, room, size) => {
      const edge = Math.min(size / zoom, room) / 4;
      return clamp(v, Math.min(own, start + edge), Math.max(own, start + room - edge));
    };
    const at = view.transformPoint({
      x: stop(there.x, from.x, win.x, win.w, width),
      y: stop(there.y, from.y, win.y, win.h, height),
    });
    return [at.x / unit, at.y / unit];
  };

/** 楼上别人家的一扇窗，day 0 是夜里，1 是早上。有的带阳台栏杆，有的旁边挂着空调 */
function plainWindow(c, x, y, day, seed) {
  rr(c, x, y, 72, 128, 4);
  c.fillStyle = mix("#0e1228", "#a9c0e6", day * 0.9);
  c.fill();
  c.lineWidth = 2.5;
  c.strokeStyle = INK;
  c.stroke();
  c.fillStyle = `rgba(${day > 0.5 ? "255,255,255" : "170,185,255"},${(0.07 + 0.2 * day).toFixed(3)})`;
  c.fillRect(x + 9, y + 9, 14, 110);
  inkLine(
    c,
    [
      [x + 36, y + 2],
      [x + 36, y + 126],
    ],
    seed,
    1.6,
    "rgba(10,12,30,0.8)",
    0.2,
  );
  rr(c, x - 5, y + 128, 82, 6, 2);
  c.fillStyle = mix("#2a2f4e", "#c9c3d6", day);
  c.fill();
  const h = hash(seed * 1.7);
  if (h > 0.72) {
    c.strokeStyle = mix("#3a4064", "#e6e2ee", day);
    c.lineWidth = 2;
    c.strokeRect(x - 10, y + 90, 92, 44);
    for (let k = 1; k < 6; k++) {
      c.beginPath();
      c.moveTo(x - 10 + k * 15.3, y + 90);
      c.lineTo(x - 10 + k * 15.3, y + 134);
      c.stroke();
    }
  } else if (h > 0.5) {
    rr(c, x + 80, y + 70, 34, 26, 3);
    c.fillStyle = mix("#3b4062", "#e8e6ee", day);
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 1.6;
    c.stroke();
  }
}

/** 一扇看得见屋里的窗：focus 是屋里正对着窗的一点，m 是窗户占满画面时屋里放大几倍，Z 是镜头现在的远近 */
function roomWindow(c, r, Z, m, focus, room, sill) {
  const s = (m * Math.pow(Z / FILLS, DEPTH)) / Z;
  views.set(r, c.getTransform());
  c.save();
  rr(c, r.x, r.y, r.w, r.h, 4);
  c.clip();
  through(c, [r.x, r.y, r.x + r.w, r.y + r.h], () => {
    c.save();
    c.translate(r.x + r.w / 2, r.y + r.h / 2);
    c.scale(s, s);
    c.translate(-focus[0], -focus[1]);
    room(c);
    c.restore();
  });
  // 离得远时玻璃上有一道反光，近了就看不见
  const sheen = clamp(Math.log(FILLS / Z) / Math.log(3));
  if (sheen > 0) {
    const g = c.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h * 0.7);
    g.addColorStop(0, `rgba(255,255,255,${(0.18 * sheen).toFixed(3)})`);
    g.addColorStop(0.45, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(r.x, r.y, r.w, r.h);
  }
  c.restore();
  rr(c, r.x, r.y, r.w, r.h, 4);
  c.lineWidth = 3;
  c.strokeStyle = INK;
  c.stroke();
  rr(c, r.x - 6, r.y + r.h, r.w + 12, 6, 2);
  c.fillStyle = sill;
  c.fill();
}

/** 挂在窗外的一串小彩灯，on 是多亮，0 到 1 */
function fairyString(c, abs, r, on = 1) {
  const at = (u) => [r.x - 8 + u * (r.w + 16), r.y - 7 + Math.sin(u * Math.PI) * 5];
  c.strokeStyle = "#1a1530";
  c.lineWidth = 1.2;
  c.beginPath();
  for (let i = 0; i <= 12; i++) {
    const [x, y] = at(i / 12);
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  }
  c.stroke();
  for (let i = 0; i < 7; i++) {
    const [x, y] = at((i + 0.5) / 7);
    if (on > 0)
      glow(
        c,
        x,
        y + 3,
        12,
        i % 2 ? "rgba(255,150,190,0.85)" : "rgba(255,230,150,0.85)",
        on * (0.7 + 0.3 * Math.sin(abs * 2.3 + i * 1.7)),
      );
    c.fillStyle = i % 2 ? "#ffb3cf" : "#fff1a8";
    c.beginPath();
    c.arc(x, y + 3, 2.2, 0, Math.PI * 2);
    c.fill();
  }
}

/** 夜空：星星、月亮和飘过去的薄云，天亮时淡掉，月亮往下落 */
function nightSky(c, abs, day, moon) {
  const night = 1 - day;
  c.save();
  c.globalAlpha = night;
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(255,255,255,${(0.3 + 0.5 * hash(i * 9.1) * (0.7 + 0.3 * Math.sin(abs * 1.3 + i))).toFixed(3)})`;
    const sz = 1.5 + hash(i * 4.4) * 2;
    c.fillRect(-300 + hash(i * 3.1) * 1700, 150 + hash(i * 5.3) * 640, sz, sz);
  }
  const [x, y] = [380, 560 + 140 * day];
  moon(c, [x, y], [110, 110], (k) => {
    glow(k, x, y, 180, "rgba(220,226,255,0.25)");
    glow(k, x, y, 60, "rgba(240,240,255,0.4)");
    if (moon.moved?.()) {
      // 挪到哪里，缺的那一块都是空的，不盖住后面的天和太阳
      k.beginPath();
      k.rect(x - 60, y - 60, 120, 120);
      k.moveTo(x + 40, y - 8);
      k.arc(x + 12, y - 8, 28, 0, Math.PI * 2);
      k.clip("evenodd");
    }
    oval(k, x, y, 32, 32, 3760, 0.5);
    paint(k, "#f3eccf", null);
    if (moon.moved?.()) return;
    oval(k, x + 12, y - 8, 28, 28, 3761, 0.5);
    paint(k, mix("#121a44", "#7fa6dd", day), null);
  });
  c.fillStyle = "rgba(120,130,180,0.12)";
  c.beginPath();
  c.ellipse(320 + Math.sin(abs * 0.07) * 30, 600, 220, 14, -0.04, 0, Math.PI * 2);
  c.ellipse(560 + Math.sin(abs * 0.05) * 40, 470, 160, 10, 0.03, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** 太阳从两栋楼中间升起来：天边一条亮带，散开的光，太阳，照成粉色的云，飞过的鸟 */
function sunrise(c, abs, day, sun) {
  const sy = 980 - 400 * day;
  const rise = Math.sin(Math.PI * clamp(day)); // 正在升起来的时候最亮
  c.save();
  c.globalAlpha = clamp(day / 0.35);
  c.fillStyle = vgrad(c, sy - 500, sy + 300, [
    [0, "rgba(255,170,140,0)"],
    [0.7, `rgba(255,170,130,${(0.35 * rise + 0.1).toFixed(3)})`],
    [1, "rgba(255,200,150,0)"],
  ]);
  c.fillRect(-500, sy - 500, 2200, 800);
  sun(c, [490, sy], [130, 130], (k) => sunAndRays(k, abs, day, sy, rise));
  for (const [cx0, cy0, w] of [
    [300, 520, 200],
    [700, 430, 160],
    [180, 380, 120],
  ]) {
    c.fillStyle = `rgba(255,${Math.round(170 + 50 * day)},${Math.round(170 + 30 * day)},${(0.5 * rise + 0.15).toFixed(3)})`;
    c.beginPath();
    c.ellipse(cx0 + Math.sin(abs * 0.05) * 20, cy0, w, 13, -0.03, 0, Math.PI * 2);
    c.ellipse(cx0 + w * 0.3, cy0 - 10, w * 0.5, 11, 0.02, 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = `rgba(40,30,50,${(0.6 * clamp((day - 0.3) / 0.3)).toFixed(3)})`;
  c.lineWidth = 2.4;
  c.lineCap = "round";
  for (let k = 0; k < 4; k++) {
    const bx = ((abs * (40 + k * 6) + k * 230) % 1400) - 300,
      by = 470 + k * 34 + Math.sin(abs * 2 + k) * 8,
      fl = 6 + 4 * Math.sin(abs * 12 + k * 2);
    c.beginPath();
    c.moveTo(bx - 10, by - fl * 0.4);
    c.quadraticCurveTo(bx - 4, by - fl, bx, by);
    c.quadraticCurveTo(bx + 4, by - fl, bx + 10, by - fl * 0.4);
    c.stroke();
  }
  c.restore();
}

/** 太阳和它往上散开的九道光，sy 是它的高度，rise 是光有多强 */
function sunAndRays(c, abs, day, sy, rise) {
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let k = 0; k < 9; k++) {
    const a = -Math.PI / 2 + (k - 4) * 0.2 + Math.sin(abs * 0.3 + k) * 0.02;
    const g = c.createLinearGradient(490, sy, 490 + Math.cos(a) * 900, sy + Math.sin(a) * 900);
    g.addColorStop(0, `rgba(255,214,160,${(0.16 * rise).toFixed(3)})`);
    g.addColorStop(1, "rgba(255,214,160,0)");
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(490, sy);
    c.lineTo(490 + Math.cos(a - 0.05) * 900, sy + Math.sin(a - 0.05) * 900);
    c.lineTo(490 + Math.cos(a + 0.05) * 900, sy + Math.sin(a + 0.05) * 900);
    c.closePath();
    c.fill();
  }
  c.restore();
  glow(c, 490, sy, 520, `rgba(255,200,130,${(0.6 * day).toFixed(3)})`);
  oval(c, 490, sy, 46, 46, 3762, 0.5);
  paint(c, mix("#ff9a6a", "#ffe9a8", day), null);
}

/** 两栋楼中间远处的楼，夜里亮着几扇窗，脚下一层灯光 */
function farCity(c, day) {
  const night = 1 - day;
  for (let i = 0; i < 9; i++) {
    const bx = -180 + i * 170,
      top = 560 + hash(i * 2.7) * 280;
    c.fillStyle = mix("#141938", "#8e8fb6", day);
    c.fillRect(bx, top, 172, 2400 - top);
    if (night > 0)
      for (let k = 0; k < 12; k++)
        if (hash(i * 31 + k * 7.7) > 0.8) {
          c.fillStyle = `rgba(255,200,130,${(0.35 * night).toFixed(3)})`;
          c.fillRect(bx + 20 + (k % 4) * 36, top + 30 + Math.floor(k / 4) * 46, 10, 14);
        }
  }
  c.fillStyle = vgrad(c, 900, 1500, [
    [0, "rgba(255,170,120,0)"],
    [1, `rgba(255,170,120,${(0.16 * night).toFixed(3)})`],
  ]);
  c.fillRect(-500, 900, 2200, 600);
}

/** 他住的楼，在左边 */
function hisBlock(c, day) {
  const night = 1 - day;
  poly(
    c,
    [
      [-280, 652],
      [432, 640],
      [438, 2400],
      [-280, 2400],
    ],
    3770,
    0.6,
  );
  paint(c, mix("#1b2040", "#a59fc4", day), INK, 4);
  for (let y = 840; y < 2400; y += 170)
    inkLine(
      c,
      [
        [-280, y],
        [436, y - 2],
      ],
      3790 + y,
      2,
      "rgba(8,10,26,0.35)",
      0.4,
    );
  // 屋顶的水箱和天线
  rbox(c, 30, 560, 110, 92, 8, 3772, 0.6);
  paint(c, mix("#232947", "#9e9ab8", day), INK, 3);
  inkLine(
    c,
    [
      [300, 640],
      [300, 520],
      [270, 540],
      [330, 540],
    ],
    3773,
    2.5,
    mix("#232947", "#6f6b88", day),
  );
  // 墙角的落水管
  inkLine(
    c,
    [
      [410, 660],
      [410, 2400],
    ],
    3774,
    7,
    mix("#262c4a", "#8f8aa8", day),
    0.3,
  );
  for (let r = 0; r < 8; r++)
    for (let k = 0; k < 4; k++) {
      const x = -90 + k * 120,
        y = 700 + r * 170;
      if (x !== HIS_WIN.x || y !== HIS_WIN.y) plainWindow(c, x, y, day, 3800 + r * 7 + k);
    }
  // 楼角的一线月光
  inkLine(
    c,
    [
      [428, 646],
      [434, 2400],
    ],
    3775,
    5,
    `rgba(170,190,255,${(0.35 * night).toFixed(3)})`,
    0.3,
  );
}

/** 她住的楼，在右边 */
function herBlock(c, day) {
  const night = 1 - day;
  poly(
    c,
    [
      [548, 712],
      [1380, 700],
      [1380, 2400],
      [542, 2400],
    ],
    3771,
    0.6,
  );
  paint(c, mix("#221f46", "#bba6cc", day), INK, 4);
  for (let y = 900; y < 2400; y += 170)
    inkLine(
      c,
      [
        [544, y],
        [1380, y - 2],
      ],
      3795 + y,
      2,
      "rgba(8,10,26,0.35)",
      0.4,
    );
  for (let r = 0; r < 8; r++)
    for (let k = 0; k < 6; k++) {
      const x = 600 + k * 120,
        y = 760 + r * 170;
      if (x !== HER_WIN.x || y !== HER_WIN.y) plainWindow(c, x, y, day, 3900 + r * 7 + k);
    }
  inkLine(
    c,
    [
      [550, 716],
      [546, 2400],
    ],
    3776,
    5,
    `rgba(170,190,255,${(0.28 * night).toFixed(3)})`,
    0.3,
  );
}

/** 早上的太阳照在两栋楼相对的墙上，楼角镶一道暖边 */
function morningLight(c, abs, day) {
  c.save();
  c.globalCompositeOperation = "soft-light";
  const gl = c.createLinearGradient(440, 0, 0, 0);
  gl.addColorStop(0, `rgba(255,200,140,${(0.7 * day).toFixed(3)})`);
  gl.addColorStop(1, "rgba(255,200,140,0)");
  c.fillStyle = gl;
  c.fillRect(-280, 640, 718, 1760);
  const gr = c.createLinearGradient(545, 0, 1100, 0);
  gr.addColorStop(0, `rgba(255,200,140,${(0.7 * day).toFixed(3)})`);
  gr.addColorStop(1, "rgba(255,200,140,0)");
  c.fillStyle = gr;
  c.fillRect(542, 700, 838, 1700);
  c.restore();
  inkLine(
    c,
    [
      [430, 646],
      [436, 2400],
    ],
    3777,
    6,
    `rgba(255,214,160,${(0.6 * day).toFixed(3)})`,
    0.3,
  );
  inkLine(
    c,
    [
      [548, 716],
      [544, 2400],
    ],
    3778,
    6,
    `rgba(255,214,160,${(0.6 * day).toFixed(3)})`,
    0.3,
  );
  // 几扇窗反着太阳
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let k = 0; k < 10; k++) {
    const left = k % 2 === 0;
    const col = Math.floor(hash(k * 3.3) * (left ? 4 : 6)),
      row = Math.floor(hash(k * 5.1) * 7);
    const x = left ? -90 + col * 120 : 600 + col * 120,
      y = (left ? 700 : 760) + row * 170;
    if (
      (left && x === HIS_WIN.x && y === HIS_WIN.y) ||
      (!left && x === HER_WIN.x && y === HER_WIN.y)
    )
      continue;
    const tw = 0.6 + 0.4 * Math.sin(abs * 1.5 + k);
    glow(c, x + 36, y + 50, 60, `rgba(255,224,170,${(0.35 * day * tw).toFixed(3)})`);
  }
  c.restore();
}

/** 没有给对象的东西，就画在原来的地方 */
const still = (c, at, size, draw) => draw(c);

/**
 * 整条街：天、远处的楼、他和她住的两栋楼、两扇看得见屋里的窗。镜头对着街上的 cam，放大 Z 倍。
 *   day                0 是夜里，1 是早上
 *   hisLit、herLit     他的、她的灯亮不亮
 *   hisRoom、herRoom   画两个人的房间，只有窗户里看得见
 *   hisWindow、herWindow、sun、moon   场景里建的 actor，给了就能单独拖；不给就画在原来的地方
 */
export function nightStreet(c, abs, cam, Z, o) {
  const day = clamp(o.day ?? 0),
    night = 1 - day;
  const { hisWindow = still, herWindow = still, sun = still, moon = still } = o;
  fillBg(c, mix("#090d28", "#7fa6dd", day));
  c.save();
  c.translate(540, 960);
  c.scale(Z, Z);
  c.translate(-cam[0], -cam[1]);
  c.fillStyle = vgrad(c, 100, 1500, [
    [0, mix("#070b26", "#7fa6dd", day)],
    [0.6, mix("#1a2250", "#ffd9b0", day)],
    [1, mix("#2c2f5e", "#ffc596", day)],
  ]);
  c.fillRect(-500, -400, 2200, 2900);
  if (night > 0) nightSky(c, abs, day, moon);
  if (day > 0) sunrise(c, abs, day, sun);
  farCity(c, day);
  hisBlock(c, day);
  herBlock(c, day);
  // 楼下的路灯照上来
  for (const x of [470, 520])
    glow(c, x, 2200, 520, `rgba(255,190,120,${(0.3 * night).toFixed(3)})`);
  if (day > 0) morningLight(c, abs, day);
  const his = middleOf(HIS_WIN);
  hisWindow(c, his, [HIS_WIN.w + 12, HIS_WIN.h + 12], (k) => {
    if (o.hisLit && night > 0) glow(k, ...his, 150, "rgba(255,205,140,0.5)", night);
    const sill = o.hisLit || day > 0.5 ? "#6d5b55" : "#2b3050";
    roomWindow(k, HIS_WIN, Z, HIS_VIEW.zoom, HIS_VIEW.at, o.hisRoom, sill);
  });
  const hers = middleOf(HER_WIN);
  herWindow(c, hers, [HER_WIN.w + 12, HER_WIN.h + 12], (k) => {
    if (o.herLit && night > 0) glow(k, ...hers, 160, "rgba(255,190,150,0.52)", night);
    const sill = o.herLit || day > 0.5 ? "#6d5560" : "#2e2a4a";
    roomWindow(k, HER_WIN, Z, HER_VIEW.zoom, HER_VIEW.at, o.herRoom, sill);
    fairyString(k, abs, HER_WIN, o.herLit ? 1 : 0.25 * night);
  });
  c.restore();
  // 夜里整条街蒙一层薄雾
  if (night > 0) {
    c.fillStyle = `rgba(20,24,60,${(0.12 * night).toFixed(3)})`;
    c.fillRect(-60, -60, W + 120, H + 120);
  }
}
