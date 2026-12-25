// 画面像老放映机一样闪进今天上午：走廊里三个同学看见他，慌忙把东西藏到背后。他拉起帽子，跟在后面走进教室。
import { classmate } from "../../code/classmate.js";
import {
  bannerBehind,
  corridorScene,
  DISSOLVE,
  giftBehind,
  HEADS_Y,
  HIDDEN_GIFT,
  huddle,
  SPOT,
  THEIR_S,
  tiedBalloon,
} from "../../code/corridor.js";
import { deskPhone } from "../../code/desk-phone.js";
import {
  blob,
  bloom,
  blurred,
  camera,
  easeInOut,
  easeOut,
  filtered,
  H,
  handheld,
  hash,
  inkLine,
  lerp2,
  linesOutsideCentre,
  oldFilm,
  onScreen,
  oval,
  paint,
  poly,
  shaded,
  vgrad,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { HIM, INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { HAND_DOWN, sunRim } from "../../code/memory.js";
import { CAST, drawPerson } from "../../code/people.js";
import { corridor } from "../../code/school.js";
import { actor, person, stage } from "../../code/stage.js";
import { NAME } from "../../code/story.js";
import { EV } from "../../code/timing.js";

/** 走廊里能挪的人和东西，用法见 corridorScene */
const cast = {
  he: person("he", "他"),
  monitor: classmate("monitor", NAME.monitor),
  jie: classmate("jie", NAME.jie),
  bun: classmate("bun", "扎丸子头的同学"),
  banner: actor("banner", "横幅"),
  gift: actor("gift", "礼物盒"),
  balloon: actor("balloon", "金色的数字气球"),
};

/** 挂在教室门右边墙上，响了三个同学就进教室 */
const bell = actor("bell", "上课铃");

/** 画面碎成一道道闪烁的竖线，轻轻地抖；竖线下面，黑屏里他的倒影化成今天上午的同一张脸，竖线慢慢变少 */
function flickerIntoMemory(ctx, abs) {
  const p = phase(abs, EV.rewind, EV.memory);
  const dense = Math.sin(Math.PI * Math.min(1, p * 1.15));
  const frame = Math.floor(abs * 24);
  const mix = smooth(phase(abs, DISSOLVE - 0.06, DISSOLVE + 0.08));
  ctx.save();
  ctx.translate((hash(frame * 1.9) - 0.5) * 7 * dense, (hash(frame * 2.7) - 0.5) * 3 * dense);
  if (mix < 1) deskPhone(ctx, abs, { he: cast.he });
  if (mix > 0)
    filtered(
      ctx,
      "none",
      (c) => oldFilm(c, abs, (k) => corridorScene(k, abs, cast)),
      "dissolve",
      mix,
    );
  ctx.restore();
  // 深浅不一的竖线，大多很细，每帧都跳；画面中间淡，越靠边越明显
  const count = Math.floor(8 + 40 * dense);
  linesOutsideCentre(ctx, (c) => {
    for (let k = 0; k < count; k++) {
      c.globalAlpha = (0.3 + 0.6 * hash(frame * 2.3 + k)) * (0.35 + 0.65 * dense);
      c.fillStyle = hash(k * 9.1 + frame) > 0.45 ? "#0c0c0c" : "#f3efe6";
      c.fillRect(
        hash(frame * 3.1 + k * 7.3) * W,
        -60,
        1 + hash(frame + k * 1.7) * (k % 6 === 0 ? 7 : 2.5),
        H + 120,
      );
    }
  });
  // 整个画面忽明忽暗
  ctx.save();
  ctx.globalAlpha = 0.3 * dense * hash(frame * 5.7);
  ctx.fillStyle = "#fff";
  ctx.fillRect(-60, -60, W + 120, H + 120);
  ctx.restore();
}

/** 帽子的外形，从他的头算起，单位和 drawKid 一样 */
const HOOD_SHAPE = [
  [-184, 70],
  [-198, -90],
  [-132, -222],
  [0, -256],
  [132, -222],
  [198, -90],
  [184, 70],
  [160, 190],
  [-160, 190],
];

/**
 * 单独画的帽子，x、y、s 和画他时一样，dy 是往下错开多少。正面是从头发后面升起来的帽子里衬，只画到脖子；
 * back 是从背后看，整个包住头，中间有一道缝。
 */
function hoodShape(c, x, y, s, dy, back) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  if (back) c.scale(0.88, 0.9);
  else {
    c.beginPath();
    c.rect(-400, -600, 800, 630);
    c.clip();
  }
  c.translate(0, dy);
  shaded(
    c,
    () => blob(c, HOOD_SHAPE, 1311, 1.8),
    back ? HIM.hoodie : HIM.hoodieDark,
    () => {
      blob(
        c,
        [
          [70, -210],
          [198, -90],
          [184, 70],
          [160, 190],
          [90, 190],
          [120, -40],
        ],
        1312,
        1.5,
      );
      paint(c, back ? HIM.hoodieDark : "rgba(0,0,0,0.25)", null);
    },
    INK,
    5.5,
  );
  if (back) {
    inkLine(
      c,
      [
        [0, -252],
        [5, -90],
        [0, 120],
      ],
      1313,
      3,
      HIM.hoodieDark,
    );
    inkLine(
      c,
      [
        [-150, 60],
        [-120, 150],
      ],
      1314,
      2.6,
      HIM.hoodieDark,
    );
  }
  c.restore();
}

/** 拉帽子时他有多大 */
const HOOD_S = 1.25;

/** 帽子扣上以后，帽檐的影子落在他眼睛上，a 是深浅 */
function hoodShadow(c, a) {
  const shade = c.createLinearGradient(0, 700, 0, 900);
  shade.addColorStop(0, "rgba(20,12,4,0.5)");
  shade.addColorStop(1, "rgba(20,12,4,0)");
  c.save();
  c.globalAlpha = a;
  c.beginPath();
  c.ellipse(540, 800, 170, 130, 0, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = shade;
  c.fillRect(360, 640, 360, 320);
  c.restore();
}

/** 帽子扣上那一下，头顶往外冲的几道线，k 从 0 到 1，边冲边淡掉 */
function snapLines(c, k) {
  if (k <= 0 || k >= 1) return;
  c.save();
  c.globalAlpha = 1 - k;
  c.strokeStyle = INK;
  c.lineWidth = 6;
  const from = 330 + k * 60,
    to = 380 + k * 90;
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i - 2.5) * 0.4;
    c.beginPath();
    c.moveTo(540 + Math.cos(a) * from, 600 + Math.sin(a) * from);
    c.lineTo(540 + Math.cos(a) * to, 600 + Math.sin(a) * to);
    c.stroke();
  }
  c.restore();
}

