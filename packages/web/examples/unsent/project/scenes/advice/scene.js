// 她打了很长的回复。小美发来提醒：别回太快，回个嗯就行。她点开看完，回来把字全删了，只发了一个「嗯」。
import {
  BACKSPACE_AT,
  bubbleAt,
  chatScreen,
  markAt,
  scrollFor,
  sendButtonAt,
} from "../../code/chat.js";
import { bloom, oldFilm } from "../../code/draw.js";
import { herBokeh } from "../../code/her-room.js";
import { fingertip, onGlass } from "../../code/hesitate.js";
import { drawPhone, onPhone, phoneBox, pulseRings } from "../../code/lens.js";
import { phase, smooth } from "../../code/math.js";
import { notification, notificationHeight, SH, SW } from "../../code/phone.js";
import { actor, stage } from "../../code/stage.js";
import {
  deleted,
  herItems,
  HIS_NAME,
  inWin,
  JUST_UM,
  MEI,
  REST_L,
  REST_R,
  TONIGHT,
  typed,
  typingThumbs,
} from "../../code/story.js";
import { EV } from "../../code/timing.js";

const phone = actor("phone", "她的手机");
const notice = actor("notice", "小美的提醒");
const ring = actor("ring", "黄色的圈");

/** 删光以后，她按下那一个字的时刻 */
const TYPE_UM = EV.del3[1] + 0.04;

/** 和小美的聊天里，最上面一条在屏幕的这个高度 */
const MEI_TOP = 198;

/** 提醒在屏幕上的左边、上边和宽 */
const NOTICE = { x: 24, y: 84, w: 552 };

/** 点开提醒时，手指按在屏幕的这里 */
const OPEN_AT = [300, 160];

/** 点左上角返回时，手指按在这里 */
const BACK_AT = [42, 118];

/** 敲那一个字时，手指按在键盘的这里 */
const UM_KEY = [300, 1000];

/** 手机平时在画面的这里 */
const PHONE_AT = [540, 960];

/** 发出去以后，镜头把那个气泡带到画面的这里 */
const UM_AT = [590, 880];

/** 那时手机放大几倍 */
const UM_ZOOM = 1.38;

/** 看小美的话时，划出来的字在画面的这里 */
const ADVICE_AT = [540, 880];

/** 看的时候手机放大几倍 */
const ADVICE_ZOOM = 1.22;

/** 输入框里这一刻的字：长长的回复打出来，删光，最后打上那一个字 */
function draftNow(abs) {
  if (abs < EV.del3[0]) return typed(aq.param("reply"), abs, EV.type3[0], EV.type3[1]);
  if (abs < EV.del3[1]) return deleted(aq.param("reply"), abs, EV.del3[0], EV.del3[1]);
  if (abs <= TYPE_UM || abs >= EV.send2) return "";
  // 平时只有一个字；换成几个字，就接着打完
  const words = Array.from(JUST_UM);
  const more = Math.floor(phase(abs, TYPE_UM, EV.send2 - 0.06) * (words.length - 1));
  return words.slice(0, 1 + more).join("");
}

/** 她和他的聊天 */
const hisChat = (abs) => ({
  title: HIS_NAME,
  time: aq.param("clock"),
  me: "girl",
  them: "boy",
  items: herItems(abs, "replay"),
  dark: true,
  draft: draftNow(abs),
  caret: abs < EV.send2,
  keyboard: true,
  sendHot: abs > EV.send2 - 0.08 && abs < EV.send2 ? 1 : 0,
});

/** 她和小美的聊天，荧光笔划出最要紧的几个字 */
function meiChat(c, abs) {
  const view = {
    title: MEI,
    time: aq.param("clock"),
    me: "girl",
    them: "mei",
    items: [
      { t: "time", text: TONIGHT },
      { t: "msg", me: true, text: aq.param("told") },
      {
        t: "msg",
        text: aq.param("advice"),
        mark: aq.param("marked"),
        markK: smooth(phase(abs, EV.openNote + 0.35, EV.openNote + 0.7)),
      },
    ],
    dark: true,
  };
  const first = view.items.findIndex((each) => each.text !== "");
  return { ...view, scroll: scrollFor(c, view, first, MEI_TOP) };
}

