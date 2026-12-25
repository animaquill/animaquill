// 他走到窗边往下看：同学们举着手机灯，拉开横幅，捧着蛋糕。镜头从楼下仰望，窗里的他哭着笑了，转身跑下楼。
import { bedroom } from "../../code/bedroom.js";
import { bigCake, birthdayBanner } from "../../code/birthday-things.js";
import { classmate, HANDS_UP } from "../../code/classmate.js";
import {
  blob,
  bloom,
  blurred,
  camera,
  easeIn,
  easeInOut,
  easeOut,
  fillBg,
  fit,
  flash,
  glow,
  H,
  handheld,
  inkLine,
  paint,
  poly,
  rbox,
  rr,
  shaded,
  vgrad,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { FONT, INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { CAST, drawPerson } from "../../code/people.js";
import { phoneBack } from "../../code/phone.js";
import { actor, carried, person, stage, through } from "../../code/stage.js";
import { BANNER, CHALK, NAME } from "../../code/story.js";
import { EV, idle } from "../../code/timing.js";

const he = person("he", "他", { wears: "hat" });
const banner = actor("banner", "横幅");
const cake = actor("cake", "生日蛋糕", {}, { round: true });
const chalk = actor("chalk", "地上的粉笔字");
const crowd = actor("crowd", "楼下举着手机的人");

/** 他房间的窗在屋里的什么地方：左上角和宽高，和 bedroom.js 里画的一样 */
const GLASS = { x: 640, y: 300, w: 330, h: 400 };

/** 从楼下往上照的手电光，在 ox, oy 一字排开 n 道，长 length，朝 aim（弧度）那边，一直在晃 */
function torchBeams(c, abs, ox, oy, n, length, aim) {
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < n; i++) {
    const a =
      aim + 0.3 * (i - (n - 1) / 2) + Math.sin(idle(abs) * (1.7 + i * 0.5) + i * 2.3) * 0.18;
    const x = ox + (i - (n - 1) / 2) * 60;
    c.beginPath();
    c.moveTo(x - 8, oy);
    c.lineTo(x + Math.cos(a - 0.06) * length, oy + Math.sin(a - 0.06) * length);
    c.lineTo(x + Math.cos(a + 0.06) * length, oy + Math.sin(a + 0.06) * length);
    c.lineTo(x + 8, oy);
    c.closePath();
    const g = c.createRadialGradient(x, oy, 0, x, oy, length);
    g.addColorStop(0, "rgba(255,250,225,0.4)");
    g.addColorStop(1, "rgba(255,250,225,0)");
    c.fillStyle = g;
    c.fill();
  }
  c.restore();
}

/** 镜头从他背后越过肩膀推向窗，楼下的光照进来，照到天花板上 */
function toWindow(ctx, abs) {
  const push = easeInOut(phase(abs, EV.window, EV.lookDown));
  const lean = smooth(phase(abs, EV.window + 0.45, EV.window + 0.8));
  const [hx, hy, hr] = handheld(abs, 5, 14);
  const { x, y, w, h } = GLASS;
  ctx.save();
  camera(ctx, x + w / 2, y + h / 2, 1.6 + 1.0 * push, hr, 540 - 805 + hx, 560 - 500 + hy);
  bedroom(ctx, abs, 1, 1);
  ctx.fillStyle = "rgba(4,5,14,0.35)";
  ctx.fillRect(-60, -60, W + 120, H + 120);
  // 窗外的几道，再是照进屋里的几道
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  torchBeams(ctx, abs, x + w / 2, 720, 4, 520, -Math.PI / 2);
  ctx.restore();
  torchBeams(ctx, abs, x + w / 2, 690, 3, 900, -2.2);
  const at = [650, 770 - 14 * lean];
  // 平时只露上半身，看不见手；被挪开了，连腿和手一起画
  const whole = he.moved();
  const pose = {
    view: "back",
    body: whole ? "full" : "bust",
    hat: true,
    tilt: 0.06 * lean,
    handL: [-120, 432],
    handR: [120, 432],
    shapeL: whole ? "relax" : "hidden",
    shapeR: whole ? "relax" : "hidden",
  };
  he(ctx, at, 0.8, (c) => drawKid(c, ...at, 0.8, pose), 480, 850);
  ctx.restore();
  flash(ctx, 0.3 * (1 - phase(abs, EV.window, EV.window + 0.15)));
}

/** 从窗口直直往下看到的地面：马路、路沿、铺着方砖的人行道 */
function pavementBelow(c) {
  fillBg(c, "#1a1c30");
  // 上面是马路和中间的虚线
  for (let k = 0; k < 6; k++) {
    rr(c, -80 + k * 250, 170, 150, 18, 6);
    c.fillStyle = "#5a5b74";
    c.fill();
  }
  poly(
    c,
    [
      [-120, 330],
      [W + 120, 326],
      [W + 120, 372],
      [-120, 376],
    ],
    1611,
    1,
  );
  paint(c, "#4a4b66", INK, 4);
  shaded(
    c,
    () =>
      poly(
        c,
        [
          [-120, 376],
          [W + 120, 372],
          [W + 120, H + 300],
          [-120, H + 300],
        ],
        1612,
        1.5,
      ),
    "#2f3352",
    () => {
      for (let y = 480; y < H + 300; y += 130)
        inkLine(
          c,
          [
            [-120, y],
            [W + 120, y - 4],
          ],
          1613 + y,
          2,
          "rgba(0,0,0,0.28)",
        );
      for (let x = -60; x < W + 120; x += 150)
        inkLine(
          c,
          [
            [x, 376],
            [x, H + 300],
          ],
          1700 + x,
          2,
          "rgba(0,0,0,0.22)",
        );
    },
    INK,
    5,
  );
  // 路灯照亮的一圈，和楼门里漏出来的暖光
  glow(c, 540, 760, 700, "rgba(255,226,170,0.2)");
  glow(c, 540, H + 120, 1000, "rgba(255,205,130,0.5)");
}

/** 他们用粉笔写在地上的字，旁边画了一颗心。字再长也不碰到心 */
function chalkOnGround(c) {
  // 马克笔的字体没有中文，中文用圆的那款
  const family = `${FONT.marker}, ${FONT.cn}`;
  const size = fit(c, CHALK, 150, 740, family);
  chalk(c, [560, 1690], [960, 190], (k) => {
    k.save();
    k.translate(500, 1700);
    k.rotate(-0.05);
    k.globalAlpha = 0.6;
    k.font = `400 ${size}px ${family}`;
    k.textAlign = "center";
    k.textBaseline = "middle";
    k.lineWidth = 5;
    k.strokeStyle = "#f4f1ea";
    k.strokeText(CHALK, 0, 0);
    k.restore();
    k.save();
    k.globalAlpha = 0.55;
    k.strokeStyle = "#ff9cc3";
    k.lineWidth = 6;
    k.beginPath();
    k.moveTo(950, 1640);
    k.bezierCurveTo(910, 1590, 850, 1640, 950, 1720);
    k.bezierCurveTo(1050, 1640, 990, 1590, 950, 1640);
    k.stroke();
    k.restore();
  });
}

/** 楼下的同学，从后排画到前排：是谁、长相、头在哪里、多大、在干什么 */
const BELOW = [
  { who: classmate("liu", NAME.liu), looks: CAST.a, x: 190, y: 520, s: 0.52, role: "bannerL" },
  {
    who: classmate("bob", "短头发的同学"),
    looks: CAST.e,
    x: 890,
    y: 520,
    s: 0.52,
    role: "bannerR",
  },
  {
    who: classmate("bun", "扎丸子头的同学"),
    looks: CAST.d,
    x: 370,
    y: 600,
    s: 0.56,
    role: "torch",
  },
  { who: classmate("cap", "戴帽子的同学"), looks: CAST.c, x: 710, y: 600, s: 0.56, role: "torch" },
  {
    who: classmate("monitor", NAME.monitor),
    looks: CAST.monitor,
    x: 195,
    y: 700,
    s: 0.62,
    role: "wave",
  },
  { who: classmate("jie", NAME.jie), looks: CAST.jie, x: 885, y: 700, s: 0.62, role: "torch" },
  { who: classmate("yu", NAME.yu), looks: CAST.yu, x: 540, y: 720, s: 0.66, role: "cake" },
];

/** 从左右拉开的横幅：中心和宽，画在后排两个人前面 */
const BANNER_AT = { x: 540, y: 440, w: 610 };

/** 他们的框，见 classmate 的 box：捧蛋糕的两只手都在胸前，挥手的伸得最远，别的都举着手 */
const BOXES = { cake: 720, wave: [-235, -190, 205, 720] };

/** 横幅的上边、下边被挡住多高：下边是前面举着的手机 */
const BANNER_COVERED = [0, 30];

/** 小雨捧着的蛋糕有多大，中间比底高多少 */
const CAKE_S = 0.4;

const CAKE_MIDDLE = 125;

/** 同学的肩膀在哪里、胳膊够得着多远，单位和 drawPerson 一样 */
const SHOULDER = [90, 156];

const REACH = 250;

/** 第 k 个人脸上的叉什么时候揭掉，一个接一个 */
const unmaskAt = (k) => EV.lookDown + 0.26 + k * 0.26;

/**
 * 拿着东西的手：thing 挪到哪里，手跟到哪里，够不着就松开（没有返回值）。
 * at 是头，middle 是东西的中心，都是画面里的；hand 是手平时在哪里，从头算起，单位和 drawPerson 一样
 */
function handOn(c, thing, at, s, middle, hand) {
  const from = [(middle[0] - at[0]) / s, (middle[1] - at[1]) / s];
  const now = carried(c, thing, from, hand, s);
  const shoulder = Math.sign(hand[0]) * SHOULDER[0];
  return Math.hypot(now[0] - shoulder, now[1] - SHOULDER[1]) <= REACH ? now : undefined;
}

/** 每个人的两只手在干什么：拉横幅、挥手、举手机、捧蛋糕。swing 是举着手机的手左右晃了多少 */
function busyHands(c, { role, s }, at, swing, abs) {
  if (role === "wave") return { arms: "waveL", wave: 1, walk: idle(abs) * 4 };
  if (role === "torch") return { handR: [130 + swing, -90], shapeR: "hold", handL: [-112, 352] };
  if (role === "cake") {
    const middle = [at[0], at[1] + 440 * s - CAKE_MIDDLE];
    const handL = handOn(c, cake, at, s, middle, [-92, 400]);
    const handR = handOn(c, cake, at, s, middle, [92, 400]);
    return { handL, handR, shapeL: "hold", shapeR: "hold" };
  }
  // 两只手举着，里面那只扶着横幅的一头；横幅拿走了就还是举着
  const inner = role === "bannerL" ? 1 : -1;
  if (!banner.moved()) return { arms: "up" };
  const hand = handOn(c, banner, at, s, [BANNER_AT.x, BANNER_AT.y], [inner * 150, -110]);
  const key = inner > 0 ? "R" : "L";
  return { arms: "up", [`hand${key}`]: hand, [`shape${key}`]: "open", [`bend${key}`]: -inner };
}

/** 叉揭掉的那一下：脸上一团光，四周迸出几道短线。k 从 0 到 1 */
function unmaskBurst(c, x, y, s, k) {
  if (k <= 0 || k >= 1) return;
  glow(c, x, y, 320 * s, "rgba(255,240,200,0.9)", 1 - k);
  c.save();
  c.globalAlpha = 1 - k;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const near = (90 + 120 * k) * s * 1.6,
      far = near + 40 * s;
    const ends = [near, far].map((r) => [x + Math.cos(a) * r, y + Math.sin(a) * r]);
    inkLine(c, ends, 1800 + i, 5, "#ffe45c");
  }
  c.restore();
}

