// 他滑动关机，屏幕黑了。月光照着的床上，他把被子一把拉过头顶，躲在里面哭。
import { chatScreen } from "../../code/chat.js";
import { standingLegs, stretchArm } from "../../code/class.js";
import {
  blob,
  bloom,
  camera,
  easeOut,
  fillBg,
  glow,
  H,
  hash,
  inkLine,
  litFigure,
  oval,
  paint,
  poly,
  vgrad,
  W,
} from "../../code/draw.js";
import { hisBokeh } from "../../code/his-room.js";
import { powerOffScreen } from "../../code/home-screen.js";
import { drawKid } from "../../code/kid.js";
import { aim, drawPhone, phoneBox, vignette } from "../../code/lens.js";
import { INK } from "../../code/look.js";
import { lerp, phase, smooth } from "../../code/math.js";
import { WORD_END, wordAt, wordPlacement, wordSpotlight } from "../../code/one-word.js";
import { SH, SW } from "../../code/phone.js";
import { paneLight } from "../../code/props.js";
import { actor, aside, carried, person, stage, through } from "../../code/stage.js";
import { hisNightChat, REST_R } from "../../code/story.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");
const phone = actor("phone", "他的手机");
const duvet = actor("duvet", "被子");

/** 从正上方看，他躺在这里，这么大 */
const LIE = [540, 840];

const LIE_S = 1.55;

/** 被子盖到他胸口的这个高度，他的拳头攥着被子边 */
const CHEST = LIE[1] + 262 * LIE_S - 26;

/** 拉过头顶以后，被子边在画面上面这么高的地方 */
const OVER_HEAD = -260;

/** 两只拳头离中线多远，单位和 drawKid 一样 */
const FIST_X = 74;

/** 床上的东西，在月光里和在被子底下各是什么颜色 */
const MOONLIT = {
  sheet: "#7e8ab0",
  fold: "rgba(40,50,90,0.35)",
  pillow: "#aab4cf",
  crease: "rgba(255,255,255,0.35)",
  duvet: ["#536a9c", "#2d3c62"],
  stars: 0.45,
};

const UNDER = {
  sheet: "#202843",
  fold: "rgba(4,6,18,0.5)",
  pillow: "#2c3452",
  crease: "rgba(150,170,220,0.18)",
  duvet: ["#2f3d63", "#151c33"],
  stars: 0.18,
};

/** 滑块在屏幕上从左滑到右，手指的 x */
const SLIDE_X = [115, 485];

/** 被子边在 top 时，side 那边的拳头在哪里 */
const fistAt = (side, top) => [LIE[0] + side * FIST_X * LIE_S, top + 6];

/** 攥着被子边的拳头，下沿比被子边低这么多 */
const FISTS_BELOW = 54;

/** 被子边在 top 时，看得见的被子的中心和框。框从拳头下面开始，点拳头点到的是他 */
const duvetBox = (top) => {
  const [across, down] = [W / 2, (H - top) / 2];
  return [
    [across, top + down],
    [-across, FISTS_BELOW - down, across, down],
  ];
};

/** 他的框（见 person）：两边到胳膊肘，下面到拳头 */
const HIS_BOX = [-226, -200, 243, 282];

/** 只挪了被子，他的手还攥着被子边跟过去；挪了他，手就松开，跟着他走 */
const gripped = () => duvet.moved() && !he.moved();

/** 攥着被子边的两只拳头 */
function fists(c, at, top) {
  he(
    c,
    at,
    LIE_S,
    (k) => {
      for (const side of [-1, 1]) {
        const home = fistAt(side, top);
        const [x, y] = gripped() ? carried(k, duvet, duvetBox(top)[0], home) : home;
        oval(k, x, y, 50, 46, 3728 + side, 0.8);
        paint(k, "#a99a86", INK, 5);
        k.save();
        k.clip();
        oval(k, x + 22, y + 20, 40, 34, 3740 + side, 1);
        paint(k, "rgba(60,40,30,0.25)", null);
        k.restore();
      }
    },
    HIS_BOX,
  );
}

