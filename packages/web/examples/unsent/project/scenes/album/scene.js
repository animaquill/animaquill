// 他还是忍不住翻她的相册，一张一张看着她笑。屏幕暗下去，黑屏上映出他自己的脸。
import { herAlbum } from "../../code/album.js";
import { standingLegs } from "../../code/class.js";
import { classmate } from "../../code/classmate.js";
import {
  bloom,
  blurred,
  camera,
  easeOut,
  fillBg,
  filtered,
  glow,
  litFigure,
  rootScale,
  vgrad,
} from "../../code/draw.js";
import { profileScreen } from "../../code/her-profile.js";
import { HIS_SIT, hisBokeh, hisDuvet, hisPhoneBack, hisRoom } from "../../code/his-room.js";
import { armsInFront, crossedLegs, holdPhone } from "../../code/in-bed.js";
import { drawKid } from "../../code/kid.js";
import { drawPhone, phoneBox, vignette } from "../../code/lens.js";
import { lerp, phase, smooth } from "../../code/math.js";
import { SH, SW } from "../../code/phone.js";
import {
  FACE_FROM,
  FACE_ON_FRAME,
  FACE_ON_SCREEN,
  FACE_SIZE,
  PORTRAIT_FROM,
  portraitScale,
} from "../../code/portrait.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { REST_R } from "../../code/story.js";
import { BAR, beatAt, EV } from "../../code/timing.js";

const he = person("he", "他");
const she = person("she", "她", { who: "girl" });
const mei = classmate("mei", "小美");
const qi = classmate("qi", "小琪");

const teas = [
  actor("meiTea", "小美的奶茶"),
  actor("herTea", "她的草莓奶茶"),
  actor("qiTea", "小琪的奶茶"),
];

const phone = actor("phone", "他的手机");

/** 他每次往后翻一张的时刻，最后停在她的头像上 */
const FLICKS = [beatAt(33), beatAt(34), beatAt(35)];

/** 翻一张用几秒 */
const FLICK = 0.22;

/** 她的每张照片照出来的光：教室的太阳、晚上的奶茶店、楼顶的蓝天、向日葵 */
const PHOTO_LIGHT = ["255,226,184", "255,184,140", "170,212,255", "255,212,120"];

/** 屏幕开始变黑、完全黑下来 */
const FADE = [19.33, 19.75];

/** 在黑屏里看见自己以后，他从这时起垂下眼睛 */
const LOOK_AWAY = [20.55, 20.9];

/** 他捧着的手机在这里，0, 0 是他的头，单位和 drawKid 一样 */
const PHONE_AT = [0, 236];

/** 手机上沿的中间，照片的光从这里照到他脸上 */
const PHONE_TOP = [0, PHONE_AT[1] - 92];

/** 他的脸停在画面的这个高度 */
const FACE_Y = 790;

/** 翻到第几张了，从 0 数，翻的时候是小数 */
const albumAt = (abs) => FLICKS.reduce((n, t) => n + smooth(phase(abs, t, t + FLICK)), 0);

/** 翻到 album 时照片照出来的光，翻的时候两张的颜色慢慢换 */
function photoLight(album) {
  const i = Math.min(2, Math.floor(album));
  const [from, to] = [PHOTO_LIGHT[i], PHOTO_LIGHT[i + 1]].map((rgb) => rgb.split(",").map(Number));
  return from.map((v, k) => Math.round(v + (to[k] - v) * (album - i))).join(",");
}

/** 翻照片的手指，从右边划到左边 */
function flickThumb(abs) {
  const flick = FLICKS.find((t) => abs > t - 0.05 && abs < t + FLICK + 0.02);
  return flick === undefined
    ? { ...REST_R, touch: 0 }
    : { x: lerp(470, 130, smooth(phase(abs, flick, flick + FLICK))), y: 560, touch: 1 };
}

/** 照片里的她。翻的时候两张照片里都有她，缩放和转动各绕各的中心。 */
const herInPhoto = Object.assign(
  (c, at, s, draw, down = 480) => {
    const [x, y] = she.middle(at, s, down);
    const centre = { x, y };
    const home = c.getTransform().transformPoint(centre);
    const own = (k) => {
      const now = k.getTransform();
      const here = now.transformPoint(centre);
      const dx = home.x + she.value("x") * rootScale() - here.x;
      const dy = home.y + she.value("y") * rootScale() - here.y;
      k.setTransform(new DOMMatrix().translate(dx, dy).multiply(now));
    };
    she(
      c,
      at,
      s,
      (k) => {
        if (she.moved()) own(k);
        draw(k);
      },
      down,
      850,
    );
  },
  { mood: she.mood, moved: she.moved },
);

