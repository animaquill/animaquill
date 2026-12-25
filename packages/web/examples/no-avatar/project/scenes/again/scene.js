// 黑暗里，从正上方看着她的床：扣在枕头上的手机又亮了，震了两下，翻过来。换了一个号，一句新的评论。镜头冲到那句话上。
import {
  blob,
  camera,
  easeInOut,
  fillBg,
  glow,
  H,
  inkLine,
  oval,
  paint,
  rr,
  W,
} from "../../code/draw.js";
import { drawPhone } from "../../code/lens.js";
import { INK } from "../../code/look.js";
import { phase } from "../../code/math.js";
import {
  LYING_SIZE,
  newMessage,
  newMessageScreen,
  RISE_BEFORE,
  rushToMessage,
} from "../../code/new-account.js";
import { phoneBox } from "../../code/phone.js";
import { outOfScreen } from "../../code/screen-parts.js";
import { actor, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import { hearts, herPhoneBack, roomBokeh, sunflowerOn } from "../../code/world.js";

const pillow = actor("pillow", "枕头");
const clip = actor("clip", "向日葵发夹");
const phone = actor("phone", "她的手机");
const box = actor("box", "黄色的框");
const banner = actor("banner", "弹下来的提醒");
const her = person("photoHer", "她和男朋友合照里的她", { who: "girl" });
const him = person("photoHim", "她和男朋友合照里的他");

/** 床比画面大这么多倍，枕头才占满画面 */
const BED_SIZE = 1.9;

/** 从正上方看她的床：床单、荷叶边的枕头和留在上面的发夹、被子，一道斜斜的月光，别的都沉在黑里 */
function bedFromAbove(c) {
  fillBg(c, "#120f20");
  const sheet = [
    [40, 380],
    [1040, 360],
    [1080, 1900],
    [20, 1920],
  ];
  blob(c, sheet, 6601, 3);
  paint(c, "#3c3350", INK, 6);
  // 枕头比画面还宽，手柄的框只套住画面里的一块，四个角才点得到
  pillow(c, [540, 905], [420, 830], (k) => {
    drawPillow(k);
    clip(k, [700, 690], [80, 80], (flower) => sunflowerOn(flower, 700, 690, 0.9));
  });
  drawDuvet(c);
  const moon = c.createLinearGradient(800, 0, 300, 1920);
  moon.addColorStop(0, "rgba(120,150,230,0)");
  moon.addColorStop(0.45, "rgba(120,150,230,0.14)");
  moon.addColorStop(0.6, "rgba(120,150,230,0)");
  c.save();
  c.globalCompositeOperation = "lighter";
  c.fillStyle = moon;
  c.fillRect(-60, -60, W + 120, H + 120);
  c.restore();
  c.fillStyle = "rgba(8,6,22,0.78)";
  c.fillRect(-60, -60, W + 120, H + 120);
}

/** 枕头：鼓鼓的，右边一片阴影，几道褶子，上边一圈荷叶边 */
function drawPillow(c) {
  const outline = [
    [150, 520],
    [540, 490],
    [950, 520],
    [990, 760],
    [960, 1290],
    [540, 1320],
    [110, 1290],
    [90, 760],
  ];
  const shade = [
    [600, 500],
    [990, 520],
    [990, 1320],
    [700, 1330],
  ];
  blob(c, outline, 6602, 3);
  paint(c, "#efe3ea", INK, 6);
  c.save();
  blob(c, outline, 6602, 3);
  c.clip();
  blob(c, shade, 6603, 3);
  paint(c, "rgba(140,110,150,0.25)", null);
  for (let i = 0; i < 4; i++) {
    const fold = [
      [220 + i * 180, 560],
      [260 + i * 170, 900],
      [230 + i * 180, 1250],
    ];
    inkLine(c, fold, 6604 + i, 3, "rgba(150,120,160,0.35)");
  }
  c.restore();
  for (let i = 0; i < 28; i++) {
    const u = i / 28;
    oval(c, 150 + u * 800, 515 - Math.sin(u * Math.PI) * 26, 14, 9, 6610 + i, 0.4);
    paint(c, "#fff8fb", "rgba(0,0,0,0.35)", 2);
  }
}

/** 从画面下边盖上来的粉被子，印着小爱心 */
function drawDuvet(c) {
  const outline = [
    [-80, 1360],
    [300, 1300],
    [700, 1330],
    [1160, 1290],
    [1160, 2000],
    [-80, 2000],
  ];
  blob(c, outline, 6620, 2);
  paint(c, "#d9879f", INK, 6);
  c.save();
  blob(c, outline, 6620, 2);
  c.clip();
  hearts(c, -40, 1340, 1160, 600, 18, 6621);
  for (let i = 0; i < 4; i++) {
    const fold = [
      [100 + i * 260, 1330],
      [140 + i * 250, 1600],
      [120 + i * 260, 1950],
    ];
    inkLine(c, fold, 6630 + i, 4, "rgba(150,60,90,0.4)");
  }
  c.restore();
}

/** 扣着的手机震两下，从第几秒到第几秒 */
const BUZZES = [
  [0, 0.24],
  [0.34, 0.58],
];

/** 手机从第几秒开始翻，到第几秒翻完 */
const FLIP = [0.75, 1.05];

/** 新的评论从第几秒弹下来，到第几秒停住 */
const DROP = [1.05, 1.3];

/** 躺在枕头上的手机的中心，床和镜头都绕着它 */
const LYING_AT = [540, 900];

/** 躺着的手机连外框有多宽、多高 */
const [WIDE, HIGH] = phoneBox({ cx: 540, cy: 900, s: LYING_SIZE })[1];

/** 屏幕朝下的手机：背面、壳边漏出来的一圈光 */
function faceDown(c) {
  c.save();
  c.globalCompositeOperation = "lighter";
  c.shadowColor = "rgba(150,183,255,0.6)";
  c.shadowBlur = 18;
  c.strokeStyle = "rgba(160,190,245,0.32)";
  c.lineWidth = 7;
  rr(c, -WIDE / 2 - 3, -HIGH / 2 - 3, WIDE + 6, HIGH + 6, 58);
  c.stroke();
  c.restore();
  herPhoneBack(c, 0, 0, WIDE, HIGH);
  // 背面朝着黑暗，只有边上漏出来的光照得到它
  c.fillStyle = "rgba(10,8,26,0.42)";
  rr(c, -WIDE / 2, -HIGH / 2, WIDE, HIGH, 55);
  c.fill();
}

/** 手机落在枕头上的影子。width 是翻到这一刻还剩多宽（0 到 1），edge 是侧立起来多少，strength 是影子多浓 */
function phoneShadow(c, width, edge, strength) {
  c.save();
  c.scale(Math.max(0.1, width), 1);
  c.globalAlpha = strength;
  c.shadowColor = "rgba(3,3,12,0.58)";
  c.shadowBlur = 22 + 12 * edge;
  c.shadowOffsetX = 9 + 8 * edge;
  c.shadowOffsetY = 14 + 14 * edge;
  c.fillStyle = "rgba(4,4,14,0.38)";
  rr(c, -WIDE / 2 + 7, -HIGH / 2 + 10, WIDE, HIGH, 55);
  c.fill();
  c.restore();
}

/** 手机下面两个角把枕头压出来的几道淡褶子 */
function creases(c, strength) {
  c.save();
  c.globalAlpha = strength;
  c.lineCap = "round";
  c.lineWidth = 2.2;
  for (const side of [-1, 1])
    for (let i = 0; i < 3; i++) {
      const x = side * (WIDE / 2 - 5),
        y = HIGH / 2 - 84 + i * 19;
      c.strokeStyle = "rgba(10,12,28,0.7)";
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + side * 24, y + 7, x + side * (45 + i * 13), y + 30 + i * 7);
      c.stroke();
    }
  c.restore();
}

