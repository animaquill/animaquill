// 她的房间：下雪的夜里、坐在床上的她、粉色的被子、手机背面，还有手机特写后面虚掉的灯。
import {
  blob,
  blurred,
  bokehDisc,
  camera,
  curve,
  figureMask,
  fillBg,
  glow,
  H,
  hash,
  inkLine,
  lightShaft,
  litFigure,
  onFigure,
  onScreen,
  oval,
  paint,
  vgrad,
  W,
} from "./draw.js";
import { bear, BEAR_AT, detailedBedroom, lamp, snow } from "./her-bedroom.js";
import { drawKid } from "./kid.js";
import { HER, INK } from "./look.js";
import { phoneBack } from "./phone.js";
import { couplePhoto, gradPhoto, nightPhoto } from "./photos.js";
import { inPlace } from "./screen-parts.js";
import { aside, carried } from "./stage.js";

/** 彩灯的暖黄 */
export const WARM = "255,206,140";

/** 彩灯的粉 */
export const PINK = "255,170,200";

/** 手机特写后面虚掉的彩灯：x、y、半径、远近（0 远，1 近）、颜色 */
const LIGHTS = [
  [20, 190, 132, 1, WARM],
  [1068, 1310, 138, 1, WARM],
  [985, 250, 62, 0.55, WARM],
  [150, 1760, 92, 0.75, PINK],
  [120, 1120, 30, 0.2, WARM],
  [905, 1830, 28, 0.2, WARM],
];

/**
 * 手机特写的背景：虚掉的彩灯、窗外的冷光、飘过镜头的雪。
 * o 里都可以不给：dark 0 到 1，房间暗下去；bright 0 到 1，暖光亮起来；shift 是跟着镜头挪开的 [x, y]，近的灯挪得多。
 */
export function roomBokeh(c, abs, o = {}) {
  const dark = o.dark ?? 0;
  const bright = o.bright ?? 0;
  const [sx, sy] = o.shift ?? [0, 0];
  fillBg(
    c,
    vgrad(c, 0, H, [
      [0, "#1d1834"],
      [1, "#0d0b18"],
    ]),
  );
  c.save();
  c.translate(sx, sy);
  glow(c, 900, 520, 520, "rgba(120,150,230,0.4)", 1 - dark * 0.6);
  c.restore();
  LIGHTS.forEach(([x, y, r, depth, rgb], i) => {
    const tw = 0.8 + 0.2 * Math.sin(abs * (1.6 + 0.9 * hash(i * 5.3)) + i * 1.9);
    const par = 0.4 + 0.8 * depth;
    bokehDisc(
      c,
      x + sx * par,
      y + sy * par,
      r,
      rgb,
      (0.5 - 0.27 * depth) * tw * (1 - dark * 0.8) * (1 + 0.9 * bright),
    );
  });
  if (bright > 0) glow(c, 540, 900, 1000, "rgba(255,196,150,0.16)", bright);
  blurred(
    c,
    onScreen(c, 6),
    (k) => snow(k, abs, { n: 26, seed: 31, speed: 60, size: 9, alpha: 0.35, drift: 40 }),
    "bokehSnow",
  );
  if (dark > 0) {
    c.fillStyle = `rgba(4,4,12,${(0.55 * dark).toFixed(3)})`;
    c.fillRect(-60, -60, W + 120, H + 120);
  }
}

// ---------------------------------------------------------------- 她的房间
/** 床头墙上的三张照片 */
const ROOM_PHOTOS = [gradPhoto, nightPhoto, couplePhoto()];

/** 床头台灯的灯泡 */
export const LAMP_AT = [830, 690];

/** 台灯的中心，手柄放在这里 */
export const LAMP_MID = [830, 724];

/** 台灯的宽和高，不算电线 */
export const LAMP_SIZE = [110, 170];

/** 小熊的中心，手柄放在这里 */
const BEAR_MID = [720, 738];

