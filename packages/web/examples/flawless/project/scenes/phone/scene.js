// 夜里，网友白猫发来消息，又打来视频。前置镜头里是他自己的脸，他挂断了四次。
// 她要一张照片，他在修图软件里把胎记抹到「瑕疵：0」发过去。她回：明天放学，天台见？
import {
  backOut,
  bloom,
  blurred,
  camera,
  easeIn,
  easeInOut,
  easeOut,
  figureMask,
  flash,
  glow,
  H,
  handheld,
  onFigure,
  oval,
  paint,
  rimLight,
  shaded,
  shake,
  W,
} from "../../code/draw.js";
import { drawKid } from "../../code/kid.js";
import { vignette } from "../../code/lens.js";
import { livingBokeh, livingNight, livingRoom } from "../../code/living.js";
import { HIM, INK } from "../../code/look.js";
import { clamp, phase, smooth } from "../../code/math.js";
import {
  aimPhone,
  beautyScreen,
  callScreen,
  chatScreen,
  drawPhone,
  HANG_UP,
  PHONE_SIZE,
  phoneBack,
  selfie,
  SELFIE_DOWN,
  SELFIE_POSE,
  SEND_AT,
  sendDialog,
  SH,
  SLIDER,
  tapRing,
  touchDot,
} from "../../code/phoneui.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { birthmark } from "../../code/story.js";
import { BEAT, EV, sinceBeat } from "../../code/timing.js";

const he = person("he", "他");
const photoOfHim = person("selfie", "自拍里的他");
const phone = actor("phone", "手机");
const buttons = {
  hangUp: actor("hangUp", "挂断按钮", {}, { round: true }),
  answer: actor("answer", "接听按钮", {}, { round: true }),
};
const badge = actor("badge", "瑕疵的计数", {}, { round: true });

/** 他四次点下挂断的时刻 */
const HANG_UPS = EV.declines;

/** 从 at 开始，dur 秒里从 0 走到 1 */
const popIn = (abs, at, dur = 0.18) => clamp((abs - at) / dur);

/** 有消息来，镜头凑近一下，hold 秒时退完 */
const nudge = (abs, at, hold) =>
  backOut(phase(abs, at, at + 0.16)) * (1 - smooth(phase(abs, at + 0.2, at + hold)));

/** abs 在不在这一段里，from、to 是起止时刻 */
const within = (abs, [from, to]) => abs >= from && abs < to;

/** 修图时手机最后放大到这么大：在那里拖多远，换算成照片里挪多远要用它 */
const RETOUCH_S = 1.15;

/** 发出去的照片里的他：在修图软件里怎么挪、缩放、转的，照片里也一样 */
function inSentPhoto(c, [x, y], s, draw) {
  if (!photoOfHim.moved()) return draw(c);
  const [dx, dy, scale, rotation] = ["x", "y", "scale", "rotation"].map(photoOfHim.value);
  const [, middle] = photoOfHim.middle([x, y], s, SELFIE_DOWN);
  c.save();
  c.translate(x + dx / RETOUCH_S, middle + dy / RETOUCH_S);
  c.rotate((rotation * Math.PI) / 180);
  c.scale(scale, scale);
  c.translate(-x, -middle);
  draw(c);
  c.restore();
}

/** 发出去的那张自拍：胎记已经抹掉，他的位置和表情跟着「自拍里的他」 */
const sentPhoto = (c, w, h) => selfie(c, w, h, 0, 1, photoOfHim.mood(SELFIE_POSE), inSentPhoto);

