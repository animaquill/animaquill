// 他冲出楼门，一块蛋糕迎面砸在脸上，他愣了一下，笑了。大家围着他唱歌，他一口气吹灭了 17 岁的蜡烛。
import { bigCake, birthdayBanner, confetti } from "../../code/birthday-things.js";
import { classmate, HANDS_UP } from "../../code/classmate.js";
import {
  blob,
  bloom,
  blurred,
  camera,
  easeIn,
  easeInOut,
  easeOut,
  figureMask,
  flash,
  glow,
  handheld,
  hash,
  inkLine,
  lightShaft,
  oval,
  paint,
  poly,
  rimLight,
  shaded,
  shake,
} from "../../code/draw.js";
import { buildingEntrance } from "../../code/entrance.js";
import { drawKid } from "../../code/kid.js";
import { INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { CAST, drawPerson, laughter } from "../../code/people.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { BANNER, NAME } from "../../code/story.js";
import { EV, idle, pulse } from "../../code/timing.js";

const he = person("he", "他", { wears: "hat" });
const jie = classmate("jie", NAME.jie);
const yu = classmate("yu", NAME.yu);
const monitor = classmate("monitor", NAME.monitor);
const liu = classmate("liu", NAME.liu);
const bun = classmate("bun", "扎丸子头的同学");
const bob = classmate("bob", "短头发的同学");
const plate = actor("plate", "砸过来的蛋糕", {}, { round: true });
const cake = actor("cake", "生日蛋糕", {}, { round: true });
const table = actor("table", "放蛋糕的桌子");
const banner = actor("banner", "横幅");
const lights = actor("lights", "门上的彩灯");
const laughsLeft = actor("laughsLeft", "左边的笑声", {}, { sparse: true });
const laughsRight = actor("laughsRight", "右边的笑声", {}, { sparse: true });
const laughsAbove = actor("laughsAbove", "头顶的笑声", {}, { sparse: true });

/** 一块切下来的蛋糕，放在纸盘上，盘子在 x, y。whole 是 false 时只有空盘子 */
function cakeSlice(c, x, y, whole) {
  c.save();
  c.translate(x, y);
  blob(
    c,
    [
      [-90, -10],
      [90, -10],
      [80, 16],
      [-80, 16],
    ],
    741,
    1,
  );
  paint(c, "#fff", INK, 5);
  if (whole) {
    shaded(
      c,
      () =>
        poly(
          c,
          [
            [-66, -10],
            [-50, -96],
            [62, -96],
            [70, -10],
          ],
          742,
          1,
        ),
      "#fff6f0",
      () => {
        c.fillStyle = "#ff9cc3";
        c.fillRect(-70, -100, 150, 24);
        c.fillStyle = "rgba(255,156,195,0.85)";
        for (const dx of [-40, -6, 30]) c.fillRect(dx, -78, 14, 18 + (dx % 3) * 4);
      },
      INK,
      5,
    );
    blob(
      c,
      [
        [-6, -118],
        [18, -118],
        [12, -98],
        [6, -92],
        [0, -98],
      ],
      743,
      0.6,
    );
    paint(c, "#e8343c", INK, 3);
  }
  c.restore();
}

/** 画一个人，再给他朝着楼门的一边勾一道暖光。ux, uy 指向门，a 是光多亮 */
function lit(c, draw, ux, uy, a) {
  draw(c);
  rimLight(c, figureMask(c, draw, "lit"), ux, uy, 6, "rgb(255,222,165)", a, "lighter", 6);
}

/** 从 x 看过去，楼门在哪个方向。门在正中间，大家的身后 */
const towardDoor = (x) => [Math.max(-0.8, Math.min(0.8, (540 - x) / 420)), -0.75];

/** 楼门里涌出来的暖光，一道一道朝我们散开。open 是门开了几成，run 是他跑到了几成 */
function doorLight(ctx, abs, open, run) {
  const door = [540, 820];
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 2 + (-1.05 + i * 0.42) + Math.sin(idle(abs) * 1.3 + i) * 0.03;
    const near = 0.05,
      far = 0.12 + 0.04 * hash(i * 3.3),
      length = 1500;
    const at = (angle, d) => [door[0] + Math.cos(angle) * d, door[1] + Math.sin(angle) * d];
    lightShaft(
      ctx,
      [at(a - near, 80), at(a + near, 80), at(a + far, length), at(a - far, length)],
      ...door,
      ...at(a, length * 0.8),
      "255,226,170",
      0.16 * open * (1 - 0.5 * run),
      18,
      "shaft",
    );
  }
}

