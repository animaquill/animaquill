// 他把家里最后两面镜子也蒙上：洗手台那条缝糊上报纸，走廊的长镜子扔上床单。
import {
  blinkEyes,
  blob,
  bloom,
  blurred,
  camera,
  easeInOut,
  easeOut,
  figureMask,
  flash,
  glow,
  H,
  handheld,
  inkLine,
  motes,
  onFigure,
  paint,
  rbox,
  rimLight,
  shaded,
  shake,
  smear,
  vgrad,
  W,
  zoomBlur,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import {
  BATH,
  bathLight,
  bathroom,
  clothSheet,
  HALL,
  hallGlass,
  hallLight,
  hallMirrorFrame,
  hallMirrorShadow,
  hallPlant,
  hallRoom,
  SHEET_ON_MIRROR,
} from "../../code/sets.js";
import { actor, cutAt, person, stage, through } from "../../code/stage.js";
import { birthmark, newspaper, sleeveHand, tape } from "../../code/story.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");
const paper = actor("paper", "最后一张报纸");
const sheet = actor("sheet", "床单");

/** 洗手台的镜子只剩左边一条没糊，最后一张报纸从这条缝的右边推进来 */
const GAP_END = 478;

/** 推到这里，正好盖住整条缝 */
const PAPER_END = 336;

const PAPER_W = 142;

/** 缝里照出来的他：头在哪里、多大 */
const AT_SINK = [407, 770];

const AT_SINK_S = 0.5;

/** 从这一刻起镜头往右甩，到 EV.whip 时画面已经往左滑出去这么远 */
const WHIP_FROM = 1.13;

const WHIP_OUT = 820;

/** 最后一张报纸的左边：越推越快，拍上去以后回弹一下 */
function paperX(abs) {
  const u = phase(abs, EV.paperIn, EV.slap);
  const x = GAP_END - (GAP_END - PAPER_END) * Math.pow(u, 1.7);
  const settle = abs > EV.slap ? -3 * Math.sin(Math.PI * phase(abs, EV.slap, EV.slap + 0.16)) : 0;
  return x + settle;
}

/** 洗手台前的镜头：贴着那条缝慢慢推近，报纸拍上去时震一下，最后越甩越快，甩去走廊 */
function sinkView(abs) {
  const z = 2.72 + 0.16 * easeInOut(phase(abs, 0, EV.whip));
  const pivot = [AT_SINK[0], 790];
  const [hx, hy, hr] = handheld(abs, 3, 11);
  const jolt = abs > EV.slap ? 7 * Math.exp(-(abs - EV.slap) * 16) : 0;
  const [jx, jy] = shake(abs, jolt, 3);
  const u = phase(abs, WHIP_FROM, EV.whip);
  const pan = WHIP_OUT * u * u * u;
  const speed = (3 * WHIP_OUT * u * u) / (EV.whip - WHIP_FROM); // 每秒滑过多少，越快糊得越长
  return {
    z,
    pivot,
    dx: 540 - pivot[0] + hx + jx - pan,
    dy: 905 - pivot[1] + hy + jy,
    rot: hr - 0.03 * u * u,
    blur: speed / 48,
  };
}

/** 镜子里左右是反的：draw 画的东西绕着 x 翻过来 */
function flipped(c, x, draw) {
  c.save();
  c.translate(x, 0);
  c.scale(-1, 1);
  c.translate(-x, 0);
  draw();
  c.restore();
}