/** 发出去的那个字，气泡在屏幕的哪里；删空了、还没发，就是 null */
function sentBubble(c, abs, chat) {
  if (abs < EV.send2 || JUST_UM === "") return null;
  const { x, y, w, h } = bubbleAt(c, chat, chat.items.length - 1);
  return { x: x + w / 2 + 0.5, y: y + h / 2 - 9, w, h };
}

/** 发出去以后，镜头凑近那个气泡：走到了几成 */
const toUm = (abs) => smooth(phase(abs, EV.send2 + 0.08, EV.send2 + 0.55));

/** 手机这一刻摆在画面的哪里、多大：看小美的话时凑近划出来的字，最后凑近发出去的那个字 */
function phonePlace(c, abs, mei, bubble) {
  const k = bubble ? toUm(abs) : 0;
  const s = 1 + (UM_ZOOM - 1) * k;
  const place = { cx: PHONE_AT[0], cy: PHONE_AT[1], s, rot: 0 };
  if (bubble) {
    const bx = PHONE_AT[0] + bubble.x - SW / 2,
      by = PHONE_AT[1] + bubble.y - SH / 2;
    place.cx = bx + (UM_AT[0] - bx) * k - (bubble.x - SW / 2) * s;
    place.cy = by + (UM_AT[1] - by) * k - (bubble.y - SH / 2) * s;
  }
  const reading =
    smooth(phase(abs, EV.openNote + 0.15, EV.openNote + 0.55)) *
    (1 - smooth(phase(abs, EV.backToHim, EV.backToHim + 0.3)));
  const target = reading > 0 && (markAt(c, mei) ?? bubbleAt(c, mei, 2));
  if (target) {
    const dx = target.x + target.w / 2 - SW / 2,
      dy = target.y + target.h / 2 - SH / 2;
    place.cx += (ADVICE_AT[0] - dx * ADVICE_ZOOM - place.cx) * reading;
    place.cy += (ADVICE_AT[1] - dy * ADVICE_ZOOM - place.cy) * reading;
    place.s += (ADVICE_ZOOM - place.s) * reading;
  }
  return place;
}

/** 点一下 at：手指在 t 这一刻落到屏幕上 */
const tap = (abs, t, [x, y]) => ({
  x,
  y: y + 30 * (1 - smooth(phase(abs, t - 0.14, t - 0.03))),
  touch: abs > t - 0.04 ? 1 : 0,
});

/** abs 是不是在 t 前后点一下的那一小会儿 */
const tapping = (abs, t) => inWin(abs, [t - 0.14, t + 0.06]);

/** 两个拇指这一刻在做什么 */
function thumbsNow(c, abs, chat) {
  if (inWin(abs, EV.type3)) return typingThumbs(abs, EV.type3[0], EV.type3[1], 31);
  if (tapping(abs, EV.openNote)) return { right: tap(abs, EV.openNote, OPEN_AT), left: REST_L };
  if (tapping(abs, EV.backToHim)) return { right: tap(abs, EV.backToHim, BACK_AT), left: REST_L };
  if (inWin(abs, EV.del3)) {
    const beat = ((abs - EV.del3[0]) * 12) % 1;
    const [x, y] = BACKSPACE_AT;
    return { right: { x, y, touch: beat < 0.5 ? 1 : 0.4 }, left: REST_L };
  }
  if (abs > EV.del3[1] && abs < EV.send2 + 0.12) {
    const [x, y] = abs < TYPE_UM + 0.05 ? UM_KEY : sendButtonAt(c, chat);
    const down =
      (abs > TYPE_UM - 0.04 && abs < TYPE_UM + 0.03) ||
      (abs > EV.send2 - 0.06 && abs < EV.send2 + 0.08);
    return { right: { x, y, touch: down ? 1 : 0 }, left: REST_L };
  }
  return { right: REST_R, left: REST_L };
}

