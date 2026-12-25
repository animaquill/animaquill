// 夜里的她的房间：坐在床上捧着手机的她、盖在腿上的被子、手机背面、拍手机时虚在后面的背景。
// 房间里的家具在 her-bedroom.js。
import {
  blob,
  blurred,
  bokehDisc,
  camera,
  fillBg,
  glow,
  H,
  hash,
  inkLine,
  litFigure,
  onScreen,
  oval,
  paint,
  vgrad,
  W,
} from "./draw.js";
import { herRoom, isOnBed, placeBear } from "./her-bedroom.js";
import { armsInFront, crossedLegs, holdPhone } from "./in-bed.js";
import { drawKid } from "./kid.js";
import { vignette } from "./lens.js";
import { INK, WARM } from "./look.js";
import { clamp } from "./math.js";
import { phoneBack } from "./phone.js";
import { heart } from "./props.js";
import { carried } from "./stage.js";

// ---------------------------------------------------------------- 整个房间
/**
 * 她坐在床上，抱着手机哭，两只拇指一直在打字。blur 是背后的房间虚多少（画面上几个单位），她一直是清楚的。
 * things 是场景里能挪的东西：{ she, phone, bear, lamp }，她、她的手机、小熊、台灯，she 用 person 建，别的用
 * actor 建，都可以不给。
 */
export function herRoomTears(c, abs, blur = 0, things = {}) {
  if (blur > 0.3)
    blurred(c, onScreen(c, blur), (b) => herRoomNight(b, abs, { things }), "herRoomBg");
  else herRoomNight(c, abs, { things });
  const sob = (Math.sin(abs * 9) + 0.5 * Math.sin(abs * 23)) * 2.5;
  const tap = Math.sin(abs * 26) * 4;
  herUnderDuvet(
    c,
    {
      eyes: "teary",
      tears: 1,
      mouth: "wobble",
      brows: "sad",
      look: [0, 0.9],
      tilt: 0.05,
      phoneY: 236,
      handL: [-50, 300 + tap],
      handR: [50, 300 - tap],
    },
    { lamp: 1, phone: 1, y: HER_SIT.y + sob, things },
  );
  bearOnBed(c, things);
}

/**
 * 从 t0 开始，(x, y) 往上冒五颗小爱心，边飘边淡。要能拖，就把它们的 actor 给 put，框只套着还看得清的几颗。
 */
export function littleHearts(c, abs, t0, x, y, put) {
  if (abs < t0) return;
  const all = Array.from({ length: 5 }, (_, i) => {
    const t = ((abs - t0) * 0.9 + i * 0.21) % 1;
    const at = [Math.sin(i * 2.3 + abs * 2) * 140, -t * 320];
    return { i, at, r: 18 + (i % 3) * 8, alpha: (1 - t) * clamp((abs - t0) * 4) };
  });
  const draw = (k) => {
    for (const { i, at, r, alpha } of all) {
      k.save();
      k.globalAlpha = alpha;
      heart(k, x + at[0], y + at[1], r, "#ff7fa8", 3800 + i);
      k.restore();
    }
  };
  if (!put) return draw(c);
  const clear = all.filter(({ alpha }) => alpha > 0.2);
  put(c, [x, y - 140], aroundHearts(clear.length ? clear : all, [0, -140]), draw);
}

/** 套住这几颗心的框，从 middle 算起。at 是心在哪里，r 是多大 */
function aroundHearts(list, [mx, my]) {
  const edge = (pick, value) => pick(...list.map(value));
  return [
    edge(Math.min, ({ at, r }) => at[0] - 1.2 * r) - mx,
    edge(Math.min, ({ at, r }) => at[1] - 0.6 * r) - my,
    edge(Math.max, ({ at, r }) => at[0] + 1.2 * r) - mx,
    edge(Math.max, ({ at, r }) => at[1] + 1.5 * r) - my,
  ];
}

/**
 * 近景：她坐在床上，背后的房间虚着，动得比她慢。o 里：
 *   z 镜头放大几倍，fy 她的头落在画面多高，rot 镜头转多少，pose 她的姿势（见 herInBed）
 *   lamp、phone 台灯和手机屏幕多亮，0 到 1；sob 她往下沉几个单位
 *   things 场景里能挪的东西，见 herRoomTears；extra(c) 在她前面再画点什么
 */