/** 小熊的宽和高 */
const BEAR_SIZE = [104, 150];

/** 台灯被拖走以后，房间自带的那盏放到画面外面 */
const OFF_STAGE = [-9000, 690];

/**
 * 下雪的夜里，她的房间：墙、照片、彩灯、窗、床头柜、床。人和被子画在它上面。
 * o.lamp 是台灯亮不亮（1 亮，0 灭）；o.lampStand 是能拖的台灯，o.bear 是能拖的小熊（都是 actor），不给就是固定的。
 * o.bearLater 是 true 时，拖到床上的小熊这里先不画，等画完她和被子再用 bearOnBed 画，不会被盖住。
 */
export function herRoomSnow(c, abs, o = {}) {
  const on = o.lamp ?? 1;
  const away = o.lampStand?.moved();
  detailedBedroom(c, abs, {
    lamp: on,
    lampAt: away ? OFF_STAGE : LAMP_AT,
    bear: !o.bear?.moved(),
    lights: 0.55,
    winter: true,
    photos: ROOM_PHOTOS,
  });
  o.lampStand?.(c, LAMP_MID, LAMP_SIZE, (k) => away && carriedLamp(k, on));
  if (!o.bear) return;
  o.bear(c, BEAR_MID, BEAR_SIZE, () => {}); // 手柄
  if (o.bear.moved() && !(o.bearLater && onBed(c, o.bear))) carriedBear(c, o);
}

/** 小熊的脚，看它被拖到了床的哪一边 */
const BEAR_FEET = [720, 800];

/** 小熊的脚在 left 左边（床那边）或者 low 下面（床头柜前面），就画在她和被子前面 */
const BED_SIDE = { left: 640, low: 900 };

/** 小熊是不是被拖到了床上，或者床头柜前面 */
function onBed(c, doll) {
  const [x, y] = carried(c, doll, BEAR_MID, BEAR_FEET);
  return doll.moved() && (x < BED_SIDE.left || y > BED_SIDE.low);
}

/** 被拖到床上的小熊，在她和被子前面。o 就是给 herRoomSnow 的那一份（带 bearLater），画完她和被子再调用。 */
export function bearOnBed(c, o) {
  if (onBed(c, o.bear)) carriedBear(c, o);
}

/** 窗户自己发亮的那一块，房间压暗时不压它 */
const BRIGHT_WINDOW = [650, 250, 360, 450];

/** 小熊离开床头柜这么远，挨着窗户的耳朵才完全暗下来 */
const EARS_DARK = 120;

/** 被拖到别处的小熊。台灯亮着照暖它，离台灯越远越暗；灭了它在暗处 */
function carriedBear(c, o) {
  const on = o.lamp ?? 1;
  const doll = (k) => o.bear(k, BEAR_MID, BEAR_SIZE, (g) => bear(g, ...BEAR_AT));
  const lampLight = (k, draw) => (o.lampStand ?? inPlace)(k, LAMP_MID, LAMP_SIZE, draw);
  doll(c);
  const mask = figureMask(c, doll, "bear");
  const [x, y] = carried(c, o.bear, BEAR_MID, BEAR_MID);
  const gone = Math.min(1, Math.hypot(x - BEAR_MID[0], y - BEAR_MID[1]) / EARS_DARK);
  onFigure(c, mask, (k) => {
    const shade = `rgba(7,12,31,${on ? 0.17 : 0.46})`;
    k.fillStyle = shade;
    k.fillRect(-4000, -4000, 9000, 9000);
    // 坐在床头柜上时，挨着窗户的耳朵没有压暗；拖远了慢慢暗下来，不会一碰就变
    k.clearRect(...BRIGHT_WINDOW);
    k.globalAlpha = gone;
    k.fillRect(...BRIGHT_WINDOW);
    k.globalAlpha = 1;
    if (on) lampLight(k, lampGlow);
  });
  if (on) onFigure(c, mask, (k) => lampLight(k, lampBeam), "lighter");
}