/** 楼下的第 i 个同学，仰着头笑，一蹦一蹦的 */
function lookingUp(c, abs, one, i) {
  const { who, looks, x, s, role } = one;
  const t = unmaskAt(i);
  const off = smooth(phase(abs, t, t + 0.18));
  const y = one.y - Math.abs(Math.sin(idle(abs) * 7 + i * 1.3)) * 12 * (0.4 + 0.6 * off);
  const swing = Math.sin(idle(abs) * 3 + i) * 10;
  who(
    c,
    [x, y],
    s,
    (k) => {
      const pose = { ...looks, body: "full", x: 1 - off, face: "laugh", turn: (540 - x) / 900 };
      drawPerson(k, x, y, s, who.mood({ ...pose, ...busyHands(k, one, [x, y], swing, abs) }));
      // 手机背对着我们，开着手电，盖住握着它的拳头
      if (role === "torch")
        phoneBack(k, x + (128 + swing) * s, y - 140 * s, 56 * s, 100 * s, 0.05, 1);
      if (role === "cake") {
        const foot = y + 440 * s;
        cake(k, [x, foot - CAKE_MIDDLE], [220, 270], (b) =>
          bigCake(b, x, foot, CAKE_S, abs, { candle17: true, lit: 1 }),
        );
      }
      unmaskBurst(k, x, y, s, phase(abs, t, t + 0.4));
    },
    BOXES[role] ?? HANDS_UP,
  );
}