export function herClose(c, abs, o) {
  const lamp = o.lamp ?? 1;
  const hx = HER_SIT.x,
    hy = HER_SIT.y;
  const zb = 1 + (o.z - 1) * 0.45;
  /** 房间的镜头 */
  const behind = (b) => camera(b, hx, hy, zb, (o.rot ?? 0) * 0.6, 540 - hx, o.fy - hy);
  fillBg(c, "#140d1c");
  blurred(
    c,
    6,
    (b) => {
      behind(b);
      herRoomNight(b, abs, { lamp, things: o.things });
    },
    "herCloseRoom",
  );
  c.save();
  camera(c, hx, hy, o.z, o.rot ?? 0, 540 - hx, o.fy - hy);
  herUnderDuvet(c, o.pose, { lamp, phone: o.phone, y: hy + (o.sob ?? 0), things: o.things });
  o.extra?.(c);
  c.restore();
  c.save();
  behind(c);
  bearOnBed(c, o.things, lamp);
  c.restore();
  vignette(c, 0.4, 540, o.fy + 120, 360, 1250);
}

// ---------------------------------------------------------------- 拍手机时的背景
/** 串灯虚成的光斑的颜色：粉 */
export const PINK = "255,170,200";

/** 背景里的光斑：x、y、半径、多远（1 最远，动得最多，也最淡）、颜色 */
export const HER_LIGHTS = [
  [30, 200, 132, 1, WARM],
  [1062, 1300, 136, 1, WARM],
  [980, 250, 62, 0.55, PINK],
  [150, 1760, 92, 0.75, PINK],
  [120, 1120, 30, 0.2, WARM],
  [905, 1830, 28, 0.2, WARM],
];

/**
 * 手机后面虚成一片的房间：串灯、台灯、有月亮的窗。o 里：dark 暗多少，warm 多暖（都是 0 到 1），
 * zoom 放大几倍，shift 光斑一起挪开多少。
 */
export function herBokeh(c, abs, o = {}) {
  const dark = o.dark ?? 0,
    warm = o.warm ?? 0;
  const [sx, sy] = o.shift ?? [0, 0];
  fillBg(
    c,
    vgrad(c, 0, H, [
      [0, "#2a1f38"],
      [1, "#120c1a"],
    ]),
  );
  c.save();
  if (o.zoom) camera(c, 540, 900, o.zoom);
  glow(c, 960, 1200, 700, "rgba(255,180,120,0.24)", 1 - dark * 0.85);
  glow(c, 880, 380, 520, "rgba(120,150,230,0.24)", 1 - dark * 0.4);
  c.restore();
  c.save();
  if (o.zoom) camera(c, 540, 900, Math.pow(o.zoom, 0.6));
  c.globalCompositeOperation = "screen";
  HER_LIGHTS.forEach(([x, y, r, depth, rgb], i) => {
    const tw = 0.8 + 0.2 * Math.sin(abs * (1.6 + 0.9 * hash(i * 6.1)) + i * 2.3);
    const par = 0.2 + 0.8 * depth;
    bokehDisc(
      c,
      x + sx * par,
      y + sy * par,
      r,
      rgb,
      (0.52 - 0.27 * depth) * tw * (1 - dark * 0.7) * (1 + 0.8 * warm),
    );
  });
  c.restore();
  if (warm > 0) glow(c, 540, 900, 1000, "rgba(255,196,170,0.14)", warm);
  const v = c.createRadialGradient(540, 900, 200, 540, 900, 1150);
  v.addColorStop(0, "rgba(14,8,14,0.3)");
  v.addColorStop(0.5, "rgba(14,8,14,0.08)");
  v.addColorStop(1, `rgba(10,6,12,${(0.35 + 0.3 * dark).toFixed(3)})`);
  c.fillStyle = v;
  c.fillRect(-60, -60, W + 120, H + 120);
}

// ---------------------------------------------------------------- 床上的她
/** 她坐在床上时头的中心，和她的大小 */
export const HER_SIT = { x: 470, y: 640, s: 0.95 };