/** 台灯照亮的一圈 */
const lampGlow = (c) => glow(c, LAMP_AT[0], LAMP_AT[1] - 10, 490, "rgba(255,185,109,0.22)");

/** 灯罩下面照出来的光 */
function lampBeam(c) {
  const [x, y] = LAMP_AT;
  const beam = [
    [x - 45, y + 17],
    [x + 45, y + 17],
    [x + 155, y + 170],
    [x - 154, y + 170],
  ];
  lightShaft(c, beam, x, y + 17, x, y + 210, "255,196,125", 0.17, 12, "lampStand");
}

/** 被拖到别处的台灯，连它照亮的一圈；明暗和在床头柜上时一样：灯罩映着窗外的光，灯座在暗处 */
function carriedLamp(c, on) {
  const [x, y] = LAMP_AT;
  const stand = (k) => lamp(k, x, y, on);
  stand(c);
  onFigure(c, figureMask(c, stand, "lampStand"), (k) => {
    k.fillStyle = `rgba(7,12,31,${on ? 0.17 : 0.46})`;
    k.fillRect(x - 200, y + 10, 400, 400);
  });
  if (!on) return;
  lampGlow(c);
  lampBeam(c);
}

/** 坐在床上、穿粉色睡衣的她。x、y 是头的中心，s 是大小，p 是姿势，和 drawKid 的一样。 */
export function herInBed(c, x, y, s, p = {}) {
  drawKid(c, x, y, s, { who: "girl", outfit: "pajamas", body: "bust", arms: "phone", ...p });
}

/** 墙上照得到影子的地方：床头往上的墙，去掉窗。人的影子只落在这里面。 */
export function wallOnly(c) {
  c.beginPath();
  c.rect(-100, 0, 1300, 960);
  c.rect(632, 230, 406, 510);
  c.clip("evenodd");
}

/** 她坐在床上时，头的中心和大小 */
export const SIT = { x: 470, y: 640, s: 0.95 };

/** 看得见整间屋子的镜头，放大这么多 */
export const ROOM_ZOOM = 1.25;

/** 她的手腕放在哪里，从头的中心算，单位和 drawKid 一样 */
export const SIT_HANDS = {
  holdL: [-58, 330], // 两只手握着手机
  holdR: [58, 330],
  pillow: [-236, 196], // 手机放在枕头上的地方
  underL: [-76, 430], // 两只手收在被子底下
  underR: [76, 430],
};

/** 她手里的手机，宽和高，单位和 drawKid 一样 */
export const PHONE_HELD = [92, 176];

/** 她的手机转了 rot 弧度、压扁到 tall 倍，框有多宽多高。快压成一条线的，留一点高，好点中 */
export function herPhoneBox(rot, tall) {
  const [w, h] = PHONE_HELD;
  const [cos, sin] = [Math.abs(Math.cos(rot)), Math.abs(Math.sin(rot))];
  return [w * cos + h * sin, Math.max(55, (w * sin + h * cos) * tall)];
}

/** SIT_HANDS 里的一点（头的单位），在房间里是哪里 */
export const bedPoint = ([x, y]) => [SIT.x + x * SIT.s, SIT.y + y * SIT.s];

/** 手伸直了，从手腕到指尖有多远 */
const TO_FINGERTIPS = 75;

/** 她在床上的位置和框（见 person）。handX 是她左手的手腕在哪里：伸到枕头上，框就跟到那里 */
const seat = (c, she, draw, feet, handX = 0) =>
  she(
    c,
    [SIT.x, SIT.y],
    SIT.s,
    draw,
    [Math.min(-210, handX - TO_FINGERTIPS), -165, 210, 340],
    feet,
  );

/** 坐在床上的她（person）：draw 画的都跟着她走。handX 见 seat */
export const inBed = (c, she, draw, handX) =>
  seat(c, she, draw, inDuvet(c, she) ? 340 : 850, handX);