/** 洗手台镜子里照出来的：身后昏暗的瓷砖墙，和他的脸。报纸盖过来之前他闭上了眼 */
function sinkReflection(c, abs) {
  const [gx0, gy0, gx1, gy1] = BATH.glass;
  c.fillStyle = vgrad(c, gy0, gy1, [
    [0, "#536570"],
    [1, "#2e3a41"],
  ]);
  c.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  c.strokeStyle = "rgba(30,44,52,0.35)";
  c.lineWidth = 1.6;
  for (let y = gy0 + 30; y < gy1; y += 34) {
    c.beginPath();
    c.moveTo(gx0, y);
    c.lineTo(gx1, y);
    c.stroke();
  }
  for (let x = gx0 + 20; x < gx1; x += 34) {
    c.beginPath();
    c.moveTo(x, gy0);
    c.lineTo(x, gy1);
    c.stroke();
  }
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, gx0 - 10, 800, 200, "rgba(255,160,80,0.22)");
  c.restore();
  const shut = abs > EV.eyesShut;
  const pose = he.mood({
    body: "bust",
    eyes: shut ? "shut" : blinkEyes(abs, 4, "sad"),
    look: [0.05, 0.05],
    brows: "sad",
    mouth: shut ? "bite" : "flat",
    headY: Math.sin(abs * 2.2) * 2 + (shut ? 3 : 0),
    tilt: 0.03,
    arms: "down",
  });
  const [x, y] = AT_SINK;
  he(
    c,
    AT_SINK,
    AT_SINK_S,
    (k) => {
      flipped(k, x, () => {
        drawKid(k, x, y, AT_SINK_S, pose);
        birthmark(k, x, y, AT_SINK_S, pose);
      });
      // 镜子旁边的壁灯从侧面照着他的脸
      k.save();
      k.globalCompositeOperation = "lighter";
      glow(k, 330, 760, 170, "rgba(210,232,255,0.18)");
      k.restore();
    },
    360,
  );
}