/** 这一刻他和她的聊天：到了时候才出现，删空了的不出现 */
function chatNow(abs) {
  const items = [];
  const show = (at, item, dur) => {
    if (abs >= at && item.text !== "") items.push({ ...item, pop: popIn(abs, at, dur) });
  };
  const line = (id, more) => ({ kind: "text", text: aq.param(id), ...more });
  const time = (id) => ({ kind: "time", text: aq.param(id) });
  show(0, time("earlierTime"));
  show(0, line("homework"));
  show(0, line("okay", { mine: true }));
  show(0, time("nowTime"));
  show(EV.herMsg, line("hello"));
  show(EV.sticker, { kind: "sticker" });
  HANG_UPS.forEach((at, i) =>
    show(at + (i ? 0.13 : 0.08), { kind: "call", text: aq.param("declined") }, 0.12),
  );
  show(EV.dontLeave, line("sulk"));
  show(EV.askPhoto, line("askPhoto"));
  show(EV.sent, { kind: "photo", mine: true, draw: sentPhoto }, 0.22);
  show(EV.reply, line("meet"));
  const typing =
    within(abs, [EV.herMsg - 0.42, EV.herMsg]) ||
    within(abs, [EV.dontLeave + 0.25, EV.askPhoto]) ||
    EV.typing.some((span) => within(abs, span));
  return {
    contact: aq.param("contact"),
    time: aq.param(abs < EV.call + 1 ? "nowTime" : "laterTime"),
    items,
    typing: typing ? aq.param("typing") : "",
  };
}

/** 手机和它照亮的一圈，中心在 cx, cy。screen 画屏幕里的东西。 */
function litPhone(ctx, cx, cy, s, rot, screen) {
  phone(ctx, [cx, cy], [PHONE_SIZE[0] * s, PHONE_SIZE[1] * s], (c) => {
    glow(c, cx, cy - 60 * s, 900 * s, "rgba(120,150,255,0.22)");
    drawPhone(c, cx, cy, s, rot, screen);
  });
}

/** 来电的画面往上盖住了聊天多少，1 是盖满。第一次响得久，后面三次一来就被挂断。 */
function callUp(abs) {
  const [first, ...again] = HANG_UPS;
  let up =
    easeOut(phase(abs, EV.call, EV.call + 0.16)) *
    (1 - easeIn(phase(abs, first + 0.02, first + 0.1)));
  for (const at of again)
    up = Math.max(
      up,
      easeOut(phase(abs, at, at + 0.05)) * (1 - easeIn(phase(abs, at + 0.09, at + 0.15))),
    );
  return up;
}

/** 按在挂断上的手指。x、y 是按钮在哪里 */
function hangUpFinger(abs, [x, y]) {
  for (const [i, at] of HANG_UPS.entries()) {
    const down = i ? at + 0.04 : at - 0.07,
      up = i ? at + 0.1 : at + 0.03;
    if (abs < down || abs > up + 0.05) continue;
    const touch = abs < up ? clamp((abs - down) / 0.03) : 1 - (abs - up) / 0.05;
    return { x, y, touch };
  }
  return null;
}

/** 前置镜头里他的脸：先愣住，再看向别处，最后闭上眼转过头去 */
function callFace(abs) {
  const t = abs - EV.call;
  const base = {
    body: "bust",
    arms: "down",
    shapeL: "hidden",
    shapeR: "hidden",
    brows: "worried",
    mouth: "bite",
  };
  if (abs >= HANG_UPS[0] - 0.1)
    return { ...base, eyes: "shut", turn: -0.36, tilt: -0.09, headY: 8 };
  if (t < 0.5)
    return {
      ...base,
      eyes: "wide",
      brows: "up",
      mouth: "o",
      look: [0, -0.05],
      headY: -6 * smooth(clamp(t / 0.12)),
    };
  if (t < 1.0) return { ...base, eyes: "sad", look: [-0.75, 0.6], turn: -0.12, tilt: -0.03 };
  const k = smooth(clamp((t - 1.0) / 0.25));
  return { ...base, eyes: "shut", turn: -0.3 * k, tilt: -0.07 * k, headY: 6 * k };
}

/** 镜头对着手机的几个位置：屏幕上的 sx, sy 落在画面的 tx, ty，手机的大小是 s */
const CHAT = { s: 1.0, sx: 300, sy: 620, tx: 540, ty: 885 };

