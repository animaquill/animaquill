// 黑暗里她的手机亮了：多穿点。她从被子里探出头，盯着那三个字，镜头推进屏幕里。
import {
  blob,
  camera,
  easeOut,
  glow,
  inkLine,
  litFigure,
  paint,
  poly,
  rr,
  shake,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { aimLerp } from "../../code/lens.js";
import { INK } from "../../code/look.js";
import { phase } from "../../code/math.js";
import { closeOnWords, herBannerScreen } from "../../code/message.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import { herPhone } from "../../code/video-app.js";
import { bearOnBed, fromHer, hearts, herRoomSnow, roomBokeh } from "../../code/world.js";

const she = person("she", "她", { who: "girl" });
const phone = actor("phone", "她的手机");
const lamp = actor("lamp", "台灯");
const bear = actor("bear", "小熊", {}, { round: true });
const banner = actor("banner", "弹下来的提醒");
const photoHer = person("photoHer", "她和男朋友合照里的她", { who: "girl" });
const photoHim = person("photoHim", "她和男朋友合照里的他");

/** 她的头在这么靠右的地方 */
const HEAD_X = 300;

/** 她的大小，单位和 drawKid 一样 */
const HEAD_S = 0.95;

/** 手柄的框要套住她和鼓起来的那团被子：照这样大的一个头、在这里算（见 person），down 是框到头的中心下面多远 */
const WITH_DUVET = { at: [316, 940], s: 2, down: 128 };

/** 手机躺在枕头上，中心在这里 */
const ON_PILLOW = [452, 792];

/** 躺着的手机，宽和高 */
const LYING = [116, 52];

/** 盖着她的被子，鼓起来的一团 */
const MOUND = [
  [-80, 880],
  [80, 820],
  [260, 800],
  [430, 840],
  [600, 920],
  [660, 1100],
  [640, 1200],
  [-80, 1200],
];

/** 躺在枕头上的手机，屏幕朝上。lit 是 1 时亮着，照亮周围 */
function lyingPhone(c, lit) {
  c.save();
  c.translate(...ON_PILLOW);
  c.rotate(-0.12);
  rr(c, -LYING[0] / 2, -LYING[1] / 2, ...LYING, 10);
  c.fillStyle = lit > 0 ? "#cfe0ff" : "#16161c";
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = INK;
  c.stroke();
  c.restore();
  if (lit > 0) glow(c, 452, 780, 360, "rgba(170,195,255,0.75)", lit);
}

/** 被子的一团：小白心、褶子，手机的光照在 shine 那一角 */
function duvetMound(c, lit, shine) {
  blob(c, MOUND, 6710, 2.4);
  paint(c, "#c97d95", INK, 6);
  c.save();
  blob(c, MOUND, 6710, 2.4);
  c.clip();
  hearts(c, -60, 820, 720, 380, 12, 6711, 0.6);
  const fold = (points, seed) => inkLine(c, points, seed, 4, "rgba(120,50,80,0.45)");
  fold(
    [
      [120, 850],
      [200, 1000],
      [180, 1180],
    ],
    6712,
  );
  fold(
    [
      [380, 860],
      [430, 1020],
    ],
    6713,
  );
  glow(c, shine[0], shine[1], 300, "rgba(170,195,255,0.35)", lit);
  c.fillStyle = "rgba(10,6,24,0.35)";
  c.fillRect(-160, 780, 840, 440);
  c.restore();
}

/** 关了灯的床：枕头、手机、缩在被子里的她。peek 0 到 1 是头探出来多少，lit 是手机亮不亮 */
function darkBed(c, abs, peek, lit) {
  const room = { lamp: 0, lampStand: lamp, bear, bearLater: true };
  herRoomSnow(c, abs, room);
  const pillow = [
    [40, 760],
    [440, 740],
    [470, 860],
    [30, 880],
  ];
  blob(c, pillow, 6701, 2);
  paint(c, "#cfc2d8", INK, 5);
  const lying = () => phone(c, ON_PILLOW, LYING, (k) => lyingPhone(k, lit));
  if (!phone.moved()) lying();

  // 她和被子一起动；手机的光从手机那里照过来，谁挪了都对得上
  const place = (draw) => she(c, WITH_DUVET.at, WITH_DUVET.s, draw, WITH_DUVET.down);
  const light = fromHer(c, she, place, carried(c, phone, ON_PILLOW, [452, 780]));
  const pose = she.mood({
    who: "girl",
    outfit: "pajamas",
    body: "head",
    eyes: peek > 0.5 ? "wide" : "tired",
    look: [0.6, 0.5],
  });
  const sheAndDuvet = () =>
    place((k) => {
      litFigure(k, (g) => drawKid(g, HEAD_X, 860 - 110 * peek, HEAD_S, pose), {
        shade: 0.35,
        shadeCol: "rgb(20,14,40)",
        lights: [{ x: light[0], y: light[1], r: 420, rgb: "175,200,255", a: 0.55 * lit }],
        rim: { ux: light[0] < HEAD_X ? -1 : 1, uy: 0.3, rgb: "190,210,255", a: 0.5 * lit },
      });
      duvetMound(k, lit, [light[0] + 18, light[1] + 80]);
    });
  // 床沿。她和被子挪开以后搭在床沿外面，不会从它下面又冒出来
  if (!she.moved()) sheAndDuvet();
  const bedFront = [
    [-60, 1190],
    [700, 1200],
    [700, 1300],
    [-60, 1290],
  ];
  poly(c, bedFront, 6720, 1.2);
  paint(c, "#3d3048", INK, 6);
  if (she.moved()) sheAndDuvet();
  bearOnBed(c, room);
  if (phone.moved()) lying(); // 拖到哪里都在她和被子前面
}

/** 屏幕一亮，镜头一震；她探出头来，镜头慢慢凑近她和手机 */
function peeksOut(c, abs) {
  const t = abs - EV.message;
  const lit = abs >= EV.phoneOn ? 1 : 0;
  const kick = lit ? Math.exp(-(abs - EV.phoneOn) / 0.1) : 0;
  const [jx, jy] = kick > 0.02 ? shake(abs, 9 * kick, 16) : [0, 0];
  const creep = phase(t, 0.12, 0.8);
  camera(
    c,
    300,
    760,
    1.35 * (1 + 0.035 * kick) * (1 + 0.14 * creep),
    0,
    -84 + 70 * creep + jx,
    120 - 20 * creep + jy,
  );
  darkBed(c, abs, easeOut(phase(t, 0.35, 0.75)), lit);
  if (lit)
    phone(c, ON_PILLOW, LYING, (k) =>
      glow(k, 452, 790, 420, "rgba(190,210,255,0.5)", Math.exp(-(abs - EV.phoneOn) / 0.18)),
    );
}

/** 她歪着头看那三个字，镜头越推越快，最后停在三年前那一段接上的地方 */
function divesIn(c, abs) {
  const puzzled = easeOut(phase(abs, EV.readIt, EV.readIt + 0.2));
  const dive = Math.pow(phase(abs, EV.readIt + 0.14, EV.rewind), 2.2);
  roomBokeh(c, abs, { dark: 0.85 + 0.1 * dive });
  const whole = { cx: 540, cy: 930, s: 1 + 0.06 * puzzled, rot: 0.05 * puzzled };
  const at = aimLerp(whole, closeOnWords(), dive);
  herPhone(c, abs, at, phone, (p, hold) =>
    herBannerScreen(p, abs, { banner: hold(banner), her: photoHer, him: photoHim }),
  );
}

stage(EV.message, (ctx, abs) => {
  if (abs < EV.readIt) peeksOut(ctx, abs);
  else divesIn(ctx, abs);
});