/** 他把手从兜里拿出来，伸到脑后，拉起帽子扣上，再把手插回兜里，整个人缩进去。走廊和三个同学在他身后虚着 */
function pullUpHood(c, abs) {
  const arrive = easeOut(phase(abs, EV.hood, EV.hood + 0.28));
  const raise = smooth(phase(abs, EV.hood + 0.06, 10.98));
  const rise = easeInOut(phase(abs, 10.95, 11.27));
  const up = abs >= EV.hoodOn;
  const since = abs - EV.hoodOn;
  const lower = smooth(phase(abs, EV.hoodOn + 0.05, EV.hoodOn + 0.3));
  const settle = up ? Math.exp(-since * 9) * Math.sin(since * 30) * 10 : 0;
  const [hx, hy, hr] = handheld(abs, 5, 4);
  c.save();
  camera(c, 540, 820, 1.2 + 0.07 * easeInOut(phase(abs, EV.hood, EV.away)), hr, hx, hy);
  blurred(
    c,
    onScreen(c, 6),
    (b) => {
      b.save();
      camera(b, 480, 760, 1.45);
      corridor(b, abs);
      huddle(b, abs, cast);
      b.restore();
    },
    "bg",
  );
  // 帽子扣上，身后的一切暗下去一点
  const recede = smooth(phase(abs, EV.hoodOn, EV.hoodOn + 0.45));
  if (recede > 0) {
    c.fillStyle = `rgba(30,20,12,${(0.16 * recede).toFixed(3)})`;
    c.fillRect(-200, -200, W + 400, H + 400);
  }
  const y = 790 + (1 - arrive) * 60;
  const headY =
    settle +
    8 * smooth(phase(abs, EV.hoodOn + 0.05, EV.hoodOn + 0.25)) +
    6 * smooth(phase(abs, 11.5, EV.away));
  // 手从兜里先伸到身子两边，再举到脑后；直接举上去，胳膊会在胸前交叉
  const reach = up ? 1 - lower : raise;
  const hand = (side) =>
    reach < 0.5
      ? lerp2([side * 66, 372], [side * 178, 150], reach * 2)
      : lerp2([side * 178, 150], [side * 112, -64], (reach - 0.5) * 2);
  const pose = cast.he.mood({
    body: "full",
    legs: "stand",
    hood: up,
    handL: hand(-1),
    handR: hand(1),
    shapeL: reach > 0.2 ? "fist" : "hidden",
    shapeR: reach > 0.2 ? "fist" : "hidden",
    eyes: "sad",
    brows: "sad",
    look: up ? [0, 0.9] : [0.25, 0.55],
    mouth: "frown",
    headY,
  });
  cast.he(
    c,
    [540, y],
    HOOD_S,
    (h) => {
      if (!up && rise > 0) hoodShape(h, 540, y, HOOD_S, headY + 230 - 280 * rise, false);
      // 身后的窗照亮他的头发，帽子盖上就暗了
      const sun = 0.5 * (1 - 0.7 * recede);
      sunRim(h, (k) => drawKid(k, 540, y, HOOD_S, pose), -0.6, -0.8, sun);
      if (up) hoodShadow(h, smooth(phase(abs, 11.33, 11.5)));
      snapLines(h, phase(abs, 11.3, 11.6));
    },
    [-210, up ? -260 : -200, 210, 720],
  );
  c.restore();
}

