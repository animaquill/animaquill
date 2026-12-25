// 他回了她，又问了一次周末要不要一起去图书馆。「对方正在输入...」又出现了，这一次，等来的是：嗯！！还有一颗心。
import {
  avatar,
  bubbleAt,
  chatScreen,
  heartSticker,
  scrollFor,
  sendButtonAt,
} from "../../code/chat.js";
import { bloom, glow } from "../../code/draw.js";
import { hisBokeh } from "../../code/his-room.js";
import { clueGlow, drawPhone, phoneBox, pulseRings, vignette } from "../../code/lens.js";
import { phase, smooth } from "../../code/math.js";
import { SH, SW } from "../../code/phone.js";
import { actor, stage } from "../../code/stage.js";
import {
  afterNight,
  HER_NAME,
  HISTORY,
  inWin,
  pop,
  REST_L,
  REST_R,
  typed,
  typingThumbs,
} from "../../code/story.js";
import { EV, pulse } from "../../code/timing.js";

const phone = actor("phone", "他的手机");
const heart = actor("heart", "她发来的心");

/** 标题栏上对方的名字，「对方正在输入...」就出现在这里。屏幕的坐标 */
const TITLE = [300, 120];

/** 她发来的心：中心离屏幕左边多远，离它那一条的上沿多远 */
const HEART = { x: 210, down: 96 };

/** 心连同旁边她的头像：中心离屏幕左边、离那一条的上沿多远，占多大 */
const HEART_BOX = { x: 164, down: 86, size: [284, 172] };

/** 她发来的消息从屏幕的这里开始，弹出来时从这里放大 */
const HER_SIDE = 106;

/** 他手机上这一刻的聊天。draft 是输入框里的字；yes 是她的回答排在第几条，还没来就是 -1 */
function chatNow(abs) {
  const meToo = aq.param("meToo"),
    askAgain = aq.param("askAgain"),
    answer = aq.param("yes"),
    time = aq.param("time");
  const items = [...HISTORY.slice(-3), ...afterNight("his"), { t: "time", text: time }];
  const say = (at, item) => {
    if (abs >= at) items.push({ t: "msg", ...item, pop: pop(abs, at) });
  };
  say(EV.send5, { me: true, text: meToo });
  say(EV.send6, { me: true, text: askAgain });
  say(EV.um3, { text: answer });
  const yes = abs >= EV.um3 && answer ? items.length - 1 : -1;
  // 聊天里只给心留出位置，心在 herHeart 里画，才能单独拖
  if (abs >= EV.heart) items.push({ t: "sticker", kind: "heart", pop: 0 });
  let draft = "";
  if (inWin(abs, [EV.type6[0], EV.send5])) draft = typed(meToo, abs, ...EV.type6);
  else if (inWin(abs, [EV.type7[0], EV.send6])) draft = typed(askAgain, abs, ...EV.type7);
  return {
    yes,
    view: {
      title: HER_NAME,
      time,
      me: "boy",
      them: "girl",
      items,
      typing: inWin(abs, EV.typingC),
      draft,
      caret: true,
      keyboard: true,
    },
  };
}

/** 两只拇指这一刻在哪里：打字，再点发送 */
function hisThumbs(c, abs, view) {
  if (inWin(abs, EV.type6)) return typingThumbs(abs, ...EV.type6, 61);
  if (inWin(abs, EV.type7)) return typingThumbs(abs, ...EV.type7, 71);
  for (const [typedAt, send] of [
    [EV.type6[1], EV.send5],
    [EV.type7[1], EV.send6],
  ]) {
    if (!inWin(abs, [typedAt, send + 0.12])) continue;
    const [x, y] = sendButtonAt(c, view);
    const pressed = abs > send - 0.06;
    return { right: { x, y: y + (pressed ? 0 : 30), touch: pressed ? 1 : 0 }, left: REST_L };
  }
  return { right: REST_R, left: REST_L };
}