const CHAT_NEAR = { s: 1.04, sx: 300, sy: 620, tx: 540, ty: 885 };

/** 凑近前置镜头里他的脸 */
const ON_FACE = { s: 1.3, sx: 300, sy: 560, tx: 540, ty: 760 };

/** 退回来，看得见两个按钮 */
const WHOLE = { s: 1.0, sx: 300, sy: 640, tx: 540, ty: 905 };

const LAST_MESSAGE = { s: 1.08, sx: 300, sy: 660, tx: 540, ty: 925 };

/** 从位置 a 走到位置 b，k 是走了多少，0 到 1 */
const mixAim = (a, b, k) =>
  Object.fromEntries(Object.keys(a).map((key) => [key, a[key] + (b[key] - a[key]) * k]));

/** 聊天和来电这一段，镜头这一刻对着手机的哪里 */
function callAim(abs) {
  if (abs < EV.call) return mixAim(CHAT, CHAT_NEAR, easeInOut(phase(abs, EV.next, EV.call)));
  if (abs < EV.backOff)
    return mixAim(CHAT_NEAR, ON_FACE, easeInOut(phase(abs, EV.call + 0.1, EV.backOff - 0.2)));
  if (abs < EV.askPhoto)
    return mixAim(ON_FACE, WHOLE, easeInOut(phase(abs, EV.backOff, HANG_UPS[0])));
  return mixAim(WHOLE, LAST_MESSAGE, easeInOut(phase(abs, EV.askPhoto, EV.app)));
}

/** 聊天，她打来视频，他挂断了四次，她又发来两句 */
function chatAndCall(ctx, abs) {
  const aim = callAim(abs);
  const s = aim.s + 0.02 * (nudge(abs, EV.herMsg, 0.7) + nudge(abs, EV.askPhoto, 0.7));
  const [cx, cy] = aimPhone(aim.sx, aim.sy, aim.tx, aim.ty, s);
  // 响铃时每拍震一下，后面三次来电各震一下
  let buzz = abs >= EV.call && abs < HANG_UPS[0] ? Math.exp(-sinceBeat(abs) * 14) : 0;
  for (const at of HANG_UPS.slice(1))
    if (abs >= at && abs < at + 0.12) buzz = Math.max(buzz, 1 - (abs - at) / 0.12);
  const [bx, by] = shake(abs, 6 * buzz, 17);
  const [hx, hy, hr] = handheld(abs, abs < EV.call ? 2 : 3, 41);
  livingBokeh(ctx, hx * 0.4, hy * 0.4);
  const chat = chatNow(abs);
  const up = callUp(abs);
  const ring = abs > EV.call ? ((abs - EV.call) / BEAT) % 1 : 0;
  // 镜头凑近他的脸时，按钮下面的字收起来
  const labels =
    abs < EV.call + 0.3
      ? 1 - phase(abs, EV.call + 0.1, EV.call + 0.3)
      : phase(abs, EV.backOff, EV.backOff + 0.2);
  litPhone(ctx, cx + hx + bx, cy + hy + by, s, hr + 0.004 * bx, (c) => {
    chatScreen(c, chat);
    if (up > 0.001) {
      c.save();
      c.translate(0, SH * (1 - up));
      const words = {
        contact: chat.contact,
        time: chat.time,
        invite: aq.param("invite"),
        hangUp: aq.param("hangUp"),
        answer: aq.param("answer"),
      };
      callScreen(c, he, callFace(abs), buttons, { ...words, ring, labels });
      c.restore();
    }
    // 按钮挪到哪里，手指就按到哪里
    const at = carried(c, buttons.hangUp, HANG_UP, HANG_UP);
    touchDot(c, hangUpFinger(abs, at));
    if (up > 0.2)
      HANG_UPS.forEach((tapped, i) => {
        const from = i ? tapped + 0.06 : tapped - 0.02;
        tapRing(c, ...at, phase(abs, from, from + 0.12));
      });
  });
}