/** 头像里的她。挪开以后，照片下沿挡住的裙子和腿也画出来。 */
const herInPortrait = Object.assign(
  (c, at, s, draw, down) =>
    herInPhoto(
      c,
      at,
      s,
      (k) => {
        if (she.moved()) standingLegs(k, ...at, s, true);
        draw(k);
      },
      down,
    ),
  { mood: she.mood, moved: she.moved },
);

/** 她的主页，album 是翻到第几张 */
const herProfile = (c, abs, album) =>
  profileScreen(c, abs, {
    photos: herAlbum({ she: herInPhoto, mei, qi, teas, sign: aq.param("sign") }),
    at: album,
    she: herInPortrait,
    time: aq.param("time"),
  });

/** 黑暗里他又把手机举了起来，在她的主页翻照片，镜头跟着凑近一点 */
function lookThrough(c, abs) {
  const album = albumAt(abs);
  const rise = 1 - easeOut(phase(abs, BAR(8), BAR(8) + 0.3));
  const lean = smooth(phase(abs, BAR(8) + 0.2, FACE_FROM));
  const p = {
    cx: 540,
    cy: 1000 - 30 * lean + 520 * rise * rise,
    s: 1.16 + 0.07 * lean,
    rot: -0.02 + 0.04 * rise,
  };
  hisBokeh(c, abs, { dark: 0.85, shift: [0, 160 * rise] });
  phone(c, ...phoneBox(p), (d) =>
    drawPhone(d, abs, p, (k) => herProfile(k, abs, album), {
      thumbs: [flickThumb(abs)],
      halo: 1,
      haloRgb: photoLight(album),
      glare: 40,
    }),
  );
  vignette(c, 0.3, 540, 900, 380, 1200);
}

/** 他的脸，只有她的照片照着：翻一张，光变一次。翻到向日葵时他笑了一下，还是难过的。 */
function litByPhotos(c, abs) {
  const rgb = photoLight(albumAt(abs));
  const push = smooth(phase(abs, FACE_FROM, PORTRAIT_FROM));
  const warm = smooth(phase(abs, FLICKS[2], FLICKS[2] + 0.3));
  const z = 1.7 + 0.12 * push;
  const { x: hx, y: hy, s } = HIS_SIT;
  // 关了灯的房间虚着，推近时只跟着动一半
  fillBg(c, "#0c0f1f");
  blurred(
    c,
    1.6 + 0.9 * (z - 1.6),
    (b) => {
      camera(b, hx, hy, 1 + (z - 1) * 0.62, 0, 540 - hx, FACE_Y - hy);
      hisRoom(b, abs, { lamp: 0, lights: 0.25 });
    },
    "albumRoom",
  );
  c.save();
  camera(c, hx, hy, z, 0, 540 - hx, FACE_Y - hy);
  /** 光从手机的上沿照出来，手机挪到哪里就从哪里照 */
  const lightFrom = (k) => {
    const [x, y] = carried(k, phone, PHONE_AT, PHONE_TOP, s);
    return [hx + x * s, hy + y * s];
  };
  // 挪开以后被子留在床上，他整个人在被子前面
  if (he.moved()) hisDuvet(c, 1, 0, true);
  /** 画他，照上照片的光。armsOnly 时只画伸向手机的胳膊 */
  const figure = (d, armsOnly) => {
    const [x, y] = lightFrom(d);
    const pose = {
      body: "bust",
      ...he.mood({
        eyes: "open",
        brows: "sad",
        mouth: warm > 0.5 ? "smile" : "flat",
        look: [0, 0.62],
      }),
      blush: 0.25 * warm,
      ...holdPhone(d, phone, s, hisPhoneBack),
      ...(he.moved() && { holding: crossedLegs("he") }),
    };
    const draw = armsOnly ? armsInFront : drawKid;
    litFigure(d, (k) => draw(k, hx, hy, s, pose), {
      shade: 0.55,
      shadeCol: "rgb(12,14,40)",
      lights: [{ x, y, r: 310, rgb, a: 0.8 }],
      rim: { ux: 1, uy: -0.35, rgb: "160,185,255", a: 0.55, width: 8 },
    });
  };
  he(c, [hx, hy], s, (d) => figure(d, false));
  if (!he.moved()) hisDuvet(c, 1, 0, true);
  // 手机挪开以后，它和拿着它的手在脸和被子的前面
  if (phone.moved()) he(c, [hx, hy], s, (d) => figure(d, true));
  // 手机的光也落在他面前的被子上
  he(c, [hx, hy], s, (d) => {
    d.globalCompositeOperation = "screen";
    glow(d, ...lightFrom(d), 150, `rgba(${rgb},${(0.3 + 0.1 * warm).toFixed(3)})`);
  });
  c.restore();
  vignette(c, 0.45, 540, FACE_Y + 120, 360, 1250);
}