/** 往两边甩开的两扇门 */
function doorLeaves(ctx, open) {
  for (const side of [-1, 1]) {
    const w = 190 * (1 - 0.82 * open);
    const x = side < 0 ? 350 : 730 - w;
    poly(
      ctx,
      [
        [x, 430],
        [x + w, 430 + side * 10 * open],
        [x + w, 1090 - side * 10 * open],
        [x, 1090],
      ],
      1990 + side,
      1,
    );
    paint(ctx, "#7d5a3a", INK, 5);
  }
}

/** 门边等着他的两个人：是谁、长相、头在哪里 */
const WAITING = [
  [monitor, CAST.monitor, 40, 900],
  [liu, CAST.a, 1060, 940],
];

/** 楼门弹开，他朝我们跑出来；门边的人举着手，一块蛋糕从右边飞进来 */
function burstOut(ctx, abs) {
  const open = easeOut(phase(abs, EV.door, EV.door + 0.14));
  const run = easeOut(phase(abs, EV.door + 0.04, EV.splat));
  const swing = easeIn(phase(abs, EV.splat - 0.22, EV.splat));
  const [hx, hy, hr] = handheld(abs, 6, 15);
  ctx.save();
  camera(ctx, 540, 820, 1.05 + 0.08 * run, hr, hx, hy);
  blurred(ctx, 2, (b) => buildingEntrance(b, abs, lights), "bg");
  doorLight(ctx, abs, open, run);
  doorLeaves(ctx, open);
  const at = [540, 640 + 140 * run];
  const s = 0.7 + 0.35 * run;
  const pose = he.mood({
    body: "full",
    legs: "run",
    walk: idle(abs) * 16,
    hat: true,
    eyes: "wide",
    mouth: "open",
    brows: "up",
    handL: [-125, 270 + 70 * Math.sin(idle(abs) * 16)],
    handR: [125, 270 - 70 * Math.sin(idle(abs) * 16)],
    shapeL: "fist",
    shapeR: "fist",
  });
  const draw = (c) => lit(c, (k) => drawKid(k, ...at, s, pose), 0, -1, 0.7);
  he(ctx, at, s, draw, [-215, -360, 260, 850]); // 跑起来，胳膊往右甩得远一些
  ctx.restore();
  // 门边的人离镜头近，是虚的
  blurred(
    ctx,
    5,
    (b) => {
      for (const [who, looks, x, y] of WAITING)
        who(
          b,
          [x, y],
          1.15,
          (c) =>
            drawPerson(
              c,
              x,
              y,
              1.15,
              who.mood({ ...looks, x: 0, face: "laugh", arms: "up", body: "full" }),
            ),
          HANDS_UP,
        );
    },
    "sides",
  );
  if (swing > 0) {
    // 朝着他的脸飞：他被挪到哪里，就飞到哪里
    const [tx, ty] = carried(ctx, he, he.middle([540, 780], 1.05, 850), [600, 820]);
    const px = 1250 + (tx - 1250) * swing,
      py = 1050 + (ty - 1050) * swing;
    blurred(
      ctx,
      3 + 6 * swing,
      (b) =>
        plate(b, [px, py - 120], [-245, -180, 235, 220], (c) => {
          c.save();
          c.translate(px, py);
          c.rotate(-0.4 + 0.3 * swing);
          c.scale(2.4, 2.4);
          cakeSlice(c, 0, 0, true);
          c.restore();
        }),
      "slice",
    );
  }
  flash(ctx, 0.95 * (1 - easeOut(phase(abs, EV.door, EV.door + 0.25))), "#fff1d0");
}

/** 近景里他的头在哪里、多大 */
const CLOSE = [540, 820];

const CLOSE_S = 2.2;

