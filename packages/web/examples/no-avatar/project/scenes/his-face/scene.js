// 岗亭的桌上，手机亮了：她的回复。他看着那句话，愣住，捂着嘴流泪，又笑了。
import { boothFront, boothFrontDesk, deskTop } from "../../code/booth.js";
import { chatBanner } from "../../code/chat-app.js";
import { phoneContact } from "../../code/desk-detail.js";
import {
  backOut,
  blurred,
  camera,
  easeInOut,
  easeOut,
  glow,
  litFigure,
  onScreen,
  shake,
} from "../../code/draw.js";
import { dadWithPhone, FACE_AT, faceZoom, phoneShift, photoOnDesk } from "../../code/his-face.js";
import { aim, aimLerp, chatPlacement, darkRound, drawPhone } from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { SH, SW } from "../../code/phone.js";
import { guideBox } from "../../code/screen-parts.js";
import { actor, person, stage } from "../../code/stage.js";
import { DAD_CALLS_HER, DATE_LINE, REPLY, REPLY_TIME } from "../../code/story.js";
import { EV } from "../../code/timing.js";
import { dadLock } from "../../code/wallpaper.js";

const dad = person("dad", "爸爸", { who: "dad" });
const phone = actor("phone", "他的手机");
const youngDad = person("youngDad", "锁屏照片里年轻的爸爸", { who: "dad" });
const littleShe = person("littleShe", "锁屏照片里小时候的她", { who: "girl" });

/** 桌上压着的三张照片，和它们的 [x, y, 转多少, 大小, 哪一张] */
const PRINTS = [
  [actor("photoLittle", "桌上她小时候的照片"), [173, 1264, -0.115, 1.18, 0]],
  [actor("photoGrowing", "桌上她长大一点的照片"), [910, 1324, 0.095, 1.18, 1]],
  [actor("photoSchool", "桌上她穿校服的照片"), [866, 226, 0.145, 1.1, 2]],
];

/** 他的手机躺在桌上的位置 */
const ON_DESK = { cx: 540, cy: 880, s: 0.92, rot: 0.06 };

/** 他的头在哪里 */
const DAD = [540, 600];

/** 他画多大 */
const DAD_S = 1.42;

/** 他看到那句话以后，第几秒开始流泪 */
const CRY = 0.6;

/** 第几秒笑出来 */
const LAUGH = 1.5;

/** 第几秒镜头停下 */
const REST = 2.17;

/** 躺在桌上的手机：锁屏亮着，她的消息从上面落下来，手机一震，消息外面荡开两圈黄光 */
function phoneOnDesk(c, abs, loose) {
  const drop = EV.hisBanner;
  const { cx, cy, s } = ON_DESK;
  phone(c, [cx, cy], [(SW + 52) * s, (SH + 52) * s], (k) => {
    if (loose) phoneContact(k, 1, true);
    const lit = easeOut(phase(abs, drop, drop + 0.3));
    if (lit > 0) glow(k, cx, cy - 200, 700, "rgba(255,200,140,0.22)", lit);
    const screen = (p) => {
      const words = { time: REPLY_TIME, date: DATE_LINE };
      dadLock(p, words, { dad: youngDad, she: littleShe });
      chatBanner(p, phase(abs, drop, drop + 0.25), DAD_CALLS_HER, REPLY, true);
      guideBox(p, 18, 70, SW - 36, 195, { ring: phase(abs, drop + 0.14, drop + 0.8) });
    };
    const buzz = abs > drop && abs < drop + 0.4 ? 1 - (abs - drop) / 0.4 : 0;
    drawPhone(k, abs, ON_DESK, screen, { old: true, buzz });
  });
}

/** 俯拍桌面：开头他的手机正好在上一个场景里她的手机的位置，镜头退开；消息落下来，镜头猛地凑过去 */
function deskFromAbove(c, abs) {
  const drop = EV.hisBanner;
  const reveal = easeInOut(phase(abs, EV.hisPhone, EV.hisPhone + 0.22));
  const surprise = backOut(phase(abs, drop + 0.04, drop + 0.2));
  const creep = phase(abs, drop + 0.2, EV.hisFace);
  const wide = aimLerp(chatPlacement(EV.hisPhone), ON_DESK, reveal);
  const seen = aimLerp(wide, aim(300, 167, 540, 700, 1.3), surprise);
  // 手机不动，动的是镜头：让躺在桌上的手机正好落在画面的 seen 那里
  c.save();
  camera(
    c,
    ON_DESK.cx,
    ON_DESK.cy,
    (seen.s * (1 + 0.04 * creep)) / ON_DESK.s,
    seen.rot - ON_DESK.rot,
    seen.cx - ON_DESK.cx,
    seen.cy - ON_DESK.cy,
  );
  // 照片或手机挪开以后，桌子上不画它们和它们的影子，下面单独画
  const loose = phone.moved() || PRINTS.some(([print]) => print.moved());
  deskTop(
    c,
    abs,
    loose
      ? { photos: false, phoneLight: 0, phoneResting: false }
      : { phoneLight: 1, phoneResting: true },
  );
  for (const [print, spot] of PRINTS) photoOnDesk(c, print, spot, loose);
  phoneOnDesk(c, abs, loose);
  c.restore();
}