/** 从上往下看的被子，边在 top：星星、被拳头拉紧的褶子 */
function duvetFromAbove(c, top, look) {
  const edge = [
    [-120, top + 40],
    [200, top + 10],
    [420, top + 24],
    [660, top + 6],
    [900, top + 30],
    [1200, top + 10],
    [1200, 2100],
    [-120, 2100],
  ];
  blob(c, edge, 3727, 2.4);
  paint(
    c,
    vgrad(c, top, top + 900, [
      [0, look.duvet[0]],
      [1, look.duvet[1]],
    ]),
    INK,
    7,
  );
  c.save();
  blob(c, edge, 3727, 2.4);
  c.clip();
  for (let i = 0; i < 12; i++) {
    const x = -40 + hash(i * 3.1 + 7) * 1160,
      y = top + 70 + hash(i * 4.7 + 3) * 760;
    c.fillStyle = `rgba(230,236,255,${look.stars.toFixed(3)})`;
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 - Math.PI / 2,
        r = k % 2 ? 5 : 12;
      c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    c.fill();
  }
  const fold = (seed, points, width, color) =>
    inkLine(
      c,
      points.map(([x, down]) => [x, top + down]),
      seed,
      width,
      color,
    );
  fold(
    3711,
    [
      [200, 60],
      [300, 260],
      [260, 520],
    ],
    4,
    "rgba(20,28,60,0.5)",
  );
  fold(
    3712,
    [
      [880, 60],
      [780, 280],
      [830, 540],
    ],
    4,
    "rgba(20,28,60,0.5)",
  );
  fold(
    3713,
    [
      [-80, 52],
      [300, 22],
      [660, 18],
      [1200, 22],
    ],
    8,
    "rgba(200,215,255,0.3)",
  );
  c.restore();
}

/** 床单，平时被子盖着，被子挪开以后才画 */
function sheet(c, look) {
  poly(
    c,
    [
      [-160, 420],
      [1240, 400],
      [1240, 2200],
      [-160, 2200],
    ],
    3750,
    1,
  );
  paint(c, look.sheet, INK, 6);
  const folds = [
    [
      [120, 1260],
      [260, 1420],
      [220, 1700],
    ],
    [
      [930, 1240],
      [840, 1460],
      [900, 1780],
    ],
    [
      [420, 1800],
      [560, 1760],
      [700, 1820],
    ],
  ];
  folds.forEach((points, i) => inkLine(c, points, 3751 + i, 5, look.fold));
}

/** 他头底下的枕头 */
function pillow(c, look) {
  blob(
    c,
    [
      [90, 520],
      [990, 500],
      [1040, 1180],
      [60, 1200],
    ],
    3725,
    2.4,
  );
  paint(c, look.pillow, INK, 6);
  inkLine(
    c,
    [
      [200, 560],
      [520, 540],
      [880, 560],
    ],
    3726,
    4,
    look.crease,
  );
}

/** 躺着的他，头在 at，盖着的被子边在 top。face 是表情，light 是月光怎么照着他，见 litFigure。 */
function lyingHim(c, at, top, face, light) {
  he(
    c,
    at,
    LIE_S,
    (k) => {
      const pose = {
        body: "bust",
        look: [0.15, -0.35],
        brows: "sad",
        handL: [-FIST_X, 262],
        handR: [FIST_X, 262],
        shapeL: "hidden",
        shapeR: "hidden",
        ...he.mood(face),
      };
      if (gripped())
        for (const side of [-1, 1]) {
          const [x, y] = carried(k, duvet, duvetBox(top)[0], fistAt(side, top));
          stretchArm(pose, side, [(x - at[0]) / LIE_S, (y + 20 - at[1]) / LIE_S]);
        }
      litFigure(
        k,
        (d) => {
          // 他或者被子挪开以后，被子底下的腿露出来
          if (he.moved() || duvet.moved()) standingLegs(d, ...at, LIE_S, false);
          drawKid(d, ...at, LIE_S, pose);
        },
        light,
      );
    },
    HIS_BOX,
    850,
  );
}