/** 黑屏里他的倒影，灰灰的，胸口往下融进黑里。away 是他垂下眼睛多少，alpha 是映得多清楚。 */
function hisReflection(c, away, alpha) {
  const at = [SW / 2, FACE_ON_SCREEN];
  const pose = he.mood({
    body: "bust",
    eyes: "sad",
    brows: away > 0.5 ? "sad" : "worried",
    mouth: away > 0.5 ? "frown" : "flat",
    look: [0, -0.1 + 1.0 * away],
    headY: 14 * away,
  });
  // 先整个画好再淡淡地叠上去，衣服才不会透出后面的线
  filtered(
    c,
    "grayscale(0.8) brightness(0.8)",
    (b) =>
      he(
        b,
        at,
        FACE_SIZE,
        (k) => {
          drawKid(k, ...at, FACE_SIZE, pose);
          k.globalCompositeOperation = "destination-out";
          k.fillStyle = vgrad(k, 690, 880, [
            [0, "rgba(0,0,0,0)"],
            [1, "rgba(0,0,0,1)"],
          ]);
          k.fillRect(-SW, 700, 3 * SW, SH);
          k.globalCompositeOperation = "source-over";
        },
        330,
      ),
    "reflection",
    alpha,
  );
}

/** 从玻璃上慢慢划过去的一道反光 */
function glassGlare(c, abs) {
  const x = -320 + 760 * phase(abs, 19.6, EV.mirrorEnd);
  c.fillStyle = "rgba(255,255,255,0.07)";
  c.beginPath();
  c.moveTo(x + 160, 0);
  c.lineTo(x + 300, 0);
  c.lineTo(x + 40, SH);
  c.lineTo(x - 100, SH);
  c.fill();
}

/** 黑屏上的一层微光，和角上映出来的窗。out 是屏幕黑了多少。 */
function blackGlass(c, out) {
  const sheen = c.createLinearGradient(0, 0, SW * 0.7, SH * 0.45);
  sheen.addColorStop(0, `rgba(255,255,255,${(0.09 * out).toFixed(3)})`);
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = sheen;
  c.fillRect(0, 0, SW, SH);
  c.strokeStyle = `rgba(170,190,255,${(0.16 * out).toFixed(3)})`;
  c.lineWidth = 6;
  c.strokeRect(430, 70, 120, 170);
  c.beginPath();
  c.moveTo(490, 70);
  c.lineTo(490, 240);
  c.moveTo(430, 150);
  c.lineTo(550, 150);
  c.stroke();
}

/** 她的头像铺满画面；屏幕自己暗下去，他的脸从同一个地方浮出来；他不敢看自己，垂下了眼睛 */
function portraitToReflection(c, abs) {
  const out = smooth(phase(abs, ...FADE));
  const clear = 0.36 * smooth(phase(abs, 19.4, 19.9)) + 0.3 * smooth(phase(abs, 20.15, 20.6));
  const away = smooth(phase(abs, ...LOOK_AWAY));
  const s = portraitScale(abs);
  const p = { cx: 540, cy: FACE_ON_FRAME + (SH / 2 - FACE_ON_SCREEN) * s, s, rot: 0 };
  hisBokeh(c, abs, { dark: 0.85 + 0.1 * out });
  const screen = (k) => {
    if (out < 1) herProfile(k, abs, 3);
    if (out > 0) {
      k.fillStyle = `rgba(5,5,8,${out.toFixed(3)})`;
      k.fillRect(0, 0, SW, SH);
    }
    if (clear > 0) {
      hisReflection(k, away, clear);
      glassGlare(k, abs);
    }
    if (out > 0) blackGlass(k, out);
  };
  phone(c, ...phoneBox(p), (d) =>
    drawPhone(d, abs, p, screen, { halo: 1 - 0.75 * out, haloRgb: PHOTO_LIGHT[3], glare: 40 }),
  );
  // 四周往他身上收拢
  const close = smooth(phase(abs, 19.9, EV.mirrorEnd));
  vignette(c, 0.3 + 0.45 * close, 540, FACE_ON_FRAME + 40, 280, 1050);
}

stage(BAR(8), (ctx, abs) => {
  if (abs < FACE_FROM) lookThrough(ctx, abs);
  else if (abs < PORTRAIT_FROM) litByPhotos(ctx, abs);
  else portraitToReflection(ctx, abs);
  bloom(ctx, 0.22, 24);
});
