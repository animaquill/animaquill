// 教室里阿杰话说到一半捂住嘴，全班笑起来。他以为大家在笑他，周围的人越围越近，他哭了。
import { classmate } from "../../code/classmate.js";
import {
  blurred,
  camera,
  easeIn,
  easeOut,
  figureMask,
  fillBg,
  fit,
  H,
  handheld,
  lightShaft,
  measure,
  oldFilm,
  onFigure,
  onScreen,
  shake,
  text,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { atDesk, classLaughs } from "../../code/laugh.js";
import { phase, smooth } from "../../code/math.js";
import { CAST, drawPerson, laughter } from "../../code/people.js";
import { classroom, schoolDesk } from "../../code/school.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { NAME } from "../../code/story.js";
import { EV } from "../../code/timing.js";

/** 教室里能挪的人和东西，用法见 classLaughs；longHair 和 laughsAbove 只在大家围过来的时候出现 */
const cast = {
  he: person("he", "他", { wears: "hood" }),
  jie: classmate("jie", NAME.jie),
  liu: classmate("liu", NAME.liu),
  bob: classmate("bob", "短头发的同学"),
  cap: classmate("cap", "戴帽子的同学"),
  longHair: classmate("longHair", "长头发的同学"),
  jiePhone: actor("jiePhone", `${NAME.jie}的手机`),
  bubble: actor("bubble", "说到一半的蛋糕气泡"),
  laughsLeft: actor("laughsLeft", "左边的笑声", {}, { sparse: true }),
  laughsRight: actor("laughsRight", "右边的笑声", {}, { sparse: true }),
  laughsAbove: actor("laughsAbove", "头顶的笑声", {}, { sparse: true }),
};

/** 画面黑了以后剩下的那个字 */
const lastLaugh = actor("lastLaugh", "黑屏上的大字");

/**
 * 他心里的样子：这四个人从画面边上围过来。x 从 from 到 to，头在 y，大小是 s；side 是在他左边（-1）还是右边（1）；
 * pull 是后来还往他靠多少；point 是指着他的手伸到哪里，没有就是笑弯了腰。
 */
const CROWD = [
  {
    who: "liu",
    look: CAST.a,
    from: -160,
    to: 170,
    y: 560,
    s: 0.8,
    side: -1,
    pull: 0.2,
    point: 200,
  },
  {
    who: "longHair",
    look: CAST.b,
    from: 1240,
    to: 910,
    y: 560,
    s: 0.8,
    side: 1,
    pull: 0.2,
    point: -200,
  },
  { who: "cap", look: CAST.c, from: -220, to: 90, y: 1000, s: 1.15, side: -1, pull: 0.1 },
  { who: "bob", look: CAST.e, from: 1300, to: 990, y: 1000, s: 1.15, side: 1, pull: 0.1 },
];

/** 他的头在哪里 */
const HIM_AT = [540, 820];

/** 他有多大 */
const HIM_S = 1.25;

/** 围过来的同学里第 i 个，越靠近越暗成黑影，close 是围拢了几成 */
function crowding(c, abs, i, close) {
  const { who, look, from, to, y: high, s: size, side, pull, point } = CROWD[i];
  const come = easeOut(phase(abs, EV.close + i * 0.08, EV.close + 0.4 + i * 0.08));
  const x = from + (to - from) * come + (540 - to) * pull * close,
    y = high + 50 * close * (high > 800 ? -1 : 1) - Math.abs(Math.sin(abs * 11 + i * 1.3)) * 12,
    s = size * (1 + 0.3 * close);
  const rock = Math.sin(abs * 21 + i * 2) * 0.07;
  let pose = { ...look, body: "full", turn: -0.55 * side };
  if (point) {
    const finger = [point, 20 + Math.sin(abs * 13 + i) * 12];
    const left = side < 0;
    pose = {
      ...pose,
      tilt: -0.1 * side + rock,
      handL: left ? [-40, 280] : finger,
      shapeL: left ? "fist" : "open",
      handR: left ? finger : [40, 280],
      shapeR: left ? "open" : "fist",
    };
  } else pose = { ...pose, tilt: 0.12 * side + rock, arms: "laugh" };
  pose = cast[who].mood(pose);
  cast[who](
    c,
    [x, y],
    s,
    (k) => {
      const draw = (b) => drawPerson(b, x, y, s, pose);
      draw(k);
      onFigure(k, figureMask(k, draw, "crowd"), (b) => {
        b.fillStyle = `rgba(10,12,26,${(0.15 + 0.4 * close).toFixed(3)})`;
        b.fillRect(-400, -400, W + 800, H + 800);
      });
    },
    // 框连他指过来的手一起套住
    point ? [Math.min(-200, point - 100), -124, Math.max(200, point + 100), 720] : 720,
  );
}

/** 他感觉到的：大家从四面围过来指着他笑，教室暗下去，只剩头顶一束冷光照着他，他哭了 */
function closingIn(c, abs) {
  const close = easeIn(phase(abs, EV.close + 0.3, 16.45));
  const slam = easeIn(phase(abs, 15.95, 16.55));
  const [sx, sy] = shake(abs, slam * 14 + close * 3);
  const [hx, hy, hr] = handheld(abs, 7, 7);
  c.save();
  // 越围越近，画面也跟着歪；最后猛地冲到他脸上
  camera(
    c,
    540,
    820,
    1.0 + 0.14 * close + slam * 0.8,
    hr * (1 - slam) + 0.05 * close,
    sx + hx,
    sy + hy,
  );
  blurred(
    c,
    onScreen(c, 3),
    (b) => {
      b.save();
      camera(b, 540, 700, 1.3);
      classroom(b, abs);
      b.restore();
    },
    "bg",
  );
  // 四周的黑和头顶的光跟着他走
  const [lightX, lightY] = carried(c, cast.he, HIM_AT, HIM_AT);
  const dark = c.createRadialGradient(lightX, lightY, 180, lightX, lightY, 880);
  dark.addColorStop(0, "rgba(8,10,22,0)");
  dark.addColorStop(1, `rgba(8,10,22,${(0.3 + 0.55 * close).toFixed(2)})`);
  c.fillStyle = dark;
  c.fillRect(-200, -200, W + 400, H + 400);
  lightShaft(
    c,
    [
      [lightX - 90, -200],
      [lightX + 90, -200],
      [lightX + 260, 1300],
      [lightX - 260, 1300],
    ],
    lightX,
    -200,
    lightX,
    1500,
    "205,218,255",
    0.07 + 0.12 * close,
    30,
    "shaft",
  );
  crowding(c, abs, 0, close);
  crowding(c, abs, 1, close);
  // 课桌挡着他，只画上半身；被挪开了，连腿一起画
  const at = [HIM_AT[0], HIM_AT[1] + 10 * close];
  const pose = cast.he.mood({
    body: cast.he.moved() ? "full" : "bust",
    hood: true,
    arms: "down",
    eyes: abs > 15.55 ? "teary" : "sad",
    brows: "sad",
    look: abs > 15.5 ? [0, 0.7] : [Math.sin(abs * 3.1) * 0.6, 0.1],
    mouth: abs > 15.55 ? "wobble" : "frown",
    tears: smooth(phase(abs, 15.6, 16.2)) * 0.6,
    headY: 8 * close,
  });
  atDesk(
    cast.he,
    () => cast.he(c, at, HIM_S, (k) => drawKid(k, at[0], at[1], HIM_S, pose), 336, 850),
    () => schoolDesk(c, 540, 1240, 720),
  );
  crowding(c, abs, 2, close);
  crowding(c, abs, 3, close);
  // 笑声从两边和头顶围着他，不盖住他的脸
  const t = 0.4 + phase(abs, EV.close, 15.6) + close;
  const more = Math.floor(close * 3);
  laughter(c, cast.laughsLeft, [220 + 60 * close, 640], 170, t, 78, 4 + more);
  laughter(c, cast.laughsRight, [860 - 60 * close, 640], 170, t - 0.1, 83, 4 + more);
  laughter(c, cast.laughsAbove, [540, 330], 200, t - 0.3, 88, 2 + more);
  c.restore();
}

/** 从这一刻起画面全黑 */
const BLACK = 16.55;

/** 黑屏上的大字从这一刻起越变越大，慢慢淡掉 */
const LAST = 16.62;

/** 画面黑了，只剩一个大大的字 */
function blackout(ctx, abs) {
  fillBg(ctx, "#000");
  const words = aq.param("last");
  if (abs <= LAST || !words) return;
  const since = abs - LAST;
  const size = fit(ctx, words, 420 + since * 600, W - 80);
  const wide = measure(ctx, words, size);
  lastLaugh(ctx, [540, 820], [wide + 40, size * 1.1], (c) =>
    text(c, words, 540, 820, { size, fill: "#fff", alpha: 0.9 - Math.min(1, since * 2) * 0.6 }),
  );
}

stage(EV.laugh, (ctx, abs) => {
  if (abs >= BLACK) blackout(ctx, abs);
  else
    oldFilm(ctx, abs, (c) => {
      if (abs < EV.close) classLaughs(c, abs, cast);
      else closingIn(c, abs);
    });
});
