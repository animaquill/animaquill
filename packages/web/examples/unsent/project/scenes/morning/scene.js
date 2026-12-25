// 第二天早上，他打开关了一夜的手机。三条消息一条接一条落在锁屏上，他点开第一条，镜头冲到最后一句，荧光笔把它划了出来。
import { chatScreen, markAt } from "../../code/chat.js";
import { bloom } from "../../code/draw.js";
import { hisBokeh } from "../../code/his-room.js";
import { appWindow, bootScreen } from "../../code/home-screen.js";
import { drawPhone, phoneBox, vignette } from "../../code/lens.js";
import { phase, smooth } from "../../code/math.js";
import { lockScreen, notification, notificationHeight, SH, SW } from "../../code/phone.js";
import { actor, carried, stage } from "../../code/stage.js";
import {
  afterNight,
  HER_CONFESSION,
  HER_NAME,
  HISTORY,
  inWin,
  LOVE_LINE,
  MORNING,
  pop,
  REST_R,
} from "../../code/story.js";
import { BEAT, EV } from "../../code/timing.js";

const phone = actor("phone", "他的手机");

/** 锁屏上的三条通知，从上到下 */
const notices = [
  actor("notice1", "第一条通知"),
  actor("notice2", "第二条通知"),
  actor("notice3", "第三条通知"),
];

/** 开机的圆圈亮到这一刻，换成锁屏 */
const BOOTED = 46.95;

/** 第一条通知的上沿在屏幕的这么高 */
const NOTICE_Y = 360;

/** 通知左边离屏幕边多远 */
const NOTICE_X = 24;

/** 通知有多宽 */
const NOTICE_W = 552;

/** 两条通知中间空多少 */
const NOTICE_GAP = 14;

/** 第 i 条通知落下来的时刻，一条隔四分之一拍 */
const landsAt = (i) => EV.um2 + (i * BEAT) / 4;

/** 她夜里发来的消息，各是几点发的：[{ title, body, time }] */
function nightMessages() {
  const items = afterNight("his");
  return items.flatMap((it, i) =>
    it.t === "msg" && it.text && items[i - 1]?.t === "time"
      ? [{ title: HER_NAME, body: it.text, time: items[i - 1].text }]
      : [],
  );
}

/** 他手机上的聊天，她的一大段里最后一句刷上荧光笔，marked 是刷了多少 */
function chatNow(marked) {
  const items = [...HISTORY.slice(-3), ...afterNight("his")].map((it) =>
    it.text === HER_CONFESSION ? { ...it, mark: LOVE_LINE, markK: marked } : it,
  );
  return { title: HER_NAME, time: MORNING, me: "boy", them: "girl", items, dark: false };
}

/** 锁屏和一条条落在上面的通知 */
function lockWithNotices(c, abs) {
  lockScreen(c, { time: MORNING, battery: 0.21 }, { date: aq.param("date") });
  let y = NOTICE_Y;
  nightMessages().forEach((message, i) => {
    const landed = pop(abs, landsAt(i), 0.2);
    if (landed <= 0) return;
    const h = notificationHeight(c, NOTICE_W, message);
    const top = y;
    notices[i](c, [SW / 2, top + h / 2], [NOTICE_W, h], (k) => {
      k.save();
      k.translate(0, -60 * (1 - landed));
      notification(k, NOTICE_X, top, NOTICE_W, message, landed);
      k.restore();
    });
    y += h + NOTICE_GAP;
  });
}

/** 按在第一条通知上的拇指，坐标是屏幕上的；没在按的时候看不见 */
function tapThumb(abs) {
  if (abs <= EV.tapNote - 0.2 || abs >= EV.tapNote + 0.08) return { ...REST_R, touch: 0 };
  const land = smooth(phase(abs, EV.tapNote - 0.2, EV.tapNote - 0.04));
  return { x: 300, y: NOTICE_Y + 80 + 30 * (1 - land), touch: abs > EV.tapNote - 0.05 ? 1 : 0 };
}

/** 屏幕这一刻是什么：黑着、开机、锁屏，还是从第一条通知里打开的聊天。first 是那条通知现在的中心 */
function screenNow(c, abs, view, first) {
  if (abs < EV.boot - 0.03) {
    c.fillStyle = "#050507";
    c.fillRect(0, 0, SW, SH);
    return;
  }
  if (abs <= BOOTED) {
    bootScreen(c, smooth(phase(abs, EV.boot - 0.03, EV.boot + 0.2)));
    return;
  }
  const open = smooth(phase(abs, EV.tapNote + 0.03, EV.tapNote + 0.3));
  if (open < 1) lockWithNotices(c, abs);
  appWindow(c, open, first, (app) => chatScreen(app, abs, view));
}

stage(EV.intoHis[1], (ctx, abs) => {
  const view = chatNow(smooth(phase(abs, EV.tapNote + 0.55, EV.tapNote + 0.85)));
  // 聊天打开以后，镜头越来越快地冲到她的最后一句，停在上面
  const rush = Math.pow(smooth(phase(abs, EV.tapNote + 0.32, EV.read - 0.25)), 1.4);
  const s = 1.0 + 0.5 * rush;
  const line = markAt(ctx, view) ?? { x: 116, y: 580, w: 330, h: 90 };
  const dx = line.x + line.w / 2 - SW / 2,
    dy = line.y + line.h / 2 - SH / 2;
  const at = [540 + dx * (1 - rush) - dx * s, 960 + dy + (840 - (960 + dy)) * rush - dy * s];
  // 每落下一条，手机震一下
  const jolt = [0, 1, 2]
    .map(landsAt)
    .reduce((sum, t) => sum + (abs >= t ? Math.exp(-(abs - t) / 0.08) * 0.6 : 0), 0);
  const p = {
    cx: at[0] + Math.sin(abs * 80) * 5 * jolt,
    cy: at[1],
    s: s * (1 + 0.02 * jolt),
    rot: 0,
  };
  hisBokeh(ctx, abs, { warm: 0.5, zoom: 1 + 0.2 * rush, day: 0.75 });
  phone(ctx, ...phoneBox(p), (c) => {
    // 第一条通知挪到哪里，拇指就点哪里，聊天就从哪里打开
    const [message] = nightMessages();
    const middle = message ? NOTICE_Y + notificationHeight(c, NOTICE_W, message) / 2 : NOTICE_Y;
    const onFirst = (point) => carried(c, notices[0], [SW / 2, middle], point, p.s);
    const thumb = tapThumb(abs);
    [thumb.x, thumb.y] = onFirst([thumb.x, thumb.y]);
    drawPhone(c, abs, p, (k) => screenNow(k, abs, view, onFirst([300, middle])), {
      thumbs: [thumb],
      halo: abs >= EV.boot - 0.03 ? 0.8 : 0,
      haloRgb: "255,230,200",
      buttons: inWin(abs, [EV.boot - 0.3, EV.boot]) ? 1 : 0,
    });
  });
  vignette(ctx, 0.3 + 0.2 * rush, 540, 860, 380, 1200);
  bloom(ctx, 0.2, 24);
});