/** 教室的门洞在走廊的哪里，cx 是走进去的人对准的地方 */
const DOOR = { x0: 400, x1: 640, y0: 360, y1: 1080, cx: 520 };

/** 墙上的红色电铃，中心在 x, y。ring 是响得多厉害，0 到 1：一边响一边抖，两边冒出声波 */
function schoolBell(c, x, y, ring, abs) {
  poly(
    c,
    [
      [x - 30, y - 46],
      [x + 30, y - 46],
      [x + 30, y - 30],
      [x - 30, y - 30],
    ],
    1401,
    0.6,
  );
  paint(c, "#9a9a9a", INK, 3.5);
  c.save();
  c.translate(x, y - 30);
  c.rotate(Math.sin(abs * 45) * 0.16 * ring);
  oval(c, 0, 44, 10, 10, 1402, 0.5);
  paint(c, "#555", INK, 3);
  c.beginPath();
  c.moveTo(-40, 34);
  c.quadraticCurveTo(-40, -6, 0, -6);
  c.quadraticCurveTo(40, -6, 40, 34);
  c.closePath();
  c.fillStyle = "#e8343c";
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 4.5;
  c.stroke();
  inkLine(
    c,
    [
      [-22, 4],
      [-28, 26],
    ],
    1403,
    4,
    "rgba(255,255,255,0.55)",
  );
  c.restore();
  if (ring > 0.02) {
    c.save();
    c.globalAlpha = ring;
    for (const side of [-1, 1])
      for (let k = 0; k < 3; k++) {
        const r = 58 + k * 18 + ((abs * 6) % 1) * 10;
        c.beginPath();
        c.arc(
          x,
          y - 4,
          r,
          side < 0 ? Math.PI * 0.82 : -Math.PI * 0.18,
          side < 0 ? Math.PI * 1.18 : Math.PI * 0.18,
        );
        c.strokeStyle = INK;
        c.lineWidth = 4;
        c.stroke();
      }
    c.restore();
  }
}