/** 镜头往下一倾，落到楼下仰着头的同学们身上 */
function lookDown(ctx, abs) {
  const tilt = easeOut(phase(abs, EV.lookDown, EV.lookDown + 0.6));
  const open = easeOut(phase(abs, EV.lookDown + 0.05, EV.lookDown + 0.6));
  const zoom = 1.04 + 0.07 * easeInOut(phase(abs, EV.lookDown, EV.lookUp));
  const [hx, hy, hr] = handheld(abs, 4, 16);
  ctx.save();
  camera(ctx, 540, 820, zoom, hr, hx, hy + 260 * (1 - tilt));
  pavementBelow(ctx);
  chalkOnGround(ctx);
  BELOW.forEach((one, i) => {
    if (i === 2) {
      const { x, y, w } = BANNER_AT;
      banner(ctx, [x, y], [Math.max(40, w * open) + 48, 176], (c) =>
        birthdayBanner(c, x, y, w, open, BANNER, 720, BANNER_COVERED),
      );
    }
    lookingUp(ctx, abs, one, i);
  });
  ctx.restore();
  flash(ctx, 0.45 * (1 - phase(abs, EV.lookDown, EV.lookDown + 0.15)));
}

/** 从楼下看到的他的窗：左上角和宽高 */
const WINDOW = { x: 260, y: 330, w: 560, h: 620 };