/** 修图软件：祛斑的滑杆一路拖到头，胎记没了，计数翻到 0 */
function retouch(ctx, abs) {
  const slider = easeInOut(phase(abs, EV.app + 0.1, EV.zero - 0.03));
  const kick = abs >= EV.zero ? 0.05 * Math.exp(-(abs - EV.zero) * 6) : 0;
  const s = 1.1 + (RETOUCH_S - 1.1) * easeInOut(phase(abs, EV.app, EV.face4)) + kick;
  const [cx, cy] = aimPhone(300, 560, 540, 770, s);
  const [hx, hy, hr] = handheld(abs, 2, 43);
  livingBokeh(ctx, hx * 0.4, hy * 0.4);
  const down = EV.app + 0.04,
    up = EV.zero + 0.02;
  const finger = within(abs, [down, up])
    ? {
        x: SLIDER.x0 + (SLIDER.x1 - SLIDER.x0) * slider,
        y: SLIDER.y,
        touch: Math.min(clamp((abs - down) / 0.05), clamp((up - abs) / 0.05)),
      }
    : null;
  litPhone(ctx, cx + hx, cy + hy, s, hr, (c) =>
    beautyScreen(c, photoOfHim, {
      flaw: aq.param("flaw"),
      badge,
      tools: aq.param("tools").split("\n"),
      cancel: aq.param("cancel"),
      done: aq.param("done"),
      slider,
      zero: phase(abs, EV.zero, EV.zero + 0.32),
      finger,
      cleared: abs - EV.zero,
    }),
  );
  if (abs >= EV.zero) flash(ctx, 0.3 * Math.exp(-(abs - EV.zero) * 10), "#fff6fb");
}

/** 近景里他的头在这里 */
const FACE = [540, 760];

/** 他手里的手机，背对着我们；0, 0 是他的头，单位和 drawKid 一样 */
const HELD = { at: [0, 318], w: 122, h: 236 };

/** 他的胳膊够得着这么远，再远就把袖子拉长 */
const REACH = 270;

/** 握着手机的一只手 */
function roundHand(ctx, x, y, r, seed) {
  shaded(
    ctx,
    () => oval(ctx, x, y, r, r * 0.94, seed, 0.8),
    HIM.skin,
    () => {
      oval(ctx, x + r * 0.45, y + r * 0.5, r * 0.8, r * 0.7, seed + 1, 0.6);
      paint(ctx, "rgba(196,150,96,0.38)", null);
    },
    INK,
    5,
  );
}

/** 两条胳膊伸向手机：手机挪到哪里，就伸到哪里 */
function armsTo(c, s) {
  const arms = { arms: "phone", shapeL: "hidden", shapeR: "hidden" };
  for (const [side, key] of [
    [-1, "L"],
    [1, "R"],
  ]) {
    const hand = carried(c, phone, HELD.at, [side * 58, 330], s);
    const shoulder = [side * 100, 192];
    arms[`hand${key}`] = hand;
    if (Math.hypot(hand[0] - shoulder[0], hand[1] - shoulder[1]) > REACH)
      arms[`elbow${key}`] = [(hand[0] + shoulder[0]) / 2, (hand[1] + shoulder[1]) / 2 + 20];
  }
  return arms;
}