/** 手机侧立起来时看得见的金属边。width、edge 同 phoneShadow */
function metalEdge(c, width, edge) {
  const thick = 16 * edge,
    x = (-WIDE / 2) * width;
  const metal = c.createLinearGradient(x - thick, 0, x + thick, 0);
  metal.addColorStop(0, "#554252");
  metal.addColorStop(0.45, "#b09ab5");
  metal.addColorStop(1, "#382c43");
  c.fillStyle = metal;
  rr(c, x - thick / 2, -HIGH / 2 + 7, thick, HIGH - 14, thick / 2);
  c.fill();
}

/** 躺着的手机，0, 0 是它的中心：震动，翻过来，屏幕上弹下来新的评论。u 是切进来几秒，faded 是枕头隐去多少 */
function lyingPhone(c, abs, u, faded) {
  const flip = phase(u, ...FLIP);
  const across = Math.cos(flip * Math.PI); // 1 是背面朝上，-1 是翻过来了
  const width = Math.abs(across) < 0.02 ? 0.02 : across;
  const edge = Math.sin(flip * Math.PI);
  c.rotate(-0.25 + 0.25 * flip);
  phoneShadow(c, Math.abs(width), edge, 1 - faded);
  if (flip < 0.5) creases(c, 0.3 * (1 - 2 * flip));
  if (edge > 0.02) metalEdge(c, Math.abs(width), edge);
  c.scale(width, 1);
  if (across > 0) {
    faceDown(c);
    return;
  }
  c.scale(-1, 1);
  const loose = outOfScreen();
  drawPhone(c, abs, { cx: 0, cy: 0, s: LYING_SIZE }, (p) =>
    newMessageScreen(p, phase(u, ...DROP), { banner: loose.hold(banner), her, him }),
  );
  loose.draw(c);
}