/** 他站在窗里时头在哪里、多大 */
const INSIDE = [540, 700];

const INSIDE_S = 1.05;

/** 从楼下仰看的外墙，越往上越窄；几扇邻居家的窗，亮着的里面有人在看 */
function wallAbove(ctx) {
  fillBg(
    ctx,
    vgrad(ctx, 0, H, [
      [0, "#060918"],
      [1, "#11152e"],
    ]),
  );
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [90, -120],
          [W - 90, -120],
          [W + 280, H + 120],
          [-280, H + 120],
        ],
        1901,
        1.5,
      ),
    "#232849",
    () => {
      for (let y = -100, k = 0; y < H + 120; k++, y += 40 + k * 3)
        inkLine(
          ctx,
          [
            [-300, y],
            [W + 300, y],
          ],
          1902 + k,
          2,
          "rgba(0,0,0,0.25)",
        );
    },
    INK,
    6,
  );
  // 邻居家的窗：楼上两扇，左右各一扇
  for (const [x, y, w, h, lit] of [
    [250, -60, 200, 200, 1],
    [640, -60, 200, 200, 0],
    [-120, 360, 260, 620, 1],
    [940, 360, 260, 620, 0],
  ]) {
    if (lit) glow(ctx, x + w / 2, y + h / 2, 220, "rgba(255,200,120,0.25)");
    rbox(ctx, x, y, w, h, 6, 1910 + x, 1);
    paint(ctx, lit ? "#ffd98a" : "#151933", INK, 5);
    if (lit) {
      // 探头看热闹的邻居
      ctx.fillStyle = "rgba(90,60,30,0.8)";
      ctx.beginPath();
      ctx.arc(x + w * 0.55, y + h * 0.45, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x + w * 0.55 - 30, y + h * 0.45 + 26, 60, 120);
    }
  }
}