/** 台灯在房间里的位置 */
export const HER_LAMP = [830, 690];

/**
 * 夜里的房间，没有她。o 里：lamp 是台灯多亮，lights 是串灯多亮，都是 0 到 1；things 是场景里能挪的东西，这里用
 * 其中的 bear 和 lamp。小熊能挪的话，画完她和被子再用房间的镜头调用 bearOnBed。
 */
export function herRoomNight(c, abs, o = {}) {
  herRoom(c, abs, {
    lamp: o.lamp ?? 1,
    lampAt: HER_LAMP,
    lights: o.lights ?? 0.8,
    bear: o.things?.bear,
    lampObject: o.things?.lamp,
  });
}

/** 被拖到床上的小熊，在她和被子的前面，身上的光和她一样。things 见 herRoomTears，on 是台灯多亮，0 到 1 */
export function bearOnBed(c, things, on = 1) {
  const { bear, lamp } = things;
  if (!bear || !isOnBed(c, bear)) return;
  const [x, y] = lamp ? carried(c, lamp, HER_LAMP, HER_LAMP) : HER_LAMP;
  const lights = [{ x, y: y + 10, r: 560, rgb: "255,190,120", a: 0.36 * on }];
  litFigure(c, (k) => placeBear(k, bear), {
    shade: 0.2 + 0.28 * (1 - on),
    shadeCol: "rgb(22,14,40)",
    lights: lights.filter(({ a }) => a > 0),
    rim: { ux: 1, uy: -0.3, rgb: "175,195,255", a: 0.4 },
  });
}

/** 盖在她腿上的粉被子，印着白色小爱心。dark 是灯关了以后暗多少，0 到 1。 */
export function herDuvet(c, dark) {
  const pts = [
    [-90, 958],
    [160, 940],
    [380, 962],
    [560, 948],
    [690, 972],
    [712, 1090],
    [690, 1170],
    [-90, 1172],
  ];
  blob(c, pts, 83001, 2);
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
  blob(c, pts, 83001, 2);
  c.clip();
  for (let i = 0; i < 11; i++) {
    c.save();
    c.translate(-60 + hash(83002 + i * 3.7) * 760, 970 + hash(83002 + i * 5.1) * 200);
    c.rotate((hash(83002 + i) - 0.5) * 0.8);
    c.fillStyle = "rgba(255,255,255,0.7)";
    c.beginPath();
    c.moveTo(0, 8);
    c.bezierCurveTo(-14, -2, -10, -12, -4, -12);
    c.bezierCurveTo(-1, -12, 0, -9, 0, -7);
    c.bezierCurveTo(0, -9, 1, -12, 4, -12);
    c.bezierCurveTo(10, -12, 14, -2, 0, 8);
    c.fill();
    c.restore();
  }
  inkLine(
    c,
    [
      [60, 1010],
      [150, 1080],
      [130, 1170],
    ],
    83003,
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
    83004,
    4,
    "rgba(170,70,100,0.45)",
  );
  inkLine(
    c,
    [
      [-90, 972],
      [160, 954],
      [380, 976],
      [560, 962],
      [690, 986],
    ],
    83005,
    8,
    "rgba(255,225,235,0.45)",
  );
  if (dark > 0) {
    c.fillStyle = `rgba(8,12,32,${(0.52 * dark).toFixed(3)})`;
    c.fillRect(-100, 900, 900, 300);
  }
  c.restore();
}

/** 她手机的背面：粉壳，贴着一朵向日葵。(x, y) 是中心。 */
export function herPhoneBack(c, x, y, w, h, rot = 0) {
  phoneBack(c, x, y, w, h, rot, {
    triple: true,
    caseColor: "#e9a5bd",
    cameraColor: "#cf859f",
  });
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.translate(w * 0.12, h * 0.16);
  const s = (w * 0.12) / 26;
  c.scale(s, s);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    oval(c, Math.cos(a) * 26, Math.sin(a) * 26, 16, 9, 83010 + k, 0.4, a);
    paint(c, "#ffd23a", INK, 2.5);
  }
  oval(c, 0, 0, 16, 16, 83020, 0.4);
  paint(c, "#7a4a24", INK, 3);
  c.restore();
}