/** 手机照亮的他：低头看着屏幕上没有胎记的自己，咽了一下，闭上眼，决定发出去 */
function litByPhone(ctx, abs) {
  const u = easeInOut(phase(abs, EV.face4, EV.dialog));
  const [hx, hy, hr] = handheld(abs, 2.5, 47);
  // 身后的客厅虚着，贴了报纸的圆镜子正好在他头后面
  ctx.save();
  camera(ctx, 430, 640, 1.8 + 0.08 * u, hr * 0.5 - 0.015 * u, 330 + hx * 0.5, -300 + hy * 0.5);
  blurred(
    ctx,
    4.5,
    (c) => {
      livingRoom(c, abs);
      livingNight(c, abs);
    },
    "livingBg",
  );
  ctx.restore();
  // 下半边沉进黑里，字幕才看得清
  const dark = ctx.createLinearGradient(0, 1050, 0, H);
  dark.addColorStop(0, "rgba(6,8,20,0)");
  dark.addColorStop(1, "rgba(6,8,20,0.6)");
  ctx.fillStyle = dark;
  ctx.fillRect(-60, 1050, W + 120, H - 1000);
  const [fx, fy] = FACE;
  const s = 2.6 + 0.14 * u * u;
  const shut = abs >= EV.face4 + 0.66;
  const gulp = Math.sin(Math.PI * phase(abs, EV.face4 + 0.42, EV.face4 + 0.6));
  const pose = he.mood({
    body: "full",
    legs: "sit",
    eyes: shut ? "shut" : "sad",
    look: [0.08, 0.85],
    brows: shut ? "sad" : "worried",
    mouth: "bite",
    tilt: -0.04 - 0.03 * u,
    headY: 4 * u + 5 * gulp + (shut ? 4 : 0),
    // 手机和两只手
    grip: (c) =>
      phone(c, HELD.at, [HELD.w, HELD.h], (k) => {
        phoneBack(k, ...HELD.at, HELD.w, HELD.h, 0.03);
        for (const side of [-1, 1]) roundHand(k, side * 60, HELD.at[1] + 22, 30, 7901 + side);
      }),
  });
  const phoneAt = [fx + HELD.at[0] * s, fy + HELD.at[1] * s];
  const top = phoneAt[1] - (HELD.h / 2) * s;
  /** 跟着他手里的手机画，坐标是画面的 */
  const onPhone = (c, draw) => phone(c, phoneAt, [HELD.w * s, HELD.h * s], draw);
  ctx.save();
  camera(ctx, fx, fy, 1, hr - 0.02 * u, hx, hy);
  he(
    ctx,
    FACE,
    s,
    (c) => {
      const drawHim = (k) => drawKid(k, fx, fy, s, { ...pose, ...armsTo(k, s) });
      drawHim(c);
      birthmark(c, fx, fy, s, pose);
      const mask = figureMask(c, drawHim, "litByPhone");
      // 帽衫和头顶沉在夜里
      onFigure(c, mask, (k) => {
        const g = k.createLinearGradient(0, fy - 270, 0, fy + 600);
        g.addColorStop(0, "rgba(8,10,26,0.55)");
        g.addColorStop(0.3, "rgba(8,10,26,0)");
        g.addColorStop(0.55, "rgba(8,10,26,0.1)");
        g.addColorStop(1, "rgba(8,10,26,0.5)");
        k.fillStyle = g;
        k.fillRect(-200, -200, W + 400, H + 400);
      });
      // 屏幕的冷光从下面照亮下巴、脸和手，照不到手机自己
      const cutPhone = (b) =>
        onPhone(b, (k) => k.fillRect(fx - (HELD.w / 2 + 4) * s, top, (HELD.w + 8) * s, HELD.h * s));
      const fromScreen = (b) =>
        onPhone(b, (k) => {
          const g = k.createRadialGradient(fx, top, 0, fx, top, 360);
          g.addColorStop(0, "rgba(160,192,255,0.5)");
          g.addColorStop(1, "rgba(160,192,255,0)");
          k.fillStyle = g;
          k.fillRect(-200, -200, W + 400, H + 400);
        });
      onFigure(c, mask, fromScreen, "screen", 1, cutPhone);
      rimLight(c, mask, -1, -0.15, 5, "rgb(255,196,140)", 0.3, "lighter", 6.5);
      rimLight(c, mask, 1, -0.35, 5, "rgb(180,205,255)", 0.42, "lighter", 6.5);
      if (!["shut", "happy", "sleepy"].includes(pose.eyes)) screenInEyes(c, s, pose);
      // 手机上沿漏出来的光
      c.save();
      c.globalCompositeOperation = "lighter";
      onPhone(c, (k) => glow(k, fx, top, 260, "rgba(150,185,255,0.18)"));
      c.restore();
    },
    430,
  );
  ctx.restore();
}