/**
 * 画她手里的东西，中心在 at（头的单位）。她被缩放、转动过的，away 0 到 1 抵消掉几成：从枕头上拿起手机、放回枕头的路上用。
 * 枕头上的手机不跟着她变，这样拿起和松手的那一刻不跳。
 */
export function offHer(c, she, at, away, draw) {
  const size = she.value("scale") ** -away;
  c.save();
  c.translate(at[0], at[1]);
  c.rotate((-she.value("rotation") * away * Math.PI) / 180);
  c.scale(size, size);
  c.translate(-at[0], -at[1]);
  draw(c);
  c.restore();
}

/** 坐在被子里只画上半身，腿不会露出来；她离开了被子，画全身。c 里还没有放上她的挪动 */
export const wholeBody = (c, she) => (inDuvet(c, she) ? {} : { body: "full", legs: "stand" });

/**
 * 画面上不动的一点 point，在挪过的她那边是哪里：手去够枕头、够台灯用。没挪过就是 point 自己。
 * place 把 draw 画的东西放到她那里，比如 (draw) => inBed(c, she, draw)。
 */
export function fromHer(c, she, place, point) {
  if (!she.moved()) return point;
  const view = c.getTransform();
  let there = point;
  aside(() =>
    place((k) => {
      const { x, y } = k
        .getTransform()
        .inverse()
        .multiply(view)
        .transformPoint({ x: point[0], y: point[1] });
      there = [x, y];
    }),
  );
  return there;
}

/** 反过来：她身上的一点 point，跟着她挪到了画面的哪里 */
function withHer(c, place, point) {
  const view = c.getTransform().inverse();
  let there;
  aside(() =>
    place((k) => {
      there = view.multiply(k.getTransform()).transformPoint({ x: point[0], y: point[1] });
    }),
  );
  return [there.x, there.y];
}

/** 盖着腿的被子：上沿、下沿、右边的床沿 */
const DUVET = { top: 960, bottom: 1172, right: 690 };

/** 她坐着时，上衣下摆的左右两头 */
const HEM = [bedPoint([-118, 432]), bedPoint([118, 432])];

/** 她坐着时盖得住的身子，到这里为止，再往下是床沿 */
const LAP = 1100;

/** 她坐着时，被子要盖到的左右两头：比上衣宽，弯着的胳膊肘也盖得住 */
const COVERED = [bedPoint([-190, 432]), bedPoint([190, 432])];

/** 房间里的几个点，被坐在床上的她带到了哪里 */
const broughtBy = (c, she, points) =>
  points.map((point) => withHer(c, (draw) => seat(c, she, draw), point));

/**
 * 她是不是还坐在被子里：上衣的下摆压在被子底下，身子有一半以上在床上。
 * 往上提到下摆露出来、往右过了床沿、往下拖到床前面，都算离开了，她就整个人站着。
 */
function inDuvet(c, she) {
  if (!she.moved()) return true;
  const [left, right, head] = broughtBy(c, she, [...HEM, [SIT.x, SIT.y]]);
  return (
    Math.min(left[1], right[1]) > DUVET.top &&
    (left[0] + right[0]) / 2 < DUVET.right &&
    // 往下只看头被挪了多远：原地放大不算挪到床前面
    HEM[0][1] + head[1] - SIT.y < DUVET.bottom
  );
}

/**
 * 坐在床上的她和盖着腿的被子。draw 画她，姿势里要有 wholeBody：坐在被子里，被子跟着她往右盖；离开了，她站在床前面。
 * handX 是她左手的手腕在哪里，从头的中心算，伸出去的时候要写。
 */
