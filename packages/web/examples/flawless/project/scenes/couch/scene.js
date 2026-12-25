// 他在沙发上翻来覆去一整夜，直到闹钟响。
import {
  backOut,
  blob,
  bloom,
  camera,
  easeInOut,
  easeOut,
  figureMask,
  fitLines,
  glow,
  H,
  handheld,
  inkLine,
  measure,
  motes,
  onFigure,
  oval,
  paint,
  rimLight,
  ROW,
  shaded,
  shake,
  text,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { coffeeTable, livingLight, livingRoom } from "../../code/living.js";
import { FONT, HIM, INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { phoneBack } from "../../code/phoneui.js";
import { actor, person, stage } from "../../code/stage.js";
import { birthmark } from "../../code/story.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");
const gasp = actor("gasp", "吓一跳的记号");
const ring = actor("ring", "闹铃声");

/** 他坐在沙发上：头在哪里、多大 */
const SIT = [520, 852];

const SIT_S = 0.62;

/** 他躺着时，头在枕头的哪里 */
const LIE = [298, 1040];

/** 躺着时盖住他的毯子：中间在哪里，连他露在外面的头一起，框的四边离中间多远 */
const LUMP = { at: [519, 1046], box: [-345, -120, 340, 95] };

/** 他手里的手机，背对着我们，两只手捧着 */
function phoneGrip(c) {
  phoneBack(c, 0, 332, 122, 236, 0.03);
  for (const sd of [-1, 1]) {
    shaded(
      c,
      () => oval(c, sd * 60, 354, 30, 28, 8950 + sd, 0.8),
      HIM.skin,
      () => {
        oval(c, sd * 60 + 13, 368, 24, 20, 8952 + sd, 0.6);
        paint(c, "rgba(196,150,96,0.38)", null);
      },
      INK,
      5,
    );
  }
}

/** 他身上的条纹毯子。kick 是脚蹬得多厉害；head 为真时盖到下巴，脸露在枕头上，否则连头蒙住 */
function blanket(ctx, abs, kick, head) {
  const k = Math.abs(Math.sin(abs * 15)) * kick,
    k2 = Math.abs(Math.sin(abs * 15 + 1.7)) * kick;
  const feet = [
    [420, 1006],
    [490, 1018],
    [570, 1014],
    [640, 1022],
    [698, 1030 - 24 * k],
    [744, 1018 - 30 * k2],
    [792, 1044 - 12 * k],
    [816, 1114],
  ];
  const pts = head
    ? [[362, 1114], [356, 1046], [380, 998], ...feet]
    : [[222, 1114], [230, 1058], [258, 996], [324, 978], ...feet];
  shaded(
    ctx,
    () => blob(ctx, pts, 8901, 2),
    "#e9dfcc",
    () => {
      for (let i = 0; i < 7; i++)
        inkLine(
          ctx,
          [
            [262 + i * 86, 980],
            [250 + i * 86, 1120],
          ],
          8902 + i,
          10,
          "rgba(110,140,190,0.5)",
        );
      const g = ctx.createLinearGradient(0, 990, 0, 1118);
      g.addColorStop(0, "rgba(255,255,255,0.12)");
      g.addColorStop(1, "rgba(60,50,40,0.35)");
      ctx.fillStyle = g;
      ctx.fillRect(200, 960, 640, 170);
    },
    INK,
    5,
  );
}

/** 早上坐起来，毯子还披在肩上 */
function blanketShawl(ctx) {
  shaded(
    ctx,
    () =>
      blob(
        ctx,
        [
          [392, 960],
          [450, 940],
          [520, 952],
          [590, 940],
          [648, 960],
          [676, 1040],
          [690, 1114],
          [350, 1114],
          [364, 1040],
        ],
        8920,
        2,
      ),
    "#e9dfcc",
    () => {
      for (let i = 0; i < 5; i++)
        inkLine(
          ctx,
          [
            [386 + i * 70, 960],
            [372 + i * 74, 1116],
          ],
          8921 + i,
          10,
          "rgba(110,140,190,0.5)",
        );
    },
    INK,
    5,
  );
}

/** 盯着她的回信，吓了一跳 */
function staring(abs) {
  const pose = he.mood({
    body: "full",
    legs: "sit",
    arms: "phone",
    shapeL: "hidden",
    shapeR: "hidden",
    eyes: "wide",
    brows: "up",
    mouth: "o",
    look: [0, 0.75],
    grip: phoneGrip,
    headY: -6 * backOut(phase(abs, EV.couch + 0.05, EV.couch + 0.25)),
  });
  return (c) => {
    drawKid(c, SIT[0], SIT[1], SIT_S, pose);
    birthmark(c, SIT[0], SIT[1], SIT_S, pose);
  };
}

/** 一夜过去，他躺着，睁着眼；闹钟一响，吓得弹了一下 */
function lying(abs) {
  const jolt = abs >= EV.alarm ? backOut(phase(abs, EV.alarm, EV.alarm + 0.12)) : 0;
  const pose = he.mood({
    body: "head",
    eyes: jolt > 0 ? "wide" : "tired",
    brows: jolt > 0 ? "up" : "flat",
    mouth: jolt > 0 ? "o" : "flat",
    look: [0, 0],
  });
  return (c) => {
    c.save();
    c.translate(LIE[0], LIE[1] - 14 * jolt);
    c.rotate(-Math.PI / 2 + 0.25 * jolt);
    drawKid(c, 0, 0, SIT_S, pose);
    birthmark(c, 0, 0, SIT_S, pose);
    c.restore();
    blanket(c, abs, 0, true);
  };
}

/** 坐起来，一夜没睡 */
function sittingUp() {
  const pose = he.mood({
    body: "full",
    legs: "sit",
    arms: "pockets",
    eyes: "tired",
    brows: "sad",
    mouth: "flat",
    look: [0.2, 0.3],
    tilt: 0.08,
    headY: 10,
  });
  return (c) => {
    drawKid(c, SIT[0], SIT[1], SIT_S, pose);
    birthmark(c, SIT[0], SIT[1], SIT_S, pose);
    blanketShawl(c);
  };
}

/** 这一刻他在演什么 */
function acting(abs) {
  if (abs < EV.dive) return staring(abs);
  if (abs < EV.night2) {
    const kick = smooth(phase(abs, EV.dive + 0.1, EV.dive + 0.2));
    return (c) => blanket(c, abs, kick, false);
  }
  return abs < EV.sitUp ? lying(abs) : sittingUp();
}

/** 画跟着他的东西。坐着时框套着他，连茶几下面露出来的脚；坐起来以后披着毯子，宽一些；躺着时套着毯子 */
function withHim(ctx, abs, draw) {
  if (abs < EV.dive) he(ctx, SIT, SIT_S, draw, 740);
  else if (abs >= EV.sitUp) he(ctx, SIT, SIT_S, draw, [-318, -200, 318, 740]);
  else he(ctx, LUMP.at, 1, draw, LUMP.box);
}

/** 他，和灯、窗照在他身上的光。桌子后面的腿照不到 */
function him(ctx, abs, day) {
  const figure = acting(abs);
  withHim(ctx, abs, (k) => {
    figure(k);
    const mask = figureMask(k, figure, "him");
    const tableCut = (c) => c.fillRect(150, 1160, 740, 300);
    onFigure(k, mask, (c) => {
      c.fillStyle = `rgba(14,16,40,${(0.3 * (1 - day)).toFixed(3)})`;
      c.fillRect(-500, -500, W + 1000, H + 1000);
    });
    const lamp = 0.35 * (1 - 0.5 * day);
    rimLight(k, mask, -1, -0.3, 5, "rgb(255,198,140)", lamp, "lighter", 6, tableCut);
    const sky = day > 0.5 ? "rgb(255,220,190)" : "rgb(180,205,255)";
    rimLight(k, mask, 1, -0.4, 5, sky, 0.35, "lighter", 6, tableCut);
  });
}

/** 他头边的记号多大；写长了最多多宽、多高，左边到哪里为止：再往左就是墙上的圆镜子 */
const GASP_SIZE = 110;

const GASP_ROOM = [500, 300];

const GASP_LEFT = 530;

/** 他头边蹦出来的「!?」。跟着他走，也能单独拖。写长了往右、往上长，不压到镜子和他的头 */
function startled(ctx, abs) {
  const words = aq.param("gasp");
  const k = backOut(phase(abs, EV.couch + 0.08, EV.couch + 0.26));
  if (k <= 0 || !words.trim()) return;
  const { size, rows } = fitLines(ctx, words, GASP_SIZE, GASP_ROOM, FONT.marker);
  const wide = Math.max(...rows.map((row) => measure(ctx, row, size, FONT.marker)));
  const more = (rows.length - 1) * ROW * size; // 比一行多出来的高
  const x = Math.max(650, GASP_LEFT + wide / 2),
    y = 560 - more / 2;
  withHim(ctx, abs, (h) =>
    gasp(h, [x, y], [wide + 40, more + size * 1.3], (c) => {
      c.save();
      c.translate(x, y);
      c.rotate(0.14 * Math.min(1, 200 / wide));
      c.scale(k, k);
      rows.forEach((row, i) =>
        text(c, row, 0, i * ROW * size - more / 2, {
          size,
          font: FONT.marker,
          fill: "#ffd166",
          stroke: INK,
          lw: Math.min(14, size * 0.16),
        }),
      );
      c.restore();
    }),
  );
}

/** 一头扎进毯子时的速度线 */
function diveLines(ctx, abs) {
  const p = phase(abs, EV.dive, EV.dive + 0.25);
  withHim(ctx, abs, (c) => {
    c.save();
    c.globalAlpha = 1 - p;
    for (let i = 0; i < 7; i++)
      inkLine(
        c,
        [
          [180 + i * 40, 760 - i * 22 + p * 60],
          [260 + i * 46, 900 - i * 10 + p * 60],
        ],
        8930 + i,
        5,
        "#fff",
      );
    c.restore();
  });
}

/** 一声铃写长了最多多宽、多高 */
const BELL_ROOM = [440, 180];

/** 闹钟上面抖着的两声铃 */
function ringing(ctx, abs) {
  const words = aq.param("bell");
  if (!words.trim()) return;
  const p = (abs - EV.alarm) * 6;
  const { size, rows } = fitLines(ctx, words, 60, BELL_ROOM);
  const wide = Math.max(...rows.map((row) => measure(ctx, row, size)));
  const more = (rows.length - 1) * ROW * size; // 比一行多出来的高
  // 写长了往左边、往上面长；歪得少一点、抖得轻一点，两声上下错开，互相碰不到
  const calm = Math.min(1, 110 / wide);
  const lean = 0.25 * calm;
  const step = wide > 110 || more ? more + size * 1.2 + 40 : 40;
  const y = 960 - more / 2;
  ring(
    ctx,
    [1070 - Math.max(220, wide + 20) / 2, y - step / 2],
    [Math.max(220, wide + 20), 100 + more + step],
    (c) => {
      for (let i = 0; i < 2; i++) {
        c.save();
        const x = Math.min(900 + i * 120, 1060 - wide / 2);
        c.translate(x + Math.sin(p + i) * 6, y - i * step);
        c.rotate((i ? lean : -lean) + Math.sin(abs * 40 + i) * 0.1 * calm);
        rows.forEach((row, j) =>
          text(c, row, 0, j * ROW * size - more / 2, {
            size,
            font: FONT.cn,
            fill: "#fff",
            stroke: INK,
            lw: size / 6,
          }),
        );
        c.restore();
      }
    },
  );
}

/** 客厅里从半夜到天亮：钟走，窗外变亮，他翻来覆去 */
function night(ctx, abs) {
  const day = smooth(phase(abs, EV.night2, EV.alarm));
  const alarm = abs >= EV.alarm ? 1 : 0;
  const clock = 23.85 + (30.5 - 23.85) * easeInOut(phase(abs, EV.night2, EV.alarm));
  const locked = abs >= EV.night2 && abs < EV.alarm; // 时间飞快过去的那一段，镜头不动
  const z =
    1.12 +
    0.05 * easeInOut(phase(abs, EV.couch, EV.night2)) +
    (abs >= EV.alarm ? 0.06 * easeOut(phase(abs, EV.alarm, EV.mirror)) : 0);
  const [hx, hy, hr] = locked ? [0, 0, 0] : handheld(abs, 3, 53);
  const [jx, jy] = shake(
    abs,
    abs >= EV.dive && abs < EV.dive + 0.2 ? 7 * (1 - phase(abs, EV.dive, EV.dive + 0.2)) : 0,
    9,
  );
  ctx.save();
  camera(ctx, 600, 1000, z, hr, -60 + hx + jx, -20 + hy + jy);
  livingRoom(ctx, abs, { clock, day, ring: alarm });
  him(ctx, abs, day);
  coffeeTable(ctx);
  if (abs < EV.dive) {
    // 手机屏幕照在他脸上的冷光
    withHim(ctx, abs, (c) => {
      c.save();
      c.globalCompositeOperation = "lighter";
      glow(c, SIT[0], SIT[1] + 120, 170, "rgba(150,185,255,0.22)");
      c.restore();
    });
  }
  livingLight(ctx, abs, day);
  motes(
    ctx,
    abs,
    820,
    760,
    300,
    360,
    14,
    91,
    day > 0.5 ? "255,226,190" : "190,210,255",
    0.5 + 0.4 * day,
    2.2,
  );
  ctx.restore();
  // 漫画记号不跟着镜头推拉
  if (abs < EV.dive) startled(ctx, abs);
  else if (abs < EV.dive + 0.25) diveLines(ctx, abs);
  if (abs >= EV.alarm && abs < EV.mirror) ringing(ctx, abs);
}

stage(EV.couch, (ctx, abs) => {
  night(ctx, abs);
  bloom(ctx, 0.22, 24, 2.6);
  vignette(ctx, 0.36);
});