/** 他看到那句话以后 u 秒的神情：愣住，流泪，笑出来 */
function feeling(u) {
  if (u < CRY) return { eyes: "wide", brows: "up", mouth: "o" };
  if (u < LAUGH) return { eyes: "teary", brows: "sad", mouth: "wobble" };
  return { eyes: "happy", mouth: "laugh" };
}

/** 岗亭里的他，捧着手机。右手离开手机捂住嘴，笑出来时再放回去；笑得肩膀一抖一抖 */
function litDad(c, u, release) {
  const cover =
    easeOut(phase(u, CRY + 0.02, 0.9)) * (1 - easeInOut(phase(u, LAUGH - 0.08, LAUGH + 0.2)));
  const laugh = phase(u, LAUGH, LAUGH + 0.12);
  const at = [DAD[0], DAD[1] - 7 * laugh * Math.abs(Math.sin((u - LAUGH) * 13))];
  // 只剩左手拿着时，手机低一点
  const held = {
    x: -10 + 12 * cover,
    y: 420 + 60 * cover,
    width: 150 - 10 * cover,
    height: 270 - 10 * cover,
  };
  const pose = dad.mood({
    coat: true,
    frontDetails: true,
    screenReflection: 0.65 - 0.35 * cover,
    ...feeling(u),
    arms: cover > 0 ? "mouth" : "phone",
    mouthK: cover,
    tears: phase(u, 0.7, 1.4),
    tilt: u < LAUGH ? 0.03 : -0.05,
  });
  const lit = (k) => {
    const [dx, dy] = phoneShift(k, phone, at, DAD_S, held);
    litFigure(k, (q) => dadWithPhone(q, dad, phone, at, DAD_S, pose, held), {
      shade: 0.35,
      shadeCol: "rgb(12,27,39)",
      lights: [
        { x: 535 + dx, y: 815 + dy, r: 320, rgb: "149,190,210", a: 0.25 - 0.07 * cover },
        { x: 535 + dx, y: 1180 + dy, r: 215, rgb: "144,183,201", a: 0.1 },
        { x: 865, y: 555, r: 480, rgb: "245,178,106", a: 0.19 + 0.12 * laugh },
      ],
      rim: {
        ux: 1,
        uy: -0.4,
        rgb: "245,190,123",
        a: 0.34 + 0.09 * laugh + 0.08 * release,
        width: 5,
      },
    });
  };
  dad(c, DAD, DAD_S, lit, 630);
}

/** 他的脸：镜头一顶，慢慢推向流泪的眼睛，四周暗下去；笑出来时退回一点，背后的灯亮起来 */
function hisFace(c, abs) {
  const u = abs - EV.hisFace;
  const zoom = faceZoom(u);
  const tears = easeInOut(phase(u, CRY, LAUGH));
  const release = easeInOut(phase(u, LAUGH, REST));
  const [jx, jy] = u < 0.35 ? shake(abs, 8 * Math.exp(-u / 0.1), 21) : [0, 0];
  // 墙离得远，动得少
  const view = (depth) =>
    camera(c, FACE_AT[0], FACE_AT[1], 1 + (zoom - 1) * depth, 0, jx * depth, jy * depth);
  c.save();
  view(0.45);
  boothFront(c, abs, { blur: 3.5 + 2.5 * tears - 1 * release, clock: 2.9 });
  if (release > 0) glow(c, 865, 520, 620, "rgba(255,190,120,0.18)", release);
  c.restore();
  c.save();
  view(1);
  litDad(c, u, release);
  blurred(c, onScreen(c, 0.7), (k) => boothFrontDesk(k, abs), "front desk");
  c.restore();
  darkRound(c, 0.4 * tears * (1 - 0.6 * release), 540, 640);
}

stage(EV.hisPhone, (ctx, abs) => {
  if (abs < EV.hisFace) deskFromAbove(ctx, abs);
  else hisFace(ctx, abs);
});