/** 糊在他脸上的纸盘，滑下来，掉出画面。k 是掉了几成 */
function paperPlate(c, k) {
  const x = 560 + 140 * k,
    y = 900 + 900 * k,
    turn = 0.3 + 1.6 * k;
  // 椭圆的盘子转过以后有多宽、多高
  const across = (part) => 2 * Math.hypot(230 * part(turn), 70 * part(turn + Math.PI / 2)) + 12;
  plate(c, [x, y], [across(Math.cos), across(Math.sin)], (p) => {
    p.save();
    p.translate(x, y);
    p.rotate(turn);
    oval(p, 0, 0, 230, 70, 1995, 1.2);
    paint(p, "#fbfbfb", INK, 6);
    oval(p, 0, -6, 170, 44, 1996, 1);
    paint(p, "#ffd3e3", null);
    p.restore();
  });
}

/** 砸中的那一下：一圈短线，奶油往四周飞。hit 从 0 到 1 */
function creamBurst(c, hit) {
  const [x, y] = CLOSE;
  c.save();
  c.globalAlpha = 1 - hit;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2;
    const near = 330 + 260 * hit;
    const ends = [near, near + 90].map((r) => [x + Math.cos(a) * r, y + Math.sin(a) * r]);
    inkLine(c, ends, 2000 + i, 9);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.6;
    const d = 260 + 520 * easeOut(hit);
    const dy = Math.sin(a) * d + 300 * hit * hit;
    oval(c, x + Math.cos(a) * d, y + dy, 26 - 8 * hit, 20 - 6 * hit, 2020 + i, 1);
    paint(c, i % 3 ? "#fff8f0" : "#ff9cc3", INK, 4);
  }
  c.restore();
}

/** 近景：蛋糕糊了他一脸，他闭着眼愣住，睁开眼，忽然大笑起来，四周全是笑声 */
function splat(ctx, abs) {
  const t = abs - EV.splat;
  const slid = easeIn(phase(abs, EV.splat + 0.18, EV.splat + 0.6));
  const awake = abs > EV.splat + 0.86;
  const laugh = abs >= EV.laughOut;
  const pull = easeInOut(phase(abs, EV.laughOut, EV.party));
  const [sx, sy] = shake(abs, 20 * Math.exp(-t * 7));
  const [hx, hy, hr] = handheld(abs, 4, 18);
  ctx.save();
  camera(ctx, 540, 760, 1 - 0.18 * pull, hr, sx + hx, sy + hy);
  blurred(
    ctx,
    7,
    (b) => {
      b.save();
      camera(b, 540, 760, 1.6);
      buildingEntrance(b, abs, lights);
      b.restore();
    },
    "bg",
  );
  // 他一笑，身后的光跟着涨起来，更暖
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const warm = (0.12 + 0.2 * pull + 0.1 * (laugh ? 1 : 0)).toFixed(3);
  glow(ctx, 540, 640, 980, `rgba(255,200,130,${warm})`);
  ctx.restore();
  const [x, y] = CLOSE;
  const pose = he.mood({
    // 平时只画上半身；被挪开了，连腿一起画
    body: he.moved() ? "full" : "bust",
    hat: true,
    cake: 1,
    eyes: laugh ? "happy" : awake ? "open" : "shut",
    mouth: laugh ? "laugh" : "o",
    blush: laugh ? 1 : 0,
    tilt: laugh ? Math.sin(idle(abs) * 14) * 0.05 : -0.06 * Math.exp(-t * 5),
    arms: "pockets",
  });
  const bounce = laugh ? Math.abs(Math.sin(idle(abs) * 12)) * -10 : 0;
  const himClose = (draw) => he(ctx, CLOSE, CLOSE_S, draw, 480, 850);
  himClose((c) => {
    lit(c, (k) => drawKid(k, x, y + bounce, CLOSE_S, pose), 0, -1, 0.45 + 0.25 * pull);
    if (slid < 1) paperPlate(c, slid);
  });
  ctx.restore();
  const hit = phase(abs, EV.splat, EV.splat + 0.45);
  if (hit < 1) himClose((c) => creamBurst(c, hit));
  if (laugh) {
    const shown = phase(abs, EV.laughOut, EV.laughOut + 0.6) * 1.2;
    laughter(ctx, laughsLeft, [200, 560], 160, shown, 2041, 4);
    laughter(ctx, laughsRight, [880, 600], 160, shown - 0.1, 2047, 4);
    laughter(ctx, laughsAbove, [540, 330], 140, shown - 0.2, 2053, 3);
  }
  flash(ctx, 0.6 * (1 - phase(abs, EV.splat, EV.splat + 0.12)));
}