/** 他的脸是不是还整个在窗里。拖到窗外面了，就画在墙前面，不让窗框切掉半个人 */
function stillInside(ctx) {
  const [x, y] = carried(ctx, he, he.middle(INSIDE, INSIDE_S), INSIDE);
  const s = INSIDE_S * he.value("scale");
  const { x: left, y: top, w, h } = WINDOW;
  return x - 120 * s > left && x + 120 * s < left + w && y - 60 * s > top && y + 130 * s < top + h;
}

/** 窗里的他：哭着，点了点头，笑了，然后往左边跑掉，身后几道速度线 */
function himAtWindow(ctx, abs, inside) {
  const smile = abs > EV.lookUp + 0.32;
  const nod = smile ? Math.sin(Math.PI * phase(abs, EV.lookUp + 0.32, EV.lookUp + 0.62)) * 14 : 0;
  const gone = leaving(abs);
  if (gone >= 1) return;
  // 在窗里，跑出窗框就看不见了；在外面，要一直跑出画面
  const away = inside ? 620 : Math.max(620, 1000 + he.value("x"));
  const at = [INSIDE[0] - away * gone, INSIDE[1]];
  // 平时窗台挡着，只画上半身；被挪开了，连腿一起画，跑的时候迈开步子
  const legs = { body: he.moved() ? "full" : "bust" };
  if (he.moved() && gone > 0) Object.assign(legs, { legs: "run", walk: idle(abs) * 16 });
  const draw = (c) => {
    drawKid(
      c,
      ...at,
      INSIDE_S,
      he.mood({
        ...legs,
        hat: true,
        eyes: smile ? "happy" : "teary",
        brows: smile ? "up" : "worried",
        mouth: smile ? "grin" : "wobble",
        tears: 0.6,
        look: [0, 0.85],
        headY: nod,
        tilt: -0.25 * gone,
      }),
    );
    if (gone <= 0) return;
    c.save();
    c.globalAlpha = 1 - gone;
    for (let i = 0; i < 5; i++) {
      const y = 560 + i * 60;
      inkLine(
        c,
        [
          [640 + i * 30, y],
          [800 + i * 30, y],
        ],
        1930 + i,
        6,
      );
    }
    c.restore();
  };
  he(ctx, at, INSIDE_S, draw, 480, 850);
}

/** 他从窗口跑开了几成 */
const leaving = (abs) => easeIn(phase(abs, EV.lookUp + 0.68, EV.lookUp + 0.92));