/** 她以为已经没事了。手机在黑里震两下，镜头跟着一惊，慢慢凑近；翻过来，屏幕照亮枕头，镜头离开床，迎着手机冲上去 */
function litAgain(c, abs) {
  const u = abs - EV.litAgain; // 切进来几秒
  const cut = EV.newAccount;
  const start = BUZZES.reduce(
    (most, [at]) => Math.max(most, u < at ? 0 : Math.exp(-(u - at) / 0.09)),
    0,
  );
  const creep = (1 + 0.25 * easeInOut(phase(u, 0, cut - EV.litAgain))) * (1 + 0.03 * start);
  const rush = abs >= cut - RISE_BEFORE ? rushToMessage(abs, EV.litAgain, cut) : null;
  const look = () =>
    rush
      ? camera(c, ...LYING_AT, rush.s / LYING_SIZE, 0, rush.cx - 540, rush.cy - 900)
      : camera(c, ...LYING_AT, creep);
  // 枕头隐去，换成虚着的房间
  const faded = easeInOut(phase(abs, cut - 0.3, cut));
  const shaking = BUZZES.reduce(
    (most, [from, to]) =>
      Math.max(most, u >= from && u < to ? 1 - (0.4 * (u - from)) / (to - from) : 0),
    0,
  );
  const x = 540 + (shaking > 0 ? Math.sin(abs * 90) * 6 * shaking : 0);
  const flip = phase(u, ...FLIP);
  c.save();
  look();
  c.save();
  camera(c, ...LYING_AT, BED_SIZE);
  bedFromAbove(c);
  c.restore();
  // 手机照在枕头上的光：扣着时是一圈，翻过来就铺开
  phone(c, LYING_AT, [WIDE, HIGH], (k) => {
    k.save();
    k.globalCompositeOperation = "lighter";
    glow(k, x, 900, 430 + 380 * flip, "rgba(110,140,230,0.55)", 0.7 + 0.3 * flip);
    k.restore();
  });
  c.restore();
  if (faded > 0) {
    c.save();
    c.globalAlpha = faded;
    roomBokeh(c, abs, { dark: 0.6 });
    c.restore();
  }
  c.save();
  look();
  phone(c, LYING_AT, [WIDE, HIGH], (k) => {
    k.save();
    k.translate(x, 900);
    lyingPhone(k, abs, u, faded);
    k.restore();
  });
  c.restore();
}

stage(EV.litAgain, (ctx, abs) => {
  if (abs < EV.newAccount) litAgain(ctx, abs);
  else newMessage(ctx, abs, EV.newAccount, { phone, banner, box, her, him });
});