/** 月光里的床。他躺着哭，两只拳头攥着下巴前的被子边。cover 是被子拉过头顶多少，0 到 1。 */
function pullOver(c, abs, cover) {
  const top = lerp(CHEST, OVER_HEAD, cover);
  const hiding = cover > 0.1;
  fillBg(c, "#1b2240");
  c.save();
  camera(c, 540, 860, 1.06 - 0.02 * cover, -0.03);
  // 床头板
  poly(
    c,
    [
      [-100, -100],
      [1180, -100],
      [1180, 300],
      [-100, 330],
    ],
    3700,
    1,
  );
  paint(c, "#262c48", INK, 6);
  if (duvet.moved()) sheet(c, MOONLIT);
  pillow(c, MOONLIT);
  const face = {
    eyes: hiding ? "shut" : "teary",
    mouth: hiding ? "frown" : "wobble",
    tears: 0.5,
  };
  // 被子盖住了的地方，点不到他
  const [, edge] = carried(c, duvet, duvetBox(top)[0], [LIE[0], top + FISTS_BELOW]);
  through(c, [-W, -H, 2 * W, edge], () =>
    lyingHim(c, LIE, top, face, {
      shade: 0.42,
      shadeCol: "rgb(10,12,34)",
      lights: [{ x: 700, y: 260, r: 760, rgb: "140,170,240", a: 0.45 }],
      rim: { ux: 0.3, uy: -1, rgb: "170,190,255", a: 0.5 },
    }),
  );
  duvet(c, ...duvetBox(top), (k) => duvetFromAbove(k, top, MOONLIT));
  fists(c, LIE, top);
  c.restore();
  // 窗格形状的月光，斜着落在床上
  const panes = [
    [420, 260],
    [1000, 220],
    [1160, 1500],
    [380, 1620],
  ];
  paneLight(c, panes, "150,175,240", 0.16, 8, "bedPanes");
  vignette(c, 0.55, 540, 860, 320, 1150);
}

/** 被子在他头顶上合起来，像帐篷，垂下几道厚褶子 */
function tent(c) {
  // 挪开以后两边和上面也是被子，不露出边
  const corners = duvet.moved()
    ? [
        [-1200, 700],
        [-1200, -1500],
        [2280, -1500],
        [2280, 700],
      ]
    : [
        [-80, -80],
        [1160, -80],
      ];
  const shape = [
    ...corners,
    [1160, 360],
    [980, 300],
    [820, 250],
    [660, 200],
    [540, 190],
    [400, 215],
    [240, 270],
    [80, 330],
    [-80, 380],
  ];
  blob(c, shape, 3732, 3);
  paint(c, "#141a30", INK, 6);
  c.save();
  c.clip();
  for (let k = 0; k < 6; k++) {
    const fold = [
      [80 + k * 190, -40],
      [120 + k * 180, 160 + (k % 2) * 60],
    ];
    inkLine(c, fold, 3733 + k, 6, "rgba(4,6,18,0.6)");
  }
  c.restore();
}