/** 洗手台的镜子：玻璃上一道反光，右边先糊好的两张报纸和胶带 */
function sinkMirror(c, abs) {
  const [gx0, gy0, gx1, gy1] = BATH.glass;
  // 报纸还在原处，它盖住的那截镜子就不画；拖开了，露出整面
  const shown = paper.moved() ? gx1 : Math.min(paperX(abs) + 8, gx1);
  c.save();
  c.beginPath();
  c.rect(gx0, gy0, Math.max(0, shown - gx0), gy1 - gy0);
  c.clip();
  through(c, [gx0, gy0, shown, gy1], () => sinkReflection(c, abs));
  const g = c.createLinearGradient(gx0, gy0, gx0 + 240, gy1);
  g.addColorStop(0.3, "rgba(255,255,255,0)");
  g.addColorStop(0.46, "rgba(255,255,255,0.14)");
  g.addColorStop(0.6, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
  c.restore();
  newspaper(c, 462, 602, 284, 192, -0.012, 7300);
  newspaper(c, 458, 772, 288, 186, 0.01, 7310);
  tape(c, 478, 612, 62, 16, -0.62, 7320);
  tape(c, 736, 612, 60, 16, 0.55, 7321);
  tape(c, 600, 786, 130, 17, 0.02, 7322);
  tape(c, 738, 944, 62, 16, -0.5, 7323);
}

/** 他的手推着最后一张报纸过来，拍上去压一下，再缩回画面外 */
function lastPaper(c, abs) {
  const x = paperX(abs);
  const away = smooth(phase(abs, EV.slap + 0.3, EV.slap + 0.66));
  paper(c, [x + PAPER_W / 2, 779], [PAPER_W, 362], (k) => {
    const tilt = 0.012 * (1 - phase(abs, EV.paperIn, EV.slap));
    newspaper(k, x, 598, PAPER_W, 362, tilt, 7330);
    if (away >= 0.999) return;
    const press = 1 - 0.07 * Math.sin(Math.PI * phase(abs, EV.slap, EV.slap + 0.2));
    const palm = [x + 46 + away * 300, 772 + away * 130];
    k.save();
    k.globalAlpha *= 1 - away * away;
    sleeveHand(k, [palm[0] + 330, palm[1] + 200], palm, 30 * press, 7350);
    k.restore();
  });
}

/** 洗手台：最后一条缝被报纸拍上，镜头甩走 */
function atTheSink(ctx, abs) {
  const v = sinkView(abs);
  smear(
    ctx,
    (c) => {
      c.save();
      camera(c, v.pivot[0], v.pivot[1], v.z, v.rot, v.dx, v.dy);
      bathroom(c, abs);
      sinkMirror(c, abs);
      lastPaper(c, abs);
      bathLight(c, abs);
      motes(c, abs, 540, 770, 380, 300, 16, 61, "220,236,255", 0.6, 2.2);
      c.restore();
    },
    v.blur,
    0,
    "whip out",
    12,
  );
}

/** 走廊长镜子里照出来的他：头在哪里、多大 */
const IN_HALL = [430, 846];

const IN_HALL_S = 0.8;

/** 镜头对着长镜子的中间，把它放在画面的 AIM_AT */
const AIM = [430, 1000];

const AIM_AT = [500, 1000];

/** 甩过来的画面从右边这么远的地方滑进来，到这一刻停稳 */
const WHIP_IN = 900;

const ARRIVE = 1.54;

/** 从这一刻起镜头冲进床单，到 EV.face 时全白。片段拉长了，跟着往后挪 */
const RUSH = 2.3;

const later = () => cutAt(EV.face) - EV.face;

/** 走廊里的镜头：甩过来停稳，跟着床单推近，最后冲进去 */
function hallView(abs) {
  const a = phase(abs, EV.whip, ARRIVE);
  const pan = WHIP_IN * Math.pow(1 - a, 3);
  const speed = (3 * WHIP_IN * (1 - a) * (1 - a)) / (ARRIVE - EV.whip);
  const push = easeInOut(phase(abs, EV.sheetUp, RUSH + later()));
  const r = phase(abs - later(), RUSH, EV.face);
  const rush = r * r * r;
  const z = (1 + 0.06 * push) * (1 + 1.6 * rush);
  const [hx, hy, hr] = handheld(abs, 2.5, 17);
  return {
    z,
    dx: AIM_AT[0] - AIM[0] + pan + hx,
    dy: AIM_AT[1] - AIM[1] + hy - 24 * push,
    rot: hr - 0.03 * (1 - a) * (1 - a),
    blur: speed / 48,
    zoom: 0.16 * rush,
  };
}

/** 长镜子里的他：把叠好的床单抱在胸前，看了自己一眼，闭上眼，把床单举起来抖开 */
function liftingSheet(abs) {
  const shut = abs > 1.44;
  const up = easeInOut(phase(abs, 1.46, EV.sheetUp + 0.05));
  const hand = (side) => [side * (96 + 130 * up), 336 - 90 * up];
  // 扔出去以后手里就空了。飞着的床单正挡着他，被拖开才看得见
  const empty = abs >= EV.sheetUp && sheet.moved();
  return {
    body: "full",
    legs: "stand",
    eyes: shut ? "shut" : "sad",
    look: [0, 0.25],
    brows: "sad",
    mouth: shut ? "bite" : "flat",
    turn: 0.1 * smooth(phase(abs, 1.4, 1.5)),
    tilt: -0.03 - 0.04 * up,
    headY: 2 * Math.sin(abs * 2.4) + 6 * up,
    arms: "custom",
    handL: hand(-1),
    handR: hand(1),
    shapeL: empty ? "open" : "hold",
    shapeR: empty ? "open" : "hold",
    // 抱着时手肘朝外，举起来以后朝下
    bendL: up > 0.5 ? 1 : -1,
    bendR: up > 0.5 ? -1 : 1,
    // 两手之间的床单，越举抖得越开
    grip: empty
      ? null
      : (c) => {
          const cy = 340 - 16 * up,
            rx = 120 + 150 * up,
            ry = 66 + 92 * up;
          const pts = [
            [-rx, 6],
            [-rx * 0.6, -ry],
            [0, -ry * 0.8],
            [rx * 0.6, -ry],
            [rx, 6],
            [rx * 0.55, ry],
            [-rx * 0.5, ry * 0.9],
          ];
          shaded(
            c,
            () =>
              blob(
                c,
                pts.map(([x, y]) => [x, cy + y]),
                7750,
                3,
              ),
            "#efebe4",
            () => {
              inkLine(
                c,
                [
                  [-rx * 0.5, cy - ry * 0.3],
                  [0, cy + ry * 0.1],
                  [rx * 0.5, cy - ry * 0.2],
                ],
                7751,
                6,
                "rgba(120,130,160,0.35)",
              );
              inkLine(
                c,
                [
                  [-rx * 0.6, cy + ry * 0.4],
                  [rx * 0.4, cy + ry * 0.5],
                ],
                7752,
                6,
                "rgba(120,130,160,0.3)",
              );
            },
            INK,
            4,
          );
        },
  };
}

/** 长镜子里照出来的：对面昏暗的走廊，他的房门开着一条缝，透出暖光；还有他 */
function hallReflection(c, abs) {
  const { x0, x1, foot } = HALL.mirror;
  c.fillStyle = vgrad(c, 380, foot, [
    [0, "#30384c"],
    [0.75, "#283043"],
    [1, "#2a211f"],
  ]);
  c.fillRect(x0, 380, x1 - x0, foot - 380);
  c.fillStyle = "#2b211d";
  c.fillRect(x0, 1400, x1 - x0, foot - 1400);
  inkLine(
    c,
    [
      [x0, 1400],
      [x1, 1400],
    ],
    7740,
    3,
    "rgba(8,8,14,0.6)",
    0.3,
  );
  rbox(c, 516, 770, 104, 630, 3, 7741, 0.4);
  paint(c, "#1c1f2b", "rgba(8,8,14,0.8)", 3);
  c.fillStyle = vgrad(c, 770, 1400, [
    [0, "rgba(255,206,140,0.9)"],
    [1, "rgba(255,170,100,0.7)"],
  ]);
  c.fillRect(604, 774, 12, 622);
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, 610, 1080, 240, "rgba(255,170,100,0.2)");
  glow(c, 640, 1400, 160, "rgba(255,170,100,0.18)");
  glow(c, x0 + 30, 640, 260, "rgba(255,170,90,0.2)");
  c.restore();
  const pose = he.mood(liftingSheet(abs));
  const [x, y] = IN_HALL;
  he(
    c,
    IN_HALL,
    IN_HALL_S,
    (k) => {
      const drawHim = (f) =>
        flipped(f, x, () => {
          drawKid(f, x, y, IN_HALL_S, pose);
          birthmark(f, x, y, IN_HALL_S, pose);
        });
      drawHim(k);
      const mask = figureMask(k, drawHim, "in the mirror");
      const wash = (from, near, far) => (f) => {
        const g = f.createLinearGradient(x + from, 0, x + 260, 0);
        g.addColorStop(0, near);
        g.addColorStop(1, far);
        f.fillStyle = g;
        f.fillRect(-500, -500, W + 1000, H + 1000);
      };
      // 左边是暖的灯，右边是冷的月光
      onFigure(k, mask, wash(-260, "rgba(255,170,100,0.28)", "rgba(255,170,100,0)"), "screen");
      onFigure(k, mask, wash(-200, "rgba(14,18,40,0.05)", "rgba(14,18,40,0.34)"));
      rimLight(k, mask, 1, -0.3, 4, "rgb(190,215,255)", 0.45, "lighter", 5);
    },
    850,
  );
  // 镜子里的比外面暗一点，上面再盖一层玻璃的反光
  c.fillStyle = "rgba(12,16,32,0.16)";
  c.fillRect(x0, 380, x1 - x0, foot - 380);
  const g = c.createLinearGradient(x0, 500, x1, 1100);
  g.addColorStop(0.18, "rgba(255,255,255,0)");
  g.addColorStop(0.3, "rgba(255,255,255,0.1)");
  g.addColorStop(0.4, "rgba(255,255,255,0)");
  g.addColorStop(0.62, "rgba(255,255,255,0)");
  g.addColorStop(0.68, "rgba(255,255,255,0.07)");
  g.addColorStop(0.74, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(x0, 380, x1 - x0, foot - 380);
}

/**
 * 床单飞过去的几个时刻：[什么时候, 布的形状, 虚多少]。从镜头跟前虚着飞起来，在灯下展开，落在镜子上。
 * 形状里的数：左上、右上、右下、左下四个角的 x、y，上边拱多高、拱得多方，两侧鼓多少，下摆飘多少。
 */
const SHEET_KEYS = [
  [EV.sheetUp, [-330, 2080, 1300, 2050, 1380, 2900, -400, 2900, -50, 0.33, 0, 40], 24],
  [EV.sheetUp + 0.13, [-170, 600, 1150, 540, 1260, 2300, -260, 2350, -170, 0.33, 50, 70], 14],
  [EV.sheetMid, [30, 440, 900, 300, 850, 1340, 70, 1500, -70, 0.33, -50, 80], 5],
  [EV.sheetMid + 0.13, [160, 520, 720, 520, 740, 1520, 120, 1600, -150, 0.2, -16, 46], 1.2],
  [EV.sheetLand, SHEET_ON_MIRROR, 0],
];

/** 这一刻床单是什么形状、虚多少；还没扔出来就没有 */
function sheetAt(abs) {
  const K = SHEET_KEYS;
  if (abs < K[0][0]) return null;
  const last = K.length - 1;
  if (abs >= K[last][0]) {
    // 落下以后，两侧和下摆还荡几下
    const t = abs - EV.sheetLand;
    const e = Math.exp(-t * 5) * (1 - Math.exp(-t * 30));
    const q = SHEET_ON_MIRROR.slice();
    q[10] += 20 * e * Math.sin(t * 16);
    q[11] += 26 * e;
    return { q, blur: 0 };
  }
  let i = 0;
  while (abs >= K[i + 1][0]) i++;
  let f = (abs - K[i][0]) / (K[i + 1][0] - K[i][0]);
  if (i === last - 1) f = easeOut(f);
  // 顺着几个时刻连成一条曲线，中间不停顿
  const P = (j) => K[Math.max(0, Math.min(last, j))];
  const cr = (p0, p1, p2, p3) =>
    0.5 *
    (2 * p1 +
      (-p0 + p2) * f +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f +
      (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  const q = P(i)[1].map((_, n) => cr(P(i - 1)[1][n], P(i)[1][n], P(i + 1)[1][n], P(i + 2)[1][n]));
  return { q, blur: Math.max(0, cr(P(i - 1)[2], P(i)[2], P(i + 1)[2], P(i + 2)[2])) };
}

/** 扔出去的床单 */
function flyingSheet(c, abs) {
  const now = sheetAt(abs);
  if (!now) return;
  const [ax, ay, bx, by, cx, cy, dx, dy, arch] = now.q;
  const left = Math.min(ax, dx),
    right = Math.max(bx, cx),
    top = Math.min(ay, by, (ay + by) / 2 + arch),
    bottom = Math.max(cy, dy);
  sheet(c, [(left + right) / 2, (top + bottom) / 2], [right - left, bottom - top], (k) => {
    if (now.blur > 0.6) blurred(k, now.blur, (s) => clothSheet(s, now.q, abs), "sheet blur");
    else clothSheet(k, now.q, abs);
  });
}

/** 走廊：他把床单扔上最后一面长镜子，镜头冲进白布里 */
function inTheHall(ctx, abs) {
  const v = hallView(abs);
  // 刚扔出来时床单离镜头最近，盖在盆栽前面
  const near = abs < EV.sheetUp + 0.2;
  const draw = (c) => {
    c.save();
    camera(c, AIM[0], AIM[1], v.z, v.rot, v.dx, v.dy);
    hallRoom(c, abs);
    hallMirrorShadow(c);
    c.save();
    hallGlass(c);
    c.clip();
    // 床单盖住了的地方，点不到镜子里的他
    const { x0, x1, foot } = HALL.mirror;
    const cloth = sheet.moved() ? null : sheetAt(abs);
    const bottom = cloth ? (cloth.q[1] + cloth.q[3]) / 2 + cloth.q[8] : foot;
    through(c, [x0, 380, x1, Math.min(bottom, foot)], () => hallReflection(c, abs));
    c.restore();
    hallMirrorFrame(c);
    if (!near) flyingSheet(c, abs);
    hallLight(c, abs);
    motes(c, abs, 700, 1560, 330, 380, 22, 81, "200,222,255", 0.75, 2.4);
    motes(c, abs, 170, 700, 260, 320, 14, 83, "255,222,170", 0.8, 2.4);
    if (abs > EV.sheetLand)
      motes(
        c,
        abs,
        430,
        1560,
        340,
        110,
        20,
        85,
        "255,236,210",
        1.3 * Math.exp(-(abs - EV.sheetLand) * 2.5),
        2.6,
      );
    c.restore();
    // 镜头边上的盆栽虚着，挪得比墙多
    c.save();
    camera(c, AIM[0], AIM[1], Math.pow(v.z, 1.35), v.rot, v.dx * 1.35, v.dy);
    blurred(c, 9, (k) => hallPlant(k, abs), "hallPlant");
    c.restore();
    if (near) {
      c.save();
      camera(c, AIM[0], AIM[1], v.z, v.rot, v.dx, v.dy);
      flyingSheet(c, abs);
      c.restore();
    }
  };
  if (v.blur > 2) smear(ctx, draw, v.blur, 0, "whip in", 12);
  else zoomBlur(ctx, draw, AIM[0] + v.dx, AIM[1] + v.dy, v.zoom, "rush");
  flash(ctx, 0.94 * smooth(phase(abs - later(), 2.4, EV.face)), "#fff7ec");
}

stage(0, (ctx, abs) => {
  if (abs < EV.whip) {
    atTheSink(ctx, abs);
    bloom(ctx, 0.24, 24, 2.6);
  } else {
    inTheHall(ctx, abs);
    bloom(ctx, 0.32, 26, 2.3);
  }
  vignette(ctx, 0.42);
});
