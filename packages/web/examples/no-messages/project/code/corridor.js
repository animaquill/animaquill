// 今天上午的走廊：三个同学看见他，慌忙把横幅、礼物和气球藏到背后。走廊的镜头和真相重放的镜头都画它。
import { phoneReflectionAt } from "./desk-phone.js";
import {
  blurred,
  easeInOut,
  easeOut,
  handheld,
  inkLine,
  lerp2,
  onScreen,
  oval,
  paint,
  poly,
} from "./draw.js";
import { drawKid } from "./kid.js";
import { FONT, INK } from "./look.js";
import { phase, smooth } from "./math.js";
import {
  bang,
  faceOf,
  HAND_DOWN,
  holdAt,
  pointFrom,
  revealGlow,
  sunRim,
  sweatDrop,
} from "./memory.js";
import { banner, CAST, drawPerson } from "./people.js";
import { corridor } from "./school.js";
import { aside, carried } from "./stage.js";
import { AGE, BANNER } from "./story.js";
import { EV, idle } from "./timing.js";

/** 从这一刻起，黑屏里他的倒影化成今天上午的他：同一张脸、同样大小、同一个地方 */
export const DISSOLVE = EV.rewind + 0.26;

/** 他站在哪里（头的中心）：离镜头最近，在画面左边 */
const HIM_AT = [300, 860];

/** 他有多大 */
const HIM_S = 1.45;

/** 三个同学各站在哪里：头的中心离画面左边多远 */
export const SPOT = { monitor: 600, jie: 790, bun: 960 };

/** 三个同学头的中心有多高 */
export const HEADS_Y = 700;

/** 三个同学有多大：离镜头远 */
export const THEIR_S = 0.6;

/** 走廊里的小动作，各从第几秒到第几秒 */
const WHEN = {
  glance: [8.72, 8.95], // 他往三个同学那边看
  focusOnThem: [8.85, 9.05], // 焦点移到三个同学身上
  blink: [9.44, 9.56], // 他眨一下眼
  sweat: [9.45, 9.55], // 阿杰冒汗
  drip: [9.45, 10.4], // 汗往下滑
  wave: [9.48, 9.62], // 班长抬起手，僵硬地挥
  bangsGone: [9.58, 9.74], // 叹号消失
  lookDown: [9.85, 10.15], // 他垂下眼
  focusOnHim: [9.85, 10.1], // 焦点回到他身上
  sweatGone: [10.25, 10.45], // 汗没了
  waveEnd: [10.3, 10.5], // 班长放下手
};

/** 横幅拉开时的中心 */
const BANNER_AT = [695, 905];

/** 横幅全拉开有多宽，和同学一起缩小之前 */
const BANNER_W = 567;

/** 礼物盒的宽和高 */
const GIFT = [140, 110];

/** 礼物盒的中心比盒盖低多少，算上盖子上的蝴蝶结 */
const GIFT_MIDDLE = 43;

/** 礼物藏在背后时，盒盖的中点在哪里，从她的头算起 */
const GIFT_BEHIND = [140, 250];

/** 礼物藏在背后时歪多少弧度 */
const GIFT_TILT = 0.25;

/** 绳子系在礼物上的哪里：捧着时和藏在背后时，从她的头算起 */
const KNOT = { held: [0, 222], behind: [150, 300] };