/**
 * 姿势里写了 phoneY（手机的中心在她的头下面多远）时，补上捧着手机的样子。姿势里的 handL、handR、shapeL、shapeR
 * 是她两只手自己的位置和手形，见 holdPhone。c 是画她用的坐标。
 */
function holding(c, pose, s, phone) {
  if (pose.phoneY === undefined) return pose;
  const { handL, handR, shapeL, shapeR } = pose;
  const down = pose.phoneY - 236;
  const hands = { who: "she", down, handL, handR, shapeL, shapeR };
  return { ...pose, ...holdPhone(c, phone, s, herPhoneBack, hands) };
}

/** 她的框（见 person）：两边到捧着手机的胳膊肘，下面到被子边 */
const SEEN = [-210, -165, 210, 380];

/** 画坐着的她，照上光。armsOnly 时只画伸向手机的胳膊。参数见 herInBed。 */
function litHer(c, pose, o, armsOnly) {
  const x = o.x ?? HER_SIT.x,
    y = o.y ?? HER_SIT.y,
    s = o.s ?? HER_SIT.s;
  const { she, phone, lamp } = o.things ?? {};
  const draw = (g) => {
    const now = holding(
      g,
      { who: "girl", outfit: "pajamas", body: "bust", ...(she ? she.mood(pose) : pose) },
      s,
      phone,
    );
    if (she?.moved()) now.holding = crossedLegs("she");
    let [px, py] = o.phoneAt ?? [x, y + 330 * s];
    if (phone && pose.phoneY !== undefined)
      [px, py] = carried(g, phone, [x, y + pose.phoneY * s], [px, py]);
    const lights = [];
    if (o.phone > 0)
      lights.push({
        x: px,
        y: py - 60 * s,
        r: 400 * s,
        rgb: "175,200,255",
        a: Math.min(0.8, 0.42 * o.phone),
      });
    const lampAt = lamp ? carried(g, lamp, HER_LAMP, HER_LAMP) : HER_LAMP;
    if (o.lamp > 0)
      lights.push({
        x: lampAt[0] + (x - HER_SIT.x),
        y: lampAt[1] + 10,
        r: 560 * s,
        rgb: "255,190,120",
        a: 0.36 * o.lamp,
      });
    litFigure(
      g,
      (k) => {
        if (armsOnly) return armsInFront(k, x, y, s, now);
        drawKid(k, x, y, s, now);
      },
      {
        shade: 0.2 + 0.28 * (1 - o.lamp),
        shadeCol: "rgb(22,14,40)",
        lights,
        rim: { ux: 1, uy: -0.3, rgb: "175,195,255", a: 0.4 },
      },
    );
  };
  if (she) she(c, [x, y], s, draw, SEEN);
  else draw(c);
}

/**
 * 坐在床上的她：右边是台灯的暖光，下巴底下是手机的冷光，背后的窗给她勾一道冷边。被子另外画（herDuvet），
 * 一起画用 herUnderDuvet。
 * pose 是 drawKid 的姿势，多一个 phoneY：手机的中心在她头下面多远，写了它，两只手就捧着手机，不用再写手和 grip。
 * o 里：lamp、phone 是台灯和手机屏幕多亮；x、y、s 是头的中心和大小，不给就是坐在床上的位置；phoneAt 是手机的光
 * 从哪里来；things 是场景里能挪的东西，见 herRoomTears：她挪开以后连腿一起画，手机挪开以后手跟着它，台灯挪开以后
 * 照在她身上的光跟着它。
 */
export function herInBed(c, pose, o) {
  litHer(c, pose, o, false);
}

/**
 * 盖着被子的她。她被挪开时，被子留在床上，她整个人在被子前面；只挪开手机时，伸向手机的胳膊在被子前面。
 * 参数和 herInBed 一样；o.dark 是被子暗多少，不给就看台灯。
 */
export function herUnderDuvet(c, pose, o) {
  const duvet = () => herDuvet(c, o.dark ?? 1 - o.lamp);
  const away = o.things?.she?.moved();
  if (away) duvet();
  herInBed(c, pose, o);
  if (!away) duvet();
  if (pose.phoneY !== undefined && o.things?.phone?.moved()) litHer(c, pose, o, true);
}