/** 围着他的同学，从后排画到前排：是谁、长相、头在哪里、多大、手在干什么 */
const RING = [
  [monitor, CAST.monitor, 270, 560, 0.6, "laugh"],
  [liu, CAST.a, 810, 560, 0.6, "up"],
  [bun, CAST.d, 110, 720, 0.72, "up"],
  [bob, CAST.e, 970, 720, 0.72, "laugh"],
  [yu, CAST.yu, 200, 900, 0.8, "laugh"],
];

/** 阿杰站在右边最前面，头在哪里、多大 */
const JIE = [890, 900];

const JIE_S = 0.8;

/** 大家围着他，笑着，蹦着；吹灭蜡烛以后全都举起手欢呼。cheer 是欢呼起来了几成 */
function friends(ctx, abs, cheer) {
  RING.forEach(([who, looks, x, y, s, arms], i) => {
    const hop = Math.abs(Math.sin(idle(abs) * 9 + i)) * (12 + 18 * cheer);
    const up = cheer > 0.5 || arms === "up";
    const pose = who.mood({
      ...looks,
      x: 0,
      face: "laugh",
      arms: up ? "up" : arms,
      tilt: Math.sin(idle(abs) * 14 + i) * 0.08,
      body: "full",
    });
    const draw = (c) => lit(c, (k) => drawPerson(k, x, y - hop, s, pose), ...towardDoor(x), 0.5);
    who(ctx, [x, y], s, draw, up ? HANDS_UP : 720);
  });
  // 阿杰很得意，手里还端着那个空盘子
  const [x, y] = JIE;
  const pose = jie.mood({
    ...CAST.jie,
    x: 0,
    face: "laugh",
    arms: cheer > 0.5 ? "up" : "point",
    body: "full",
    tilt: Math.sin(idle(abs) * 12) * 0.06,
    holding: cheer > 0.5 ? undefined : (h) => cakeSlice(h, -200, 70, false),
  });
  const draw = (c) => lit(c, (k) => drawPerson(k, x, y, JIE_S, pose), ...towardDoor(x), 0.5);
  jie(ctx, JIE, JIE_S, draw, cheer > 0.5 ? HANDS_UP : [-310, -124, 205, 720]);
}

/** 一个往上飘的音符。a 是多清楚 */
function musicNote(c, x, y, a, seed) {
  if (a <= 0) return;
  c.save();
  c.globalAlpha *= a;
  c.translate(x, y);
  c.rotate(-0.2);
  oval(c, 0, 0, 16, 12, seed, 0.6);
  paint(c, "#ffe45c", INK, 4);
  inkLine(
    c,
    [
      [14, -2],
      [14, -56],
      [36, -44],
    ],
    seed + 1,
    5,
  );
  c.restore();
}

/** 大家在唱歌：每个人头上飘起一个音符，一个接一个，跟着那个人走 */
function singing(ctx, abs) {
  const singers = [...RING, [jie, CAST.jie, ...JIE, JIE_S]];
  singers.forEach(([who, , x, y, s], i) => {
    const start = EV.party + i * 0.26;
    const k = phase(abs, start, start + 1.1);
    if (k <= 0 || k >= 1) return;
    const nx = x + Math.sin(k * 6 + i) * 20,
      ny = 640 - 280 * k + (i > 3 ? 200 : 0);
    who(ctx, [x, y], s, (c) => musicNote(c, nx, ny, Math.sin(Math.PI * k), 2080 + i * 2));
  });
}

/** 蛋糕架的底在桌上的哪里，蛋糕多大 */
const CAKE = [540, 1178];

const CAKE_S = 0.42;