/** 他低头看手机时，屏幕映在两只眼睛里的小亮块 */
function screenInEyes(ctx, s, pose) {
  ctx.save();
  ctx.translate(...FACE);
  ctx.scale(s, s);
  ctx.translate(0, pose.headY);
  ctx.rotate(pose.tilt);
  ctx.fillStyle = "rgba(225,238,255,0.85)";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.roundRect(side * 50 + pose.look[0] * 10 + 1, 40 + pose.look[1] * 5 - 6, 7, 11, 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 确认框：手指按在「发送」上，松开，照片落进聊天里 */
function sendPhoto(ctx, abs) {
  const u = easeInOut(phase(abs, EV.dialog, EV.send));
  // 发出去以后，镜头回到聊天
  const back = easeInOut(phase(abs, EV.send + 0.05, EV.actEnd));
  const s = 1.0 + 0.08 * u - 0.04 * back;
  const [cx, cy] = aimPhone(
    300 + 80 * u - 80 * back,
    640 + 120 * u - 140 * back,
    540,
    905 - 20 * back,
    s,
  );
  const [hx, hy, hr] = handheld(abs, 2.5, 49);
  livingBokeh(ctx, hx * 0.4, hy * 0.4);
  const chat = chatNow(abs);
  const open = 1 - easeIn(phase(abs, EV.send + 0.02, EV.send + 0.12));
  // 手指按在按钮右边，不挡住「发送」
  const tx = SEND_AT[0] + 70,
    ty = SEND_AT[1] + 12;
  const touch = abs < EV.send ? 1 : 1 - (abs - EV.send) / 0.06;
  litPhone(ctx, cx + hx, cy + hy, s, hr, (c) => {
    chatScreen(c, chat);
    const words = {
      title: aq.param("sendTo"),
      contact: chat.contact,
      cancel: aq.param("cancel"),
      send: aq.param("send"),
    };
    sendDialog(c, open, abs < EV.send ? 1 : 0, words, sentPhoto);
    touchDot(c, { x: tx, y: ty, touch });
    tapRing(c, tx, ty, phase(abs, EV.send, EV.send + 0.14));
  });
}

/** 她输入、停下、又输入，镜头跟着凑近、退开；最后推向她的回复 */
function herReply(ctx, abs) {
  const lean = ([from, to]) =>
    smooth(phase(abs, from, from + 0.2)) * (1 - smooth(phase(abs, to, to + 0.25)));
  const l = lean(EV.typing[0]) + lean(EV.typing[1]);
  const push = easeInOut(phase(abs, EV.reply + 0.1, EV.couch));
  const s = 1.04 + 0.025 * l + 0.12 * push + 0.02 * nudge(abs, EV.reply, 0.6);
  const [cx, cy] = aimPhone(300, 620 + 12 * push, 540, 885 + 10 * push, s);
  const [hx, hy, hr] = handheld(abs, 2.5, 49);
  livingBokeh(ctx, hx * 0.4, hy * 0.4);
  litPhone(ctx, cx + hx, cy + hy, s, hr, (c) => chatScreen(c, chatNow(abs)));
}

stage(EV.next, (ctx, abs) => {
  const onHisFace = within(abs, [EV.face4, EV.dialog]);
  if (abs < EV.app) chatAndCall(ctx, abs);
  else if (abs < EV.face4) retouch(ctx, abs);
  else if (onHisFace) litByPhone(ctx, abs);
  else if (abs < EV.actEnd) sendPhoto(ctx, abs);
  else herReply(ctx, abs);
  bloom(ctx, 0.2, 24, 2.6);
  vignette(ctx, onHisFace ? 0.5 : 0.36);
});
