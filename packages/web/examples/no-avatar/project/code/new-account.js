// 她拉黑了那个号，他换了个新号，在她和男朋友的合照下面又来一句。「手机又亮了」和「穿过雪夜」两个场景都要画它。
import { camera, easeInOut, H, shake, W } from "./draw.js";
import { aim, aimLerp } from "./lens.js";
import { phase } from "./math.js";
import { phoneBox } from "./phone.js";
import { couplePhoto } from "./photos.js";
import { inPlace } from "./screen-parts.js";
import { carried } from "./stage.js";
import { LATER_TIME, NEW_MESSAGE, SECOND_ACCOUNT, WEEKEND_POST } from "./story.js";
import { EV } from "./timing.js";
import { BANNER, commentBanner, herPhone, postPage, thump, yellowBox } from "./video-app.js";
import { roomBokeh } from "./world.js";

/** 手机从枕头上抬起来，比冲到那句话前的切镜头早这么多秒 */
export const RISE_BEFORE = 0.36;

/** 切镜头以后这么多秒，镜头撞到那句话上 */
const HIT_AFTER = 0.41;

/** 躺在枕头上的手机有多大 */
export const LYING_SIZE = 0.55;

/** 撞上那句话时，手机在画面的哪里：size 是手机的大小，dx、dy 是抖开多少 */
const onMessage = (size, dx = 0, dy = 0) => aim(330, 176, 540 + dx, 760 + dy, size);

/**
 * 从枕头上的手机一路冲到那句话：先慢后快，冲过一点再弹回来。lit 是手机亮起来的时刻，cut 是切镜头的时刻。返回手机的位置。
 */
export function rushToMessage(abs, lit, cut) {
  const from = cut - RISE_BEFORE,
    hit = cut + HIT_AFTER;
  const pushed = 1 + 0.25 * easeInOut(phase(from - lit, 0, cut - lit));
  const lying = { cx: 540, cy: 900, s: LYING_SIZE * pushed };
  const bump = Math.sin(Math.PI * phase(abs, hit, hit + 0.24));
  if (bump > 0) return onMessage(1.9 * (1 + 0.05 * bump));
  return aimLerp(lying, onMessage(1.9), Math.pow(phase(abs, from, hit), 2.4));
}

/**
 * 手机屏幕：她和男朋友的合照，新号的评论弹下来。shown 从 0 到 1 是弹下来多少；things 里 banner、box 是能拖的提醒和黄框，
 * her、him 是照片里的两个人；mark 是框住提醒的黄框。
 */
export function newMessageScreen(p, shown, { banner, box, her, him }, mark) {
  postPage(p, {
    ...WEEKEND_POST,
    time: LATER_TIME,
    photo: couplePhoto({ her, him }),
    details: true,
  });
  const note = { name: SECOND_ACCOUNT, body: NEW_MESSAGE, rose: true, details: true };
  commentBanner(p, shown, note, banner, (k) => mark && yellowBox(k, BANNER, mark, box));
}

/** 她的心跳越来越快：从这一刻起，每 0.4 秒一下 */
const HEART_FAST = 13.1;

/**
 * 镜头撞到「那个男生配不上你」上，黄框框住它，跟着心跳鼓。然后往下沉：手机退开一点，房间压过来，四周暗下去，她的手在抖。
 * cut 是这个镜头开始的时刻；things 里是能拖的东西：手机、提醒、黄框、照片里的她和他，不给就不能拖。
 */
export function newMessage(c, abs, cut, things = {}) {
  const { phone = inPlace, banner = inPlace, box = inPlace, her, him } = things;
  const hit = cut + HIT_AFTER;
  const sink = easeInOut(phase(abs, hit + 0.15, EV.pullOut));
  c.save();
  camera(c, 540, 900, 1 + 0.35 * sink);
  roomBokeh(c, abs, { dark: 0.6 + 0.25 * sink });
  c.restore();
  let place = rushToMessage(abs, EV.litAgain, cut);
  if (abs > hit) {
    const tremble = 10 * (1 - phase(abs, hit, hit + 0.35)) + 3 * phase(abs, hit, hit + 0.5);
    place = onMessage(place.s * (1 - 0.06 * sink), ...shake(abs, tremble, 61));
  }
  const beats = [hit, ...[0, 0.4, 0.8].map((later) => HEART_FAST + later)];
  const mark = {
    ring: phase(abs, hit, hit + 0.35),
    a: phase(abs, hit, hit + 0.04),
    gap: 6,
    thump: Math.max(...beats.map((at) => thump(abs, at))),
  };
  const screen = (p, hold) =>
    newMessageScreen(p, 1, { banner: hold(banner), box: hold(box), her, him }, mark);
  herPhone(c, abs, place, phone, screen, { light: 1 - 0.3 * sink });
  if (sink > 0) darkness(c, sink, phone, place);
}

/** 黑从四周压过来，连手机一起盖住，只留下那句话。手机拖到哪里，亮的地方跟到哪里。 */
function darkness(c, sink, phone, place) {
  const follow = (point) =>
    phone === inPlace ? point : carried(c, phone, phoneBox(place)[0], point);
  const [x0, y0] = follow([540, 820]),
    [x1, y1] = follow([540, 900]);
  const around = c.createRadialGradient(x0, y0, 240, x1, y1, 1250);
  around.addColorStop(0, "rgba(4,4,12,0)");
  around.addColorStop(1, `rgba(4,4,12,${(0.72 * sink).toFixed(3)})`);
  c.fillStyle = around;
  c.fillRect(-60, -60, W + 120, H + 120);
}