/** 开着的教室门：里面看得见黑板和课桌 */
function openDoorway(c) {
  const { x0, x1, y0, y1 } = DOOR;
  c.fillStyle = vgrad(c, y0, y1, [
    [0, "#6b5a44"],
    [1, "#3a3026"],
  ]);
  c.fillRect(x0, y0, x1 - x0, y1 - y0);
  poly(
    c,
    [
      [x0, y0 + 70],
      [x0 + 150, y0 + 66],
      [x0 + 150, y0 + 250],
      [x0, y0 + 254],
    ],
    1410,
    1,
  );
  paint(c, "#2f4a3c", "rgba(23,22,26,0.7)", 3);
  for (let k = 0; k < 2; k++) {
    poly(
      c,
      [
        [x0 + 20 + k * 120, y0 + 470],
        [x0 + 120 + k * 120, y0 + 466],
        [x0 + 124 + k * 120, y0 + 490],
        [x0 + 16 + k * 120, y0 + 494],
      ],
      1411 + k,
      0.8,
    );
    paint(c, "#a5743e", "rgba(23,22,26,0.7)", 3);
  }
  // 门板，朝外开着靠在墙上
  poly(
    c,
    [
      [x1, y0 + 4],
      [x1 + 58, y0 + 30],
      [x1 + 58, y1 - 20],
      [x1, y1],
    ],
    1414,
    1,
  );
  paint(c, "#b9895a", INK, 5);
  poly(
    c,
    [
      [x1 + 12, y0 + 70],
      [x1 + 46, y0 + 86],
      [x1 + 46, y0 + 230],
      [x1 + 12, y0 + 222],
    ],
    1415,
    0.6,
  );
  paint(c, "rgba(190,225,240,0.9)", INK, 3);
}

/** 三个同学走进教室的先后：props 是藏在背后的东西，start 是动身的时刻 */
const FILE_IN = [
  { who: "monitor", look: CAST.monitor, props: [], start: EV.away + 0.04 },
  { who: "jie", look: CAST.jie, props: ["banner"], start: EV.away + 0.1 },
  { who: "bun", look: CAST.d, props: ["gift", "balloon"], start: EV.away + 0.16 },
];

/** 他们走多快，每秒多少个单位 */
const WALK_SPEED = 850;

/** 一个同学侧着身子赶到门口，走进去，淡进暗处；手里的东西还藏在背后。free 是人或东西被挪开了，不用管门洞 */
function enterRoom(c, abs, { who, look, props, start }, free) {
  const from = SPOT[who];
  const atDoor = start + (from - DOOR.cx) / WALK_SPEED;
  const way = Math.max(0, Math.min(1, (abs - start) / (atDoor - start)));
  const inside = smooth(phase(abs, atDoor, atDoor + 0.32));
  if (inside >= 0.99) return;
  const x = from + (DOOR.cx - from) * way;
  const walking = (way > 0 && way < 1) || (inside > 0 && inside < 1);
  const step = Math.PI / 2 + (from - x) / 22 + inside * 3;
  const y = HEADS_Y - 50 * inside - (walking ? 5 * Math.abs(Math.cos(step)) : 0);
  const shrink = 1 - 0.12 * inside;
  const s = THEIR_S * shrink;
  const draw = (k) => {
    if (props.includes("gift")) {
      const float = 470 - 50 * inside + Math.sin(abs * 1.7) * 6;
      const onHer = ([lx, ly]) => [x + lx * s, y + ly * s];
      const { knot, middle } = HIDDEN_GIFT;
      tiedBalloon(k, cast, [x + 30, float], 0.6 * shrink, abs, onHer(knot), onHer(middle));
      giftBehind(k, cast, x, y, s);
    }
    if (props.includes("banner")) bannerBehind(k, cast, x, y, s);
    drawPerson(
      k,
      x,
      y,
      s,
      cast[who].mood({
        ...look,
        body: "full",
        legs: walking ? "walk" : "stand",
        walk: step,
        turn: -0.6,
        handL: HAND_DOWN.left,
        handR: HAND_DOWN.right,
      }),
    );
  };
  c.save();
  if (inside > 0) {
    if (!free) {
      c.beginPath();
      c.rect(DOOR.x0, DOOR.y0, DOOR.x1 - DOOR.x0, DOOR.y1 - DOOR.y0);
      c.clip();
    }
    c.globalAlpha = 1 - inside;
  }
  cast[who](c, [x, y], s, draw, 720);
  c.restore();
}