export function herUnderDuvet(c, she, draw, dark, handX) {
  const place = (what) => inBed(c, she, what, handX);
  if (!she.moved()) {
    place(draw);
    lapDuvet(c, dark);
    return;
  }
  if (!inDuvet(c, she)) {
    lapDuvet(c, dark);
    place(draw);
    return;
  }
  // 放大以后，身子也不会从床下面露出来
  c.save();
  c.beginPath();
  c.rect(-4000, -4000, 9000, 4000 + LAP);
  c.clip();
  place(draw);
  c.restore();
  const ends = broughtBy(c, she, COVERED).map(([x]) => x);
  lapDuvet(c, dark, Math.max(DUVET.right, ...ends));
}

/** 手从 a 到 b 走到 k 成的地方，中间往上拱 lift */
export const handPath = (a, b, k, lift) => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k - lift * Math.sin(Math.PI * k),
];

/** 两只手伸到 left、right。太远了够不着，胳膊伸直为止，不会拉长 */
export const armsTo = (left, right) => ({ arms: "custom", handL: left, handR: right });

// ---------------------------------------------------------------- 三年前的宿舍，虚掉的
/** 画面边上离镜头很近的两盏灯：x、y、半径、颜色、深浅 */
const DORM_NEAR = [
  [80, 1740, 160, WARM, 0.3],
  [1000, 1810, 120, PINK, 0.24],
];

/** 上下铺的柱子上垂下来的彩灯：x、y、半径、颜色 */
const DORM_DROPS = [
  [92, 640, 50, WARM],
  [110, 1200, 78, PINK],
  [1000, 820, 66, WARM],
  [984, 1340, 44, WARM],
];

/** 三年前她手机后面的宿舍，虚着：头顶一串彩灯，左下是台灯的暖光，右边是窗外一点蓝。zoom 大于 1 时镜头还凑得很近。 */
export function dormBokeh(c, abs, zoom = 1) {
  fillBg(
    c,
    vgrad(c, 0, H, [
      [0, "#3b2335"],
      [0.45, "#2b1b26"],
      [1, "#160f15"],
    ]),
  );
  c.save();
  camera(c, 540, 900, zoom);
  glow(c, 120, 1350, 760, "rgba(255,178,104,0.30)");
  glow(c, 960, 420, 520, "rgba(120,150,230,0.22)");
  glow(c, 540, 260, 700, "rgba(255,190,130,0.12)");
  c.globalCompositeOperation = "screen";
  const tw = (i) => 0.8 + 0.2 * Math.sin(abs * (1.3 + 0.9 * hash(i * 4.7)) + i * 2.1);
  // 头顶那一串，越往右越近、越大
  for (let i = 0; i < 7; i++) {
    const k = i / 6;
    const x = 20 + 1040 * k + 40 * (hash(i * 6.1) - 0.5);
    const y = 80 + 110 * k + 90 * Math.sin(Math.PI * k);
    const near = 0.3 + 0.7 * k;
    bokehDisc(
      c,
      x,
      y,
      26 + 44 * near + 14 * hash(i * 2.3),
      i === 3 ? PINK : WARM,
      (0.62 - 0.16 * near) * tw(i),
    );
  }
  DORM_DROPS.forEach(([x, y, r, rgb], i) => bokehDisc(c, x, y, r, rgb, 0.5 * tw(i + 20)));
  DORM_NEAR.forEach(([x, y, r, rgb, a], i) => bokehDisc(c, x, y, r, rgb, a * tw(i + 40)));
  c.restore();
  // 中间压暗一点，白色的屏幕才显得出来
  const v = c.createRadialGradient(540, 900, 200, 540, 900, 1150);
  v.addColorStop(0, "rgba(14,8,12,0.32)");
  v.addColorStop(0.5, "rgba(14,8,12,0.1)");
  v.addColorStop(1, "rgba(10,6,10,0.35)");
  c.fillStyle = v;
  c.fillRect(-60, -60, W + 120, H + 120);
}

// ---------------------------------------------------------------- 她的脸，近景
/** 近景里她的头的中心和大小 */
const NEAR = { x: 540, y: 780, s: 1.58 };

