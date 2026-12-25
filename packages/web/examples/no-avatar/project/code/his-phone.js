// 他的手机，屏幕上是她和男朋友的合照。穿过雪夜的结尾和下一个镜头接着演它，后面岗亭里几个镜头的手机上也是这张照片。
import { boothBack } from "./booth.js";
import { HER_FACE } from "./couple-photo.js";
import { blurred, easeInOut, easeOut, onScreen } from "./draw.js";
import {
  COOL,
  drawPhone,
  halo,
  lerpRgb,
  overScreen,
  phoneVignette,
  touchDots,
  WARM,
} from "./lens.js";
import { phase } from "./math.js";
import { SH, statusBar, SW } from "./phone.js";
import { couplePhoto } from "./photos.js";
import { carried } from "./stage.js";
import { LATER_TIME } from "./story.js";
import { EV } from "./timing.js";

/** 他看着整张照片，看了多久：0 是刚看到，1 是伸手放大之前 */
export const heartache = (abs) => easeInOut(phase(abs, EV.arrive, EV.miss));

/** 照片放大到她的脸以后，想她想得多深：0 到 1 */
export const missing = (abs) => easeInOut(phase(abs, EV.miss, EV.miss + 0.9));

/** 两根手指从 EV.miss 起，用这么多秒把照片撑开 */
const PINCH = 0.62;

/** 整张照片摆在屏幕的这里：左、上、宽、高。比屏幕宽，两边裁掉 */
const PHOTO_BOX = [-180, 0, 960, 1280];

/** 他手机上的照片：先看整张，再放大到她的笑脸，慢慢凑近。people 是能拖的她和他，见 couplePhoto */
export function hisPost(p, abs, people) {
  const linger = easeOut(phase(abs, EV.miss + PINCH, EV.miss + 2.4));
  const zoom =
    (1 + 0.06 * heartache(abs)) *
    Math.pow(1.9 / 1.06, easeInOut(phase(abs, EV.miss, EV.miss + PINCH))) *
    (1 + 0.06 * linger);
  const [x, y, w, h] = PHOTO_BOX;
  p.save();
  // 绕着她的脸放大，边放大边把脸带到屏幕中间
  const faceX = x + w * HER_FACE[0],
    faceY = y + h * HER_FACE[1];
  const k = Math.min(1, (zoom - 1) / 0.8);
  p.translate(faceX + (300 - faceX) * k, faceY + (560 - faceY) * k);
  p.scale(zoom, zoom);
  p.translate(-faceX, -faceY);
  couplePhoto(people)(p, x, y, w, h);
  p.restore();
  // 顶上压暗一条，看得清时间；底下两个点是第几张
  const g = p.createLinearGradient(0, 0, 0, 180);
  g.addColorStop(0, "rgba(0,0,0,0.45)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  p.fillStyle = g;
  p.fillRect(0, 0, 600, 180);
  statusBar(p, { time: LATER_TIME, battery: 0.3 });
  for (let i = 0; i < 2; i++) {
    p.fillStyle = i === 0 ? "#fff" : "rgba(255,255,255,0.45)";
    p.beginPath();
    p.arc(285 + i * 30, 1230, 7, 0, Math.PI * 2);
    p.fill();
  }
}

/** 手机在画面的哪里 */
export const PHONE_AT = { cx: 540, cy: 860, s: 1 };

/** 手机连边框有多宽、多高 */
const PHONE_SIZE = [SW + 52, SH + 52];

/** 他的手机立在岗亭的桌上，中心在 cx, cy，s 是它在岗亭里的大小。镜头对准它，放大到眼前这么大 */
export const IN_BOOTH = { cx: 700, cy: 1010, s: 0.3 };

/** 背后的岗亭虚多少 */
export const BOOTH_BLUR = 9;

/** 背后的岗亭多亮：他看得越久越暗 */
export const boothLight = (abs) => 0.55 - 0.05 * heartache(abs) - 0.08 * missing(abs);

/** 四周暗下来多少 */
export const darkEdges = (abs) => 0.22 * heartache(abs) + 0.3 * missing(abs);

/** 屏幕四周的光多强 */
export const haloStrength = (abs) => 1 + 0.25 * missing(abs);

/** 背后虚着的岗亭 */
function boothBehind(c, abs) {
  c.save();
  c.translate(PHONE_AT.cx, PHONE_AT.cy);
  c.scale(1 / IN_BOOTH.s, 1 / IN_BOOTH.s);
  c.translate(-IN_BOOTH.cx, -IN_BOOTH.cy);
  blurred(
    c,
    onScreen(c, BOOTH_BLUR),
    (k) => boothBack(k, abs, { lonely: true }),
    "booth behind",
    1,
    "source-over",
    ` brightness(${boothLight(abs).toFixed(3)})`,
  );
  c.restore();
}

/** 两根手指撑开照片时的中心，在屏幕的这里 */
const PINCH_AT = [300, 480];

/** 两根手指：从中心往左上、右下撑开 */
function pinch(p, abs, fingers) {
  const start = EV.miss,
    end = EV.miss + PINCH;
  if (!fingers || abs <= start - 0.05 || abs >= end + 0.05) return;
  const k = phase(abs, start, end);
  const dx = 60 + 90 * k,
    dy = 40 + 60 * k;
  const [x, y] = PINCH_AT;
  fingers(p, PINCH_AT, [2 * dx + 80, 2 * dy + 80], (q) =>
    touchDots(q, [
      { x: x - 60 - 90 * k, y: y - 40 - 60 * k, k: 1 },
      { x: x + 60 + 90 * k, y: y + 40 + 60 * k, k: 1 },
    ]),
  );
}

/**
 * 近看他的手机：他看着整张合照，然后两根手指放大到她的脸，屏幕的光变暖，四周暗下来。
 * phone、fingers 是场景里建的 actor，her、him 是照片里的她和他（person）。演不到放大照片那一刻的，不用给 fingers。
 */
export function closeOnHisPhone(c, abs, { phone, fingers, her, him }) {
  boothBehind(c, abs);
  const at = [PHONE_AT.cx, PHONE_AT.cy];
  phoneVignette(c, darkEdges(abs), ...carried(c, phone, at, at));
  phone(c, at, PHONE_SIZE, (k) => {
    halo(k, PHONE_AT, haloStrength(abs), lerpRgb(COOL, WARM, missing(abs)));
    drawPhone(k, abs, PHONE_AT, (p) => hisPost(p, abs, { her, him }), { old: true });
    overScreen(k, PHONE_AT, (p) => pinch(p, abs, fingers));
  });
}