/** 三个同学一个个走进教室，门框挡在他们前面；被挪开的人画在门框前面 */
function fileIn(c, abs) {
  const free = ({ who, props }) => [who, ...props].some((each) => cast[each].moved());
  for (const each of FILE_IN) if (!free(each)) enterRoom(c, abs, each, false);
  poly(
    c,
    [
      [DOOR.x0, DOOR.y0],
      [DOOR.x1, DOOR.y0],
      [DOOR.x1, DOOR.y1],
      [DOOR.x0, DOOR.y1],
    ],
    1416,
    1.2,
  );
  paint(c, null, INK, 6);
  for (const each of FILE_IN) if (free(each)) enterRoom(c, abs, each, true);
}

/** 电铃挂在哪里 */
const BELL_AT = [880, 300];

/** 上课铃响了，三个同学先进教室。他戴着帽子，背对我们跟过去，越走越小；他走在门的左边，不挡着他们 */
function followThem(c, abs) {
  const gone = easeOut(phase(abs, EV.away - 0.05, EV.laugh + 0.2));
  const [hx, hy, hr] = handheld(abs, 4, 3);
  const ring =
    smooth(phase(abs, EV.away - 0.05, EV.away + 0.05)) * (1 - smooth(phase(abs, 12.3, 12.55)));
  c.save();
  camera(c, 540, 900, 1.03 + 0.03 * phase(abs, EV.away, EV.laugh), hr, hx, hy);
  blurred(
    c,
    onScreen(c, 1.8),
    (b) => {
      corridor(b, abs);
      openDoorway(b);
    },
    "bg",
  );
  bell(c, [BELL_AT[0], BELL_AT[1] - 5], [230, 110], (k) => schoolBell(k, ...BELL_AT, ring, abs));
  fileIn(c, abs);
  // 迈了两步；脚一直踩在地上，所以越小站得越高
  const s = 1.25 - 0.25 * gone;
  const step = Math.PI / 2 + 4 * Math.PI * gone;
  const x = 170 + 80 * gone,
    y = 585 + 137 * s - 6 * Math.abs(Math.cos(step));
  const swing = Math.sin(step);
  cast.he(
    c,
    [x, y],
    s,
    (k) => {
      drawKid(k, x, y, s, {
        view: "back",
        body: "full",
        legs: "walk",
        walk: step,
        handL: [-126 + 6 * swing, 462 + 14 * swing],
        handR: [126 + 6 * swing, 462 - 14 * swing],
      });
      hoodShape(k, x, y, s, 0, true);
    },
    [-205, -240, 205, 850],
  );
  c.restore();
}

stage(EV.rewind, (ctx, abs) => {
  if (abs < EV.memory) flickerIntoMemory(ctx, abs);
  else
    oldFilm(ctx, abs, (c) => {
      if (abs < EV.hood) corridorScene(c, abs, cast);
      else if (abs < EV.away) pullUpHood(c, abs);
      else followThem(c, abs);
    });
  // 夜里那一段，屏幕和烛光往外漫
  if (abs < DISSOLVE) bloom(ctx, 0.32);
});