/** 被子上的一颗小心，中心在 0, 0 */
function whiteHeart(c) {
  c.beginPath();
  c.moveTo(0, 8);
  c.bezierCurveTo(-14, -2, -10, -12, -4, -12);
  c.bezierCurveTo(-1, -12, 0, -9, 0, -7);
  c.bezierCurveTo(0, -9, 1, -12, 4, -12);
  c.bezierCurveTo(10, -12, 14, -2, 0, 8);
  c.fill();
}

/** 近景里的粉色被子：厚厚的边、褶子、小白心。top 是被子边的高度。 */
function duvetClose(c, top) {
  const edge = [
    [-90, top + 46],
    [140, top + 4],
    [330, top + 22],
    [NEAR.x, top - 4],
    [760, top + 18],
    [950, top - 2],
    [1170, top + 36],
  ];
  const path = () => blob(c, [...edge, [1170, H + 90], [-90, H + 90]], 6501, 1.6);
  path();
  const g = c.createLinearGradient(0, top, 0, top + 700);
  g.addColorStop(0, "#f7b9cb");
  g.addColorStop(1, "#d98aa3");
  c.fillStyle = g;
  c.fill();
  c.save();
  path();
  c.clip();
  for (let i = 0; i < 5; i++) {
    const fx = 120 + i * 210 + Math.sin(i * 2.3) * 30;
    inkLine(
      c,
      [
        [fx, top + 30],
        [fx + 30, top + 220],
        [fx + 10, top + 520],
      ],
      6502 + i,
      4,
      "rgba(170,80,110,0.4)",
    );
  }
  blob(
    c,
    [
      [760, top],
      [1170, top + 20],
      [1170, H],
      [820, H],
    ],
    6510,
    2,
  );
  c.fillStyle = "rgba(150,70,100,0.25)";
  c.fill();
  for (let i = 0; i < 22; i++) {
    const hx = hash(i * 3.7) * 1080,
      hy = top + 120 + hash(i * 5.1) * 700;
    c.save();
    c.translate(hx, hy);
    c.rotate((hash(i) - 0.5) * 0.6);
    c.fillStyle = "rgba(255,255,255,0.75)";
    whiteHeart(c);
    c.restore();
  }
  curve(
    c,
    edge.map(([x, y]) => [x, y + 26]),
    6511,
    1.4,
  );
  c.strokeStyle = "rgba(150,70,100,0.4)";
  c.lineWidth = 4;
  c.stroke();
  glow(c, NEAR.x, top + 380, 520, "rgba(190,210,255,0.35)");
  c.restore();
  path();
  paint(c, null, INK, 7);
}

/** 她抓着被子边的两只手，圆圆的。at 是两只手的中心，shown 0 到 1 是伸出来多少 */
function clutchingHands(c, at, shown) {
  at.forEach(([hx, hy], i) => {
    const side = i ? 1 : -1;
    c.save();
    c.globalAlpha *= shown;
    oval(c, hx, hy, 44, 40, 6520 + side, 0.8);
    paint(c, HER.skin, INK, 5);
    for (let k = 0; k < 3; k++)
      inkLine(
        c,
        [
          [hx - 22 + k * 20, hy + 10],
          [hx - 20 + k * 20, hy + 30],
        ],
        6522 + k + side * 4,
        2.4,
        "#d2a882",
      );
    c.restore();
  });
}

/** 近景后面虚掉的房间。镜头推近之前画，她近了，房间不动。 */
export function herFaceBg(c, abs) {
  blurred(
    c,
    7,
    (b) => {
      camera(b, NEAR.x, 620, 1.9, 0, 0, 120);
      herRoomSnow(b, abs);
    },
    "herFaceBg",
    1,
    "source-over",
    " brightness(0.90)",
  );
}