/** 顶上弹下来的提醒，k 是落下来了多少。坐标是屏幕的。 */
function meiNotice(c, k) {
  const words = { title: MEI, body: aq.param("advice"), time: aq.param("noticeTime") };
  const { x, y, w } = NOTICE;
  const h = notificationHeight(c, w, words);
  c.save();
  c.translate(0, -160 * (1 - k));
  notice(c, [x + w / 2, y + h / 2], [w, h], (g) => notification(g, x, y, w, words, k));
  c.restore();
}

/** 她的手机：打字、弹出提醒、点开看、回来、删光、发出去 */
function herPhone(c, abs, chat) {
  const mei = meiChat(c, abs);
  const at = phonePlace(c, abs, mei, sentBubble(c, abs, chat));
  // 小美的聊天从右边推进来，盖住了多少
  const pushed =
    smooth(phase(abs, EV.openNote, EV.openNote + 0.25)) *
    (1 - smooth(phase(abs, EV.backToHim, EV.backToHim + 0.25)));
  // 提醒落下来了多少；小美的话删空了，就没有提醒
  const dropped =
    aq.param("advice") === ""
      ? 0
      : smooth(phase(abs, EV.friendNote, EV.friendNote + 0.18)) *
        (1 - smooth(phase(abs, EV.openNote, EV.openNote + 0.15)));
  const screen = (q) => {
    q.save();
    q.translate(-0.3 * SW * pushed, 0);
    chatScreen(q, abs, chat);
    q.restore();
    if (pushed > 0) {
      q.fillStyle = `rgba(0,0,0,${(0.35 * pushed).toFixed(3)})`;
      q.fillRect(0, 0, SW, SH);
      q.save();
      q.translate(SW * (1 - pushed), 0);
      chatScreen(q, abs, mei);
      q.fillStyle = "rgba(0,0,0,0.35)";
      q.fillRect(-14, 0, 14, SH);
      q.restore();
    }
    if (dropped > 0 && !notice.moved()) meiNotice(q, dropped);
  };
  herBokeh(c, abs, { zoom: 1.1 });
  phone(c, ...phoneBox(at), (k) => {
    drawPhone(k, abs, at, screen, { haloRgb: "255,180,210" });
    onGlass(k, at, (g) => {
      // 挪开的提醒可以拖到手机外面
      if (dropped > 0 && notice.moved()) meiNotice(g, dropped);
      const thumbs = thumbsNow(c, abs, chat);
      const press = (h) => fingertip(h, thumbs.right);
      // 点提醒的手指跟着提醒
      if (dropped > 0 && tapping(abs, EV.openNote)) notice(g, OPEN_AT, [76, 76], press);
      else press(g);
      fingertip(g, thumbs.left);
    });
  });
}

/** 发出去的那个字外面，荡开两圈黄色的光。画在老电影的效果外面，跟着手机。 */
function umRings(c, abs, chat) {
  const starts = [EV.send2 + 0.12, EV.send2 + 0.48];
  const bubble = sentBubble(c, abs, chat);
  if (!bubble || !starts.some((t) => abs > t && abs < t + 0.45)) return;
  const at = phonePlace(c, abs, meiChat(c, abs), bubble);
  const [x, y] = onPhone(at, bubble.x, bubble.y);
  const rx = (bubble.w / 2 + 23.5) * at.s,
    ry = (bubble.h / 2 + 3) * at.s;
  phone(c, ...phoneBox(at), (k) =>
    ring(k, [x, y], [2 * rx + 80, 2 * ry + 50], (g) => pulseRings(g, abs, x, y, rx, ry, starts)),
  );
}

stage(EV.type3[0], (ctx, abs) => {
  const chat = hisChat(abs);
  oldFilm(ctx, abs, (c) => herPhone(c, abs, chat));
  umRings(ctx, abs, chat);
  bloom(ctx, 0.2, 24);
});