/** 插着 17 的大蛋糕和照在大家脸上的烛光；blow 是他凑过来吹了几成，out 是吹灭了没有，灭了冒一缕烟 */
function birthdayCake(c, abs, blow, out) {
  bigCake(c, ...CAKE, CAKE_S, abs, { candle17: true, lit: out ? 0 : 1 });
  c.save();
  if (out) {
    const k = phase(abs, EV.blowOut + 0.08, EV.blowOut + 0.6);
    c.globalAlpha = 0.6 * (1 - k);
    inkLine(
      c,
      [
        [540, 950],
        [530 + 10 * Math.sin(idle(abs) * 8), 910 - 60 * k],
        [550, 850 - 120 * k],
      ],
      2070,
      5,
      "#d8d8e0",
    );
  } else {
    const flicker = 1 + 0.06 * Math.sin(idle(abs) * 23) + 0.04 * Math.sin(idle(abs) * 37);
    c.globalCompositeOperation = "lighter";
    const wide = ((0.16 + 0.14 * blow) * flicker).toFixed(3);
    glow(c, 540, 965, 620, `rgba(255,190,110,${wide})`);
    glow(c, 540, 965, 150, `rgba(255,236,190,${(0.3 * flicker).toFixed(3)})`);
  }
  c.restore();
}

/** 铺着粉色桌布的小桌子 */
function pinkTable(c) {
  poly(
    c,
    [
      [280, 1172],
      [800, 1166],
      [810, 1320],
      [270, 1326],
    ],
    2061,
    1.2,
  );
  paint(c, "#ff9cc3", INK, 5);
  for (let k = 0; k < 5; k++)
    inkLine(
      c,
      [
        [320 + k * 110, 1180],
        [316 + k * 110, 1316],
      ],
      2062 + k,
      2.4,
      "rgba(180,60,110,0.35)",
    );
}

/** 横幅的上边、下边被挡住多高：上边是画面上方的小标题，下边是他的帽子尖 */
const BANNER_COVERED = [31, 40];

/** 大合影：横幅下面，大家围着他唱歌，他一脸奶油，凑近蛋糕，一口气吹灭了蜡烛，彩纸落下来 */
function celebrate(ctx, abs) {
  const blow = smooth(phase(abs, EV.blowOut - 0.2, EV.blowOut));
  const out = abs >= EV.blowOut + 0.08;
  const cheer = smooth(phase(abs, EV.blowOut + 0.1, EV.blowOut + 0.3));
  const zoom = 1.02 + 0.03 * pulse(abs) + 0.06 * easeInOut(phase(abs, EV.party, EV.thanks));
  const [hx, hy, hr] = handheld(abs, 5, 19);
  ctx.save();
  camera(ctx, 540, 820, zoom, hr, hx, hy);
  blurred(ctx, 2, (b) => buildingEntrance(b, abs, lights), "bg");
  banner(ctx, [540, 330], [868, 176], (c) =>
    birthdayBanner(c, 540, 330, 820, 1, BANNER, 740, BANNER_COVERED),
  );
  friends(ctx, abs, cheer);
  const blowing = blow > 0.3 && !out;
  const at = [540, 740 + 40 * blow];
  const pose = he.mood({
    // 平时桌子挡着，只画上半身；他或者桌子被挪开了，连腿一起画
    body: he.moved() || table.moved() ? "full" : "bust",
    hat: true,
    cake: 1,
    eyes: blowing ? "shut" : "happy",
    mouth: blowing ? "blow" : "laugh",
    blush: 1,
    tilt: blow > 0.3 ? 0 : Math.sin(idle(abs) * 12) * 0.05,
    arms: "pockets",
  });
  const shown = table.moved() ? 850 : 480;
  he(ctx, at, 1, (c) => lit(c, (k) => drawKid(k, ...at, 1, pose), 0, -1, 0.6), shown, 850);
  // 蛋糕在桌上，桌子挪到哪里，蛋糕、烛光和烟跟到哪里
  table(ctx, [540, 1246], [560, 176], (c) => {
    pinkTable(c);
    cake(c, [540, 1046], [230, 280], (k) => birthdayCake(k, abs, blow, out));
  });
  singing(ctx, abs);
  ctx.restore();
  confetti(ctx, abs, EV.confetti, 110, 5);
  if (out) confetti(ctx, abs, EV.blowOut + 0.1, 70, 6);
  flash(ctx, 0.3 * (1 - phase(abs, EV.party, EV.party + 0.12)));
}

stage(EV.door, (ctx, abs) => {
  if (abs < EV.splat) burstOut(ctx, abs);
  else if (abs < EV.party) splat(ctx, abs);
  else celebrate(ctx, abs);
  bloom(ctx, 0.22);
});