/** 他的窗：屋里暗着，两边是窗帘，他站在中间 */
function hisWindow(ctx, abs) {
  const { x, y, w, h } = WINDOW;
  const inside = stillInside(ctx);
  ctx.save();
  rbox(ctx, x, y, w, h, 8, 1920, 1);
  ctx.clip();
  ctx.fillStyle = vgrad(ctx, y, y + h, [
    [0, "#1b2146"],
    [1, "#121633"],
  ]);
  ctx.fillRect(x - 10, y - 10, w + 20, h + 20);
  for (const side of [-1, 1]) {
    const cx = side < 0 ? x + 30 : x + w - 30;
    blob(
      ctx,
      [
        [cx - 60, y - 10],
        [cx + 60, y - 10],
        [cx + 40 + Math.sin(idle(abs) * 3) * 6 * leaving(abs), y + h + 10],
        [cx - 50, y + h + 10],
      ],
      1921 + side,
      2,
    );
    paint(ctx, "#33508f", INK, 5);
  }
  if (inside) through(ctx, [x, y, x + w, y + h], () => himAtWindow(ctx, abs, inside));
  ctx.restore();
  rbox(ctx, x, y, w, h, 8, 1920, 1);
  paint(ctx, null, "#3a3f5e", 16);
  paint(ctx, null, INK, 5);
  rbox(ctx, x - 30, y + h - 6, w + 60, 44, 8, 1925, 1);
  paint(ctx, "#4a4f72", INK, 5);
  if (!inside) himAtWindow(ctx, abs, inside);
}

/** 离镜头最近的几个人：头在哪里、多大 */
const HEADS = [
  [120, 1580, 230],
  [430, 1700, 260],
  [760, 1640, 240],
  [1010, 1560, 210],
];

/** 前景里他们的背影，举着手机，屏幕朝着我们，虚成一片黑 */
function crowdFromBehind(ctx, abs) {
  blurred(
    ctx,
    6,
    (b) =>
      crowd(b, [540, 1500], [1080, 840], (c) =>
        HEADS.forEach(([x, y, r], i) => {
          const ax = x + (i % 2 ? -90 : 90),
            ay = y - 420 + Math.sin(idle(abs) * 3 + i) * 20;
          inkLine(
            c,
            [
              [x + (i % 2 ? -60 : 60), y + 40],
              [ax, ay + 60],
            ],
            1940 + i,
            70,
            "#0c0e1c",
          );
          c.fillStyle = "#dfe9ff";
          rr(c, ax - 34, ay - 60, 68, 120, 12);
          c.fill();
          glow(c, ax, ay, 150, "rgba(200,220,255,0.35)");
          c.fillStyle = "#0c0e1c";
          c.beginPath();
          c.ellipse(x, y, r * 0.5, r * 0.56, 0, 0, Math.PI * 2);
          c.fill();
          // 往上拖的时候，身子也一直长到画面外面
          c.fillRect(x - r * 0.9, y + r * 0.4, r * 1.8, crowd.moved() ? 3000 : 600);
        }),
      ),
    "crowdBack",
  );
}

/** 从楼下仰看他的窗，手电的光在墙上晃，找到了他 */
function lookUp(ctx, abs) {
  const [hx, hy, hr] = handheld(abs, 5, 17);
  ctx.save();
  camera(ctx, 540, 640, 1.0 + 0.08 * phase(abs, EV.lookUp, EV.door), hr, hx, hy);
  wallAbove(ctx);
  hisWindow(ctx, abs);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 5; i++) {
    const sx = 540 + Math.sin(idle(abs) * (1.1 + i * 0.37) + i * 1.9) * (180 + i * 50),
      sy = 620 + Math.cos(idle(abs) * (0.9 + i * 0.29) + i) * (140 + i * 40);
    glow(ctx, sx, sy, 170, "rgba(255,252,235,0.28)");
  }
  ctx.restore();
  ctx.restore();
  crowdFromBehind(ctx, abs);
  flash(ctx, 0.3 * (1 - phase(abs, EV.lookUp, EV.lookUp + 0.12)));
}

stage(EV.window, (ctx, abs) => {
  if (abs < EV.lookDown) toWindow(ctx, abs);
  else if (abs < EV.lookUp) lookDown(ctx, abs);
  else lookUp(ctx, abs);
  bloom(ctx, 0.3);
});