/**
 * 她的脸，近景：两只手抓着被子边，手机的冷光从下面照上来，台灯的暖光在右边。
 * she 是她（person），pose 是她的姿势，top 是被子边的高度，grip 0 到 1 是两只手伸出来抓住了多少。
 */
export function herFace(c, she, { pose, top, grip }) {
  const { x, y, s } = NEAR;
  const place = (draw) => she(c, [x, y], s, draw, 170);
  const [handL, handR] = [-1, 1].map((side) =>
    onDuvetEdge(c, she, place, [x + side * 132, top + 14 + (1 - grip) * 80]),
  );
  const toHead = ([hx, hy]) => [(hx - x) / s, (hy - y) / s];
  const arms = she.moved()
    ? { ...armsTo(toHead(handL), toHead(handR)), shapeL: "hidden", shapeR: "hidden" }
    : { arms: "down" };
  const body = she.moved() ? "full" : "bust";
  c.save();
  if (she.moved()) {
    // 她的腿不会从被子下面露出来
    c.beginPath();
    c.rect(-4000, -4000, 9000, 4000 + H);
    c.clip();
  }
  place((b) =>
    litFigure(b, (k) => herInBed(k, x, y, s, { ...pose, ...arms, body }), {
      shade: 0.18,
      shadeCol: "rgb(20,14,40)",
      lights: [
        { x, y: y + 470, r: 470, rgb: "175,200,255", a: 0.42 },
        { x: 980, y: 560, r: 600, rgb: "255,190,120", a: 0.3 },
      ],
      rim: { ux: 1, uy: -0.25, rgb: "160,185,255", a: 0.35 },
    }),
  );
  c.restore();
  duvetClose(c, top);
  if (grip > 0 || she.moved())
    place((b) => clutchingHands(b, [handL, handR], she.moved() ? 1 : Math.min(1, grip * 2)));
  // 手机在画面下面，是主要的光
  glow(c, x, H + 40, 900, "rgba(150,180,255,0.3)");
  const v = c.createRadialGradient(x, y, 300, x, y, 1050);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(2,3,12,0.45)");
  c.fillStyle = v;
  c.fillRect(-60, -60, W + 120, H + 120);
}

/** 她挪到哪里，手都还抓在被子边上：左右跟着她走，高低留在被子边。返回手在她那边的位置 */
function onDuvetEdge(c, she, place, hand) {
  if (!she.moved()) return hand;
  const [across] = withHer(c, place, hand);
  return fromHer(c, she, place, [across, hand[1]]);
}

// ---------------------------------------------------------------- 被子上的花样、手机背面、盖在腿上的被子
/** 被子上印的小白心：撒在 x、y、w、h 这一块里，一共 n 个，a 是深浅 */
export function hearts(c, x, y, w, h, n, seed, a = 0.75) {
  for (let i = 0; i < n; i++) {
    c.save();
    c.translate(x + hash(seed + i * 3.7) * w, y + hash(seed + i * 5.1) * h);
    c.rotate((hash(seed + i) - 0.5) * 0.8);
    c.fillStyle = `rgba(255,255,255,${a})`;
    whiteHeart(c);
    c.restore();
  }
}

