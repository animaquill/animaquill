// 飞行模式一关，消息一条接一条涌进来，手机跟着震。镜头冲进班长的那一条。
import { roomBehind } from "../../code/desk.js";
import {
  backOut,
  bloom,
  camera,
  easeIn,
  easeOut,
  fillBg,
  fit,
  flash,
  glow,
  handheld,
  shake,
  text,
} from "../../code/draw.js";
import { bokeh } from "../../code/light.js";
import { FONT } from "../../code/look.js";
import { phase } from "../../code/math.js";
import { FROM_MONITOR, NOTE_W, NOTE_Y, NOTES, popWords } from "../../code/messages.js";
import {
  glassGlare,
  notification,
  notificationHeight,
  phone,
  phoneButtons,
  phoneSize,
  SH,
  statusBar,
  SW,
  wallpaper,
} from "../../code/phone.js";
import { actor, aside, stage } from "../../code/stage.js";
import { EV, idle, pulse } from "../../code/timing.js";

/** 他的手机：锁屏和涌进来的消息 */
const hisPhone = actor("phone", "他的手机");

/** 弹在画面上的「99+」 */
const countWords = actor("count", "大大的「99+」");

/** 手机的中心在画面的这里 */
const PHONE_AT = [540, 900];

/** 手机画多大 */
const PHONE_S = 0.95;

/** 通知在屏幕上有多宽 */
const CARD_W = SW - 44;

/** 最上面一条通知的顶在屏幕的这么高，两条之间空这么多 */
const [TOP, GAP] = [250, 12];

/** 镜头冲进第几条：班长的 */
const HERS = NOTES.indexOf(FROM_MONITOR);

/** 全到了以后，班长那条的中心在屏幕的多高：比它晚到的都在它上面 */
function hersCenter(c) {
  const [hers, ...later] = NOTES.slice(HERS).map((note) => notificationHeight(c, CARD_W, note));
  return later.reduce((y, height) => y + height + GAP, TOP) + hers / 2;
}

/** 从这一刻起，镜头冲过去 */
const DIVE = EV.replay - 0.32;

/** 第 i 条消息到的时刻：从第一条到最后一条，一共 0.72 秒 */
const arrives = (i) => EV.flood + 0.06 + (0.72 * i) / Math.max(1, NOTES.length - 1);

/** 屏幕：时间，和已经到了的 shown 条消息，新的在上面，把旧的往下挤 */
function lockWithNotes(c, abs, shown) {
  const time = aq.param("time");
  const count = aq.param("count");
  wallpaper(c);
  statusBar(c, { time, airplane: false, battery: 0.08 });
  text(c, time, SW / 2, 170, {
    size: fit(c, time, 92, SW - 60, FONT.ui, 700),
    font: FONT.ui,
    weight: 700,
    fill: "rgba(255,255,255,0.95)",
  });
  let top = TOP;
  for (let i = shown - 1; i >= 0; i--) {
    // 班级群图标上的红色数字和弹出来的大字是同一个
    const note = NOTES[i].count ? { ...NOTES[i], count } : NOTES[i];
    const drop = easeOut(Math.min(1, (abs - arrives(i)) / 0.18));
    const y = top - (1 - drop) * 60;
    const height = notificationHeight(c, CARD_W, note);
    top += height + GAP;
    // 班长那条后面闪着黄光
    if (i === HERS && abs > EV.replay - 0.45) {
      c.save();
      c.globalAlpha = 0.6 + 0.4 * Math.sin(idle(abs) * 8);
      c.fillStyle = "#ffd84a";
      c.beginPath();
      c.roundRect(16, y - 6, SW - 32, height + 12, 36);
      c.fill();
      c.restore();
    }
    notification(c, 22, y, CARD_W, note, drop);
  }
}

stage(EV.flood, (ctx, abs) => {
  const shown = NOTES.filter((_, i) => abs >= arrives(i)).length;
  const lit = Math.min(1, shown / 4);
  // 每到一条，手机震一下
  const since = abs - arrives(shown - 1);
  const [sx, sy] = shake(abs, shown ? 12 * Math.max(0, 1 - since / 0.12) : 0);
  // 冲到头，班长那条正好和下一个镜头里的大通知一样大、在一样的地方
  const dive = easeIn(phase(abs, DIVE, EV.replay));
  const hersY = PHONE_AT[1] + (hersCenter(ctx) - SH / 2) * PHONE_S;
  const zoom = 1 + (NOTE_W / (CARD_W * PHONE_S) - 1) * dive;
  const [hx, hy, hr] = handheld(abs, 4 * (1 - dive), 13);
  const phoneBox = [PHONE_AT, phoneSize(PHONE_S)];
  const view = (draw) => {
    ctx.save();
    camera(ctx, PHONE_AT[0], hersY, zoom, hr, sx + hx, sy + hy + (NOTE_Y - hersY) * dive);
    hisPhone(ctx, ...phoneBox, draw);
    ctx.restore();
  };
  fillBg(ctx, "#0b0e22");
  roomBehind(ctx, abs, 1);
  // 先说好手机在镜头里的哪里，它照亮的一圈才跟着它挪
  aside(() => {
    view(() => {});
    hisPhone(ctx, ...phoneBox, (c) => glow(c, 540, 900, 1000, "rgba(255,220,140,0.22)", lit));
  });
  bokeh(ctx, abs, 10, 501, 0.3 + 0.4 * lit);
  view((c) => {
    phoneButtons(c, ...PHONE_AT, PHONE_S, 0);
    phone(c, ...PHONE_AT, PHONE_S, 0, (screen) => {
      lockWithNotes(screen, abs, shown);
      glassGlare(screen, hx);
    });
  });
  if (shown > 0 && dive < 0.5)
    popWords(ctx, countWords, aq.param("count"), 860, 330, {
      size: 150,
      font: `${FONT.marker}, ${FONT.cn}`,
      fill: "#ff3b3b",
      stroke: "#fff",
      lw: 16,
      tilt: 0.12,
      pop:
        backOut(phase(abs, arrives(0), arrives(0) + 0.25)) *
        (1 - 2 * dive) *
        (1 + 0.08 * pulse(abs)),
    });
  flash(ctx, 0.7 * (1 - phase(abs, EV.flood, EV.flood + 0.2)));
  bloom(ctx, 0.3);
});