/** 金色的数字气球，中心在 x, y，慢慢晃 */
function numberBalloon(c, x, y, s, abs) {
  c.save();
  c.translate(x, y);
  c.rotate(Math.sin(idle(abs) * 1.6) * 0.07);
  c.scale(s, s);
  c.font = `400 180px ${FONT.marker}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.lineWidth = 18;
  c.strokeStyle = INK;
  c.strokeText(AGE, 0, 0);
  const gold = c.createLinearGradient(-70, -90, 70, 90);
  gold.addColorStop(0, "#fff3b0");
  gold.addColorStop(0.45, "#f2c14e");
  gold.addColorStop(1, "#b8822a");
  c.fillStyle = gold;
  c.fillText(AGE, 0, 0);
  // 反光
  c.globalAlpha = 0.65;
  c.fillStyle = "#fff";
  c.beginPath();
  c.ellipse(-40, -48, 8, 20, -0.4, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/**
 * 系在礼物上的气球，连着绳子。x, y 是气球的中心，knot 是绳子系着的地方，giftAt 是礼物的中心：气球和礼物不管哪个
 * 被挪开，绳子都连着它们。
 */
export function tiedBalloon(c, cast, [x, y], s, abs, knot, giftAt) {
  const middle = carried(c, cast.balloon, [x, y], [x, y]);
  const top = carried(c, cast.balloon, [x, y], [x, y + 80 * s]);
  const tie = carried(c, cast.gift, giftAt, knot);
  const sway = Math.sin(idle(abs) * 2) * 10;
  inkLine(
    c,
    [top, [(middle[0] + tie[0]) / 2 + sway, (middle[1] + tie[1]) / 2], tie],
    901,
    2.2,
    "#8a7a5a",
  );
  cast.balloon(c, [x, y], [230 * s, 200 * s], (k) => numberBalloon(k, x, y, s, abs));
}

/** 天蓝色的礼物盒，粉色丝带打成蝴蝶结。盒盖的中点在 x, y */
function giftBox(c, x, y) {
  const [w, h] = GIFT;
  poly(
    c,
    [
      [x - w / 2, y],
      [x + w / 2, y],
      [x + w / 2, y + h],
      [x - w / 2, y + h],
    ],
    941,
    1.2,
  );
  paint(c, "#7fc8e8", INK, 5);
  poly(
    c,
    [
      [x - 10, y],
      [x + 10, y],
      [x + 10, y + h],
      [x - 10, y + h],
    ],
    942,
    0.6,
  );
  paint(c, "#ff7fb0", INK, 3);
  poly(
    c,
    [
      [x - w / 2, y + h * 0.42],
      [x + w / 2, y + h * 0.42],
      [x + w / 2, y + h * 0.42 + 18],
      [x - w / 2, y + h * 0.42 + 18],
    ],
    943,
    0.6,
  );
  paint(c, "#ff7fb0", INK, 3);
  for (const side of [-1, 1]) {
    oval(c, x + side * 20, y - 12, 20, 12, 944 + side, 0.6);
    paint(c, "#ff9cc3", INK, 4);
  }
}

/** 礼物藏在她背后，露出一角。x, y、s 和画她时一样 */
export function giftBehind(c, cast, x, y, s) {
  c.save();
  c.translate(x + GIFT_BEHIND[0] * s, y + GIFT_BEHIND[1] * s);
  c.rotate(GIFT_TILT);
  c.scale(s, s);
  cast.gift(c, [0, GIFT_MIDDLE], [GIFT[0] + 10, GIFT[1] + 30], (k) => giftBox(k, 0, 0));
  c.restore();
}

/** 藏在背后的礼物，绳子系在哪里、中心在哪里，从她的头算起 */
export const HIDDEN_GIFT = {
  knot: KNOT.behind,
  middle: [
    GIFT_BEHIND[0] - GIFT_MIDDLE * Math.sin(GIFT_TILT),
    GIFT_BEHIND[1] + GIFT_MIDDLE * Math.cos(GIFT_TILT),
  ],
};

/** 卷起来的横幅插在阿杰背后，露出一头。x, y、s 和画他时一样 */
export function bannerBehind(c, cast, x, y, s) {
  c.save();
  c.translate(x + 110 * s, y + 120 * s);
  c.rotate(-0.75);
  c.scale(s, s);
  cast.banner(c, [0, 0], [90, 175], (k) => banner(k, 0, 0, 160, 0, "", 510, FONT.cn));
  c.restore();
}

/** 拉开的横幅，背面朝着我们，字从背面透过来，横幅上没写字就没有。open 是还拉开几成 */
function bannerOpen(c, [x, y], open) {
  c.save();
  c.translate(x, y);
  c.scale(THEIR_S, THEIR_S);
  banner(c, 0, 0, BANNER_W * open, 1, "", 512, FONT.cn);
  if (open > 0.4 && BANNER)
    for (let i = 0; i < 4; i++) {
      const lx = (-1.5 + i) * 120 * open;
      inkLine(
        c,
        [
          [lx - 34, -26],
          [lx + 6, -10],
          [lx - 20, 14],
          [lx + 30, 30],
        ],
        950 + i,
        12,
        `rgba(196,64,124,${(0.4 * (open - 0.4)).toFixed(2)})`,
      );
    }
  c.restore();
}

/** 横幅一下子收走时带起的几道速度线，hide 是收走了几成 */
function whoosh(c, hide) {
  const strength = Math.sin(Math.PI * hide);
  if (strength <= 0.05) return;
  c.save();
  c.globalAlpha = strength;
  for (let i = 0; i < 4; i++) {
    const y = 860 + i * 26,
      x = 600 + 200 * hide - i * 18;
    inkLine(
      c,
      [
        [x - 110, y],
        [x - 50, y + 1],
        [x, y],
      ],
      960 + i,
      4,
    );
  }
  c.restore();
}

/**
 * 三个同学：班长和阿杰拉着横幅，扎丸子头的同学捧着礼物。阿杰先看见他，半拍之内全藏到背后，站得笔直。
 * cast 和 revealed 见 corridorScene。横幅跟着阿杰走，礼物和气球跟着捧它的人走。
 */
export function huddle(c, abs, cast, revealed = 0) {
  const hide = easeInOut(phase(abs, EV.notice + 0.06, EV.notice + 0.32));
  // 三个人的头先后猛地转过来，吓得跳一下；没看见他之前，忙得微微晃
  const snap = (t) => smooth(phase(abs, t, t + 0.1));
  const hop = (t) => -16 * Math.sin(Math.PI * phase(abs, t, t + 0.22));
  const busy = (i) => (abs < EV.notice ? Math.sin(idle(abs) * 7 + i * 2) * 3 : 0);
  const s = THEIR_S;
  const monitorAt = [SPOT.monitor, HEADS_Y + hop(EV.notice + 0.08) + busy(0)];
  const jieAt = [SPOT.jie, HEADS_Y + hop(EV.notice) + busy(1)];
  const bunAt = [SPOT.bun, HEADS_Y + hop(EV.notice + 0.14) + busy(2)];
  const asMonitor = (draw) => cast.monitor(c, monitorAt, s, draw, [-240, -124, 205, 720]);
  const asJie = (draw) => cast.jie(c, jieAt, s, draw, 720);
  const asBun = (draw) => cast.bun(c, bunAt, s, draw, [-205, -160, 210, 720]);
  const hidden = hide >= 0.55;
  const open = 1 - hide / 0.55;
  const bannerAt = [BANNER_AT[0] + (SPOT.jie + 70 - BANNER_AT[0]) * (1 - open), BANNER_AT[1]];
  const bannerSize = [(BANNER_W * open + 50) * s, 170 * s];
  // 拿着东西的手：握在 grip，东西藏好以后垂在身边
  const hand = (grip, side) => {
    const [at, shape] = holdAt(grip, side);
    return [lerp2(at, HAND_DOWN[side], hide), hide > 0.6 ? "relax" : shape];
  };

  // 气球系在礼物上，跟着礼物被往下一拽，又从他们身后飘上来
  const yank = Math.sin(Math.PI * phase(abs, EV.notice + 0.1, EV.notice + 0.75));
  const onBun = ([x, y]) => [SPOT.bun + x * s, HEADS_Y + y * s];
  const giftTop = KNOT.held[1] + 60 * hide;
  asBun((k) =>
    tiedBalloon(
      k,
      cast,
      [985 + 10 * hide, 470 + 190 * yank + Math.sin(idle(abs) * 1.7) * 6],
      0.6,
      abs,
      lerp2(onBun(KNOT.held), onBun(KNOT.behind), hide),
      onBun(hidden ? HIDDEN_GIFT.middle : [0, giftTop + GIFT_MIDDLE]),
    ),
  );
  if (hidden) {
    asBun((k) => giftBehind(k, cast, SPOT.bun, HEADS_Y, s));
    asJie((k) => bannerBehind(k, cast, SPOT.jie, HEADS_Y, s));
  }

  // 班长拿着横幅的左头，低头看着它；藏好以后僵硬地挥挥手
  let bannerView; // 横幅跟着阿杰、也跟着它自己挪过以后的坐标
  if (!hidden)
    aside(() =>
      asJie((k) =>
        cast.banner(k, bannerAt, bannerSize, (b) => {
          bannerView = b.getTransform();
        }),
      ),
    );
  const bannerMoved = [cast.monitor, cast.jie, cast.banner].some((each) => each.moved());
  const wave = smooth(phase(abs, ...WHEN.wave)) * (1 - smooth(phase(abs, ...WHEN.waveEnd)));
  asMonitor((k) => {
    const [x, y] = monitorAt;
    const onBanner = (grip) => {
      if (!bannerView || !bannerMoved) return grip;
      const at = pointFrom(bannerView, k, [x + grip[0] * s, y + grip[1] * s]);
      return [(at[0] - x) / s, (at[1] - y) / s];
    };
    const [left, leftShape] = hand(onBanner([-125, 290]), "left");
    const [right, rightShape] = hand(onBanner([60, 278]), "right");
    const waving = [-150 + Math.sin(idle(abs) * 16) * 22, -40];
    drawPerson(
      k,
      x,
      y,
      s,
      cast.monitor.mood({
        ...CAST.monitor,
        ...faceOf(revealed),
        body: "full",
        turn: 0.4 + (-0.6 - 0.4) * snap(EV.notice + 0.08),
        tilt: 0.1 * (1 - hide),
        handL: wave > 0 ? lerp2([-120, 320], waving, wave) : left,
        shapeL: wave > 0.3 ? "open" : leftShape,
        bendL: wave > 0.3 ? 1 : -1,
        handR: right,
        shapeR: rightShape,
      }),
    );
  });

  // 阿杰拿着横幅的右头，第一个抬头看见他
  asJie((k) => {
    const middle = [(bannerAt[0] - jieAt[0]) / s, (bannerAt[1] - jieAt[1]) / s];
    const onBanner = (grip) => (hidden ? grip : carried(k, cast.banner, middle, grip, s));
    const [left, leftShape] = hand(onBanner([-60, 278]), "left");
    const [right, rightShape] = hand(onBanner([125, 290]), "right");
    drawPerson(
      k,
      jieAt[0],
      jieAt[1],
      s,
      cast.jie.mood({
        ...CAST.jie,
        ...faceOf(revealed),
        body: "full",
        turn: -0.35 + (-0.75 + 0.35) * snap(EV.notice),
        tilt: -0.1 * (1 - hide),
        handL: left,
        shapeL: leftShape,
        handR: right,
        shapeR: rightShape,
      }),
    );
  });

  // 扎丸子头的同学把礼物捧在胸前
  asBun((k) => {
    const middle = [0, giftTop + GIFT_MIDDLE];
    const onGift = (grip) => (hidden ? grip : carried(k, cast.gift, middle, grip, s));
    const [left, leftShape] = hand(onGift([-64, 252]), "left");
    const [right, rightShape] = hand(onGift([64, 252]), "right");
    drawPerson(
      k,
      bunAt[0],
      bunAt[1],
      s,
      cast.bun.mood({
        ...CAST.d,
        ...faceOf(revealed),
        body: "full",
        turn: -0.3 + (-0.55 + 0.3) * snap(EV.notice + 0.14),
        handL: left,
        shapeL: leftShape,
        handR: right,
        shapeR: rightShape,
        holding: hidden
          ? undefined
          : (h) =>
              cast.gift(h, middle, [GIFT[0] + 10, GIFT[1] + 30], (g) => giftBox(g, 0, giftTop)),
      }),
    );
  });

  // 横幅举在他们身前
  if (!hidden)
    asJie((k) => cast.banner(k, bannerAt, bannerSize, (b) => bannerOpen(b, bannerAt, open)));
  asJie((k) => whoosh(k, hide));

  // 看见他的一刻，三个人头顶先后冒出叹号；然后阿杰冒汗
  const startled = [
    [asJie, SPOT.jie],
    [asMonitor, SPOT.monitor],
    [asBun, SPOT.bun],
  ];
  const gone = smooth(phase(abs, ...WHEN.bangsGone));
  startled.forEach(([as, x], i) => {
    const t = EV.notice + i * 0.07;
    const pop = 1 + 0.25 * Math.sin(Math.PI * phase(abs, t, t + 0.2));
    const size = abs < t ? 0 : easeOut(phase(abs, t, t + 0.1)) * pop * (1 - gone);
    as((k) => bang(k, x + 30, HEADS_Y - 175, size, (i - 1) * 0.15));
  });
  const drip = phase(abs, ...WHEN.drip);
  const sweat = smooth(phase(abs, ...WHEN.sweat)) * (1 - smooth(phase(abs, ...WHEN.sweatGone)));
  asJie((k) => sweatDrop(k, SPOT.jie + 78, HEADS_Y - 40 + 26 * drip, sweat));
  asMonitor((k) => revealGlow(k, SPOT.monitor, HEADS_Y, s, revealed));
  asJie((k) => revealGlow(k, SPOT.jie, HEADS_Y, s, revealed));
  asBun((k) => revealGlow(k, SPOT.bun, HEADS_Y, s, revealed));
}

/** 他两手插兜站着，看了他们一眼，垂下眼睛 */
function himWatching(c, abs, he) {
  const seen = smooth(phase(abs, ...WHEN.glance));
  const down = smooth(phase(abs, ...WHEN.lookDown));
  const worried = abs >= EV.notice + 0.12;
  const [blinkFrom, blinkTo] = WHEN.blink;
  const blinking = abs > blinkFrom && abs < blinkTo;
  drawKid(
    c,
    HIM_AT[0],
    HIM_AT[1],
    HIM_S,
    he.mood({
      body: "full",
      legs: "stand",
      arms: "pockets",
      turn: 0.35 * seen * (1 - down) + 0.08 * down,
      look: [0.85 * seen * (1 - down) + 0.15 * down, 0.3 - 0.2 * seen + 0.55 * down],
      eyes: down > 0.5 ? "sad" : blinking ? "shut" : worried ? "open" : "sleepy",
      brows: down > 0.5 ? "sad" : worried ? "worried" : undefined,
      mouth: worried ? "frown" : "flat",
      headY: Math.sin(idle(abs) * 1.7) * 3 + 10 * down,
    }),
  );
}

/** 景深：没对上焦的一层虚掉 radius，对上了就直接画 */
function focus(c, radius, draw, key) {
  if (radius > 0.3) blurred(c, radius, draw, key);
  else draw(c);
}

/**
 * 一镜到底：从黑屏里他那张脸拉开，看见走廊和三个同学；焦点移过去又移回来，最后镜头凑近他。
 * cast 是场景建好的对象：he、monitor、jie、bun 是人，banner、gift、balloon 是横幅、礼物盒和气球。
 * revealed 是同学脸上的叉揭开了几成，见 faceOf。
 */
export function corridorScene(c, abs, cast, revealed = 0) {
  const pull = easeInOut(phase(abs, DISSOLVE, 9.05));
  const drift = easeInOut(phase(abs, 9.9, EV.hood));
  // 开头和倒影里的脸对齐，结尾和拉帽子的镜头对齐，切过去看不出来
  const [x0, y0, s0, r0] = phoneReflectionAt(DISSOLVE);
  const zoom = (s0 / HIM_S + (1 - s0 / HIM_S) * pull) * (1 + 0.06 * drift);
  const [hx, hy, hr] = handheld(abs, 4 * pull, 3);
  const pan = 240 * drift;
  const atX = x0 + (HIM_AT[0] - x0) * pull + pan + hx,
    atY = y0 + (HIM_AT[1] - y0) * pull - 10 * drift + hy;
  const onThem =
    smooth(phase(abs, ...WHEN.focusOnThem)) * (1 - smooth(phase(abs, ...WHEN.focusOnHim)));
  c.save();
  c.translate(atX, atY);
  c.rotate(r0 * (1 - pull) + hr);
  c.scale(zoom, zoom);
  c.translate(-HIM_AT[0], -HIM_AT[1]);
  // 镜头横移时，越远的一层移得越少：lag 是落后几成
  const layer = (lag, draw) => (b) => {
    b.save();
    b.translate((-pan * lag) / zoom, 0);
    draw(b);
    b.restore();
  };
  blurred(
    c,
    onScreen(c, 1.8),
    layer(0.75, (b) => corridor(b, abs)),
    "bg",
  );
  focus(
    c,
    3 * (1 - onThem),
    layer(0.4, (b) => sunRim(b, (k) => huddle(k, abs, cast, revealed), 0.3, -0.95, 0.45)),
    "huddle",
  );
  focus(
    c,
    4.5 * onThem,
    (b) =>
      cast.he(
        b,
        HIM_AT,
        HIM_S,
        (h) => sunRim(h, (k) => himWatching(k, abs, cast.he), -0.75, -0.65, 0.55),
        [-210, -200, 210, 480 + 230 * pull],
      ),
    "him",
  );
  c.restore();
}