/** 她的手机背面：粉色的壳，贴着一朵向日葵。x、y 是中心，w、h 是宽高，rot 是转的弧度。 */
export function herPhoneBack(c, x, y, w, h, rot = 0) {
  phoneBack(c, x, y, w, h, rot, 0, {
    detailed: true,
    triple: true,
    caseColor: "#e9a5bd",
    cameraColor: "#cf859f",
  });
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.translate(w * 0.12, h * 0.16);
  const s = (w * 0.12) / 26;
  sunflowerOn(c, 0, 0, s);
  c.scale(s, s);
  // 花心的籽和磨掉的一点花瓣，看着才像贴纸
  c.fillStyle = "rgba(242,192,91,0.52)";
  for (const [sx, sy] of [
    [-6, -5],
    [2, -7],
    [7, -1],
    [-4, 4],
    [4, 7],
  ]) {
    c.beginPath();
    c.ellipse(sx, sy, 1.4, 2, -0.3, 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = "rgba(255,241,184,0.65)";
  c.lineWidth = 1.2;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(-22, -24);
  c.lineTo(-28, -29);
  c.stroke();
  c.restore();
}

/** 一朵向日葵，中心在 x, y，s 是大小 */
export function sunflowerOn(c, x, y, s) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    oval(c, Math.cos(a) * 26, Math.sin(a) * 26, 16, 9, 6640 + k, 0.4, a);
    paint(c, HER.clip, INK, 2.5);
  }
  oval(c, 0, 0, 16, 16, 6650, 0.4);
  paint(c, HER.clipHeart, INK, 3);
  c.restore();
}

/** 她坐在床上时盖着腿的粉色被子，盖住整张床垫。dark 0 到 1，跟着房间暗下去；right 是右边盖到哪里，她往右挪时跟着她。 */
export function lapDuvet(c, dark, right = DUVET.right) {
  const over = right - DUVET.right;
  const pts = [
    [-90, 958],
    [160, 940],
    [380, 962],
    [560, 948],
    [690 + over, 972],
    [712 + over, 1090],
    [690 + over, 1170],
    [-90, 1172],
  ];
  blob(c, pts, 6801, 2);
  paint(
    c,
    vgrad(c, 960, 1170, [
      [0, "#dda2b8"],
      [1, "#ae6b8b"],
    ]),
    INK,
    6,
  );
  c.save();
  blob(c, pts, 6801, 2);
  c.clip();
  hearts(c, -60, 970, 760, 200, 11, 6802, 0.7);
  inkLine(
    c,
    [
      [60, 1010],
      [150, 1080],
      [130, 1170],
    ],
    6803,
    4,
    "rgba(170,70,100,0.45)",
  );
  inkLine(
    c,
    [
      [330, 1000],
      [420, 1060],
      [520, 1050],
    ],
    6804,
    4,
    "rgba(170,70,100,0.45)",
  );
  inkLine(
    c,
    [
      [600, 990],
      [640, 1090],
    ],
    6805,
    4,
    "rgba(170,70,100,0.45)",
  );
  // 宽而淡的褶子，被子才有厚度
  inkLine(
    c,
    [
      [61, 1017],
      [151, 1087],
      [131, 1180],
    ],
    6810,
    20,
    "rgba(57,32,70,0.1)",
  );
  inkLine(
    c,
    [
      [330, 1008],
      [420, 1068],
      [520, 1058],
    ],
    6811,
    16,
    "rgba(57,32,70,0.1)",
  );
  inkLine(
    c,
    [
      [602, 998],
      [642, 1098],
    ],
    6812,
    12,
    "rgba(57,32,70,0.1)",
  );
  // 上沿亮着的厚边，下沿一排针脚
  inkLine(
    c,
    [
      [-90, 972],
      [160, 954],
      [380, 976],
      [560, 962],
      [690 + over, 986],
    ],
    6806,
    8,
    "rgba(255,225,235,0.45)",
  );
  for (let x = -60; x < right; x += 17)
    inkLine(
      c,
      [
        [x, 1155],
        [x + 6, 1155],
      ],
      6820 + x,
      1.5,
      "rgba(241,208,215,0.35)",
      0.2,
    );
  if (dark > 0) {
    c.fillStyle = `rgba(8,12,32,${(0.52 * dark).toFixed(3)})`;
    c.fillRect(-100, 900, 900 + over, 300);
  }
  c.globalCompositeOperation = "lighter";
  glow(c, 650, 960, 260, "rgba(255,194,137,0.14)", 1 - dark);
  glow(c, 500, 920, 330, "rgba(140,169,236,0.11)", 0.3 + 0.7 * dark);
  c.restore();
}