/** 她最后发来的一颗心，弹出来的时候从左上角放大。旁边她的头像和它一起挪 */
function herHeart(c, abs, view) {
  if (abs <= EV.heart) return;
  const last = view.items.length - 1;
  const y = -scrollFor(c, view, last, 0); // 这一条的上沿
  const grown = pop(abs, EV.heart, 0.25);
  const size = 0.6 + 0.4 * grown;
  const inPlace = (draw) => heart(c, [HEART_BOX.x, y + HEART_BOX.down], HEART_BOX.size, draw);
  inPlace((k) => avatar(k, 56, y + 34, view.them));
  c.save();
  c.translate(HER_SIDE, y);
  c.scale(size, size);
  c.translate(-HER_SIDE, -y);
  c.globalAlpha *= grown;
  inPlace((k) => {
    k.save();
    k.translate(HEART.x, y + HEART.down);
    heartSticker(k, 2600 + last);
    k.restore();
  });
  c.restore();
}

/** 让人留意手机上的两处：「对方正在输入...」和她的回答，亮一下，再扩开几圈。跟着手机走，onFrame 把屏幕的坐标换成画面的 */
function clues(c, abs, { view, yes }, p) {
  const onFrame = (x, y) => [p.cx + (x - SW / 2) * p.s, p.cy + (y - SH / 2) * p.s];
  if (view.typing) {
    const at = onFrame(...TITLE);
    const [from] = EV.typingC;
    clueGlow(c, ...at, 220 * p.s, smooth(phase(abs, from, from + 0.12)));
    pulseRings(c, abs, ...at, 150 * p.s, 40 * p.s, [from + 0.02]);
  }
  const bubble = bubbleAt(c, view, yes);
  if (!bubble) return;
  const { x, y, w, h } = bubble;
  const at = onFrame(x + w / 2, y + h / 2);
  pulseRings(c, abs, ...at, (w / 2 + 30) * p.s, (h / 2 + 18) * p.s, [EV.um3 + 0.02, EV.um3 + 0.22]);
  glow(c, ...at, 220 * p.s, `rgba(255,209,102,${(0.25 * pulse(abs, 5)).toFixed(3)})`);
}

stage(EV.reply, (ctx, abs) => {
  // 每发出一条、收到一条，手机弹一下；她在输入的时候镜头屏住气往前凑，回答来了就停在最新的几条上
  const bump = Math.max(
    ...[EV.send5, EV.send6, EV.um3, EV.heart].map((t) => (abs >= t ? Math.exp(-(abs - t) * 7) : 0)),
  );
  const [from] = EV.typingC;
  const lean =
    smooth(phase(abs, from, from + 0.5)) * (1 - smooth(phase(abs, EV.um3, EV.um3 + 0.2)));
  const settle = smooth(phase(abs, EV.um3, EV.um3 + 0.6));
  const closer = 0.05 * smooth(phase(abs, EV.reply, EV.um3));
  const s = 1 + closer + 0.03 * lean + 0.12 * settle + 0.035 * bump;
  const cy = 960 + 40 * (s - 1) * (1 - settle) - 30 * settle + 80 * settle * s;
  const p = { cx: 540, cy, s, rot: 0 };
  // 房间跟着越来越暖
  const warm = 0.5 + 0.5 * smooth(phase(abs, EV.send5, EV.heart));
  hisBokeh(ctx, abs, { warm, day: 0.85 });
  const chat = chatNow(abs);
  phone(ctx, ...phoneBox(p), (c) => {
    const thumbs = hisThumbs(c, abs, chat.view);
    const screen = (k) => {
      chatScreen(k, abs, chat.view);
      herHeart(k, abs, chat.view);
    };
    drawPhone(c, abs, p, screen, {
      thumbs: [thumbs.right, thumbs.left],
      haloRgb: "255,226,190",
      halo: 0.8,
    });
    clues(c, abs, chat, p);
  });
  vignette(ctx, 0.25, 540, 900, 420, 1250);
  bloom(ctx, 0.2, 24);
});