/** 被子底下，只有顶上漏进来一点月光。他一抽一抽地哭，眼泪往枕头上流，镜头越来越慢地凑近。 */
function underDuvet(c, abs) {
  const p = phase(abs, ...EV.muffle);
  const sob = (Math.sin(abs * 8.5) + 0.5 * Math.sin(abs * 21)) * 3;
  const at = [LIE[0], LIE[1] + sob];
  const top = CHEST + sob;
  const still = c.getTransform(); // 头顶上的被子不跟着镜头推近
  fillBg(c, "#04050c");
  c.save();
  camera(c, 540, 860, 1.06 + 0.08 * (1 - Math.pow(1 - p, 2)), -0.03);
  if (duvet.moved()) sheet(c, UNDER);
  pillow(c, UNDER);
  // 他或者被子挪开以后，头顶上的被子画在他后面，不切掉他的头发
  const away = he.moved() || duvet.moved();
  if (away) {
    const unzoom = c.getTransform().inverse().multiply(still);
    aside(() =>
      duvet(c, ...duvetBox(top), (k) => {
        k.save();
        k.transform(unzoom.a, unzoom.b, unzoom.c, unzoom.d, unzoom.e, unzoom.f);
        tent(k);
        k.restore();
      }),
    );
  }
  const face = { eyes: "teary", mouth: "wobble", tears: 0.4 + 0.6 * smooth(p) };
  lyingHim(c, at, top, face, {
    shade: 0.5,
    shadeCol: "rgb(6,8,26)",
    lights: [{ x: 640, y: 380, r: 640, rgb: "120,150,230", a: 0.42 }],
    rim: { ux: 0.3, uy: -1, rgb: "150,175,255", a: 0.5 },
  });
  duvet(c, ...duvetBox(top), (k) => duvetFromAbove(k, top, UNDER));
  fists(c, at, top);
  c.restore();
  if (!away) duvet(c, ...duvetBox(top), tent);
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, 600, 170, 380, "rgba(120,150,235,0.22)");
  c.restore();
  vignette(c, 0.7, 540, 900, 300, 1050);
}

/** 他受够了：镜头一下从那个「嗯」里退出来，整部手机都看得见；手指一划，屏幕黑了，房间也跟着黑下去 */
function powerOff(c, abs) {
  const slide = smooth(phase(abs, EV.powerOff - 0.2, EV.powerOff));
  const thumb =
    abs < EV.powerOff - 0.23
      ? { ...REST_R, touch: 0 }
      : { x: lerp(...SLIDE_X, slide), y: 255, touch: abs < EV.powerOff + 0.02 ? 1 : 0 };
  const black = smooth(phase(abs, EV.powerOff, EV.powerOff + 0.12));
  const chat = hisNightChat(abs);
  // 从上一个镜头停下的地方退出来，退到手机在画面正中
  const word = wordPlacement(WORD_END);
  const [wx, wy] = wordAt(c, chat);
  const back = easeOut(phase(abs, WORD_END, WORD_END + 0.24));
  const s = word.s * Math.pow(1 / word.s, back);
  const slip = (1 / word.s - 1 / s) / (1 / word.s - 1);
  const x = lerp(word.x, W / 2 + wx - SW / 2, slip),
    y = lerp(word.y, H / 2 + wy - SH / 2, slip);
  // 退出来的时候震一下
  const jolt = Math.exp(-Math.max(0, abs - WORD_END) / 0.1) * (1 - back);
  const p = aim(wx, wy, x + Math.sin(abs * 97) * 11 * jolt, y + Math.cos(abs * 83) * 8 * jolt, s);
  hisBokeh(c, abs, { dark: 0.85 + 0.15 * black });
  const screen = (k) => {
    chatScreen(k, abs, chat);
    k.save();
    k.globalAlpha = smooth(phase(abs, WORD_END, WORD_END + 0.1));
    powerOffScreen(k, slide);
    k.restore();
    if (black > 0) {
      k.fillStyle = `rgba(0,0,0,${black.toFixed(3)})`;
      k.fillRect(0, 0, SW, SH);
    }
  };
  phone(c, ...phoneBox(p), (k) => {
    drawPhone(k, abs, p, screen, {
      thumbs: [thumb],
      halo: 1 - black,
      buttons: abs > EV.powerOff - 0.25 && abs < EV.powerOff + 0.1 ? 1 : 0,
    });
    if (back < 1) wordSpotlight(k, x, y, s, word.dark * (1 - back));
  });
  vignette(c, 0.4 + 0.4 * black, 540, 900, 300, 1100);
}

stage(WORD_END, (ctx, abs) => {
  if (abs < EV.blanket) powerOff(ctx, abs);
  else if (abs < EV.muffle[0]) {
    // 先看清他在哭，再一把拉上来：先快，盖住他的时候慢下来
    pullOver(ctx, abs, easeOut(phase(abs, EV.blanket + 0.08, EV.blanket + 0.38)));
  } else underDuvet(ctx, abs);
  bloom(ctx, 0.22, 24);
});
