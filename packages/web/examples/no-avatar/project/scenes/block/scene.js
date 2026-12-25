// 她退回那个号的主页，点开右上角的三个点，拉黑，确认。按钮翻成「已拉黑」，房间又亮了一点。
import { easeInOut, easeOut } from "../../code/draw.js";
import { aim, aimLerp, HELD, tap } from "../../code/lens.js";
import { clamp, phase } from "../../code/math.js";
import { actor, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import {
  accountPage,
  BACK_AT,
  BLOCK_AT,
  blockPage,
  CONFIRM_AT,
  followingPage,
  herPhone,
  MENU_AT,
  onDialog,
  onMenu,
} from "../../code/video-app.js";
import { roomBokeh } from "../../code/world.js";

const phone = actor("phone", "她的手机");
const menu = actor("menu", "弹上来的菜单");
const dialog = actor("dialog", "确认框");
const tip = actor("tip", "已拉黑的提示");

/** 切进来第几秒点了哪里：返回、三个点、菜单里的拉黑、确认框里的拉黑 */
const TAPS = { back: 0.02, dots: 0.6, block: 0.98, confirm: 1.42 };

/** 镜头：菜单弹上来，稳稳地对准「拉黑」；往上挪到确认框，凑近一点；确认以后松开。每点一下顿一下。u 是切进来几秒 */
function phoneAt(u) {
  const toMenu = easeInOut(phase(u, 0.62, 0.9));
  const toDialog = easeInOut(phase(u, 1.04, 1.24));
  const lean = phase(u, 1.24, 1.42);
  const breathe = easeOut(phase(u, 1.48, 2.17));
  const stop = (at) => (u < at ? 0 : Math.exp(-(u - at) / 0.07));
  const onBlock = aimLerp(HELD, aim(...BLOCK_AT, 540, 900, 1.2), toMenu);
  const onAsk = aimLerp(onBlock, aim(300, 640, 540, 820, 1.3), toDialog);
  const leaning = { ...onAsk, s: onAsk.s * (1 + 0.03 * lean) };
  const out = aimLerp(leaning, aim(300, 560, 540, 880, 1.1), breathe);
  return { ...out, s: out.s * (1 + 0.012 * (stop(TAPS.block) + stop(TAPS.confirm))) };
}

/** 这个镜头里能改的字，和参数的名字一样 */
const TEXTS = [
  "block",
  "blockNote",
  "report",
  "reportNote",
  "cancel",
  "ask",
  "askNote",
  "blocked",
  "blockedHint",
];

/** 手机屏幕：从关注列表退回主页，菜单、确认框、提示一样一样出来 */
function screen(p, u, hold) {
  const words = Object.fromEntries(TEXTS.map((id) => [id, aq.param(id)]));
  const profile = (q) =>
    accountPage(q, {
      words,
      menu: phase(u, 0.56, 0.64) * (1 - phase(u, 0.72, 0.8)),
      blocked: phase(u, 1.5, 1.7),
    });
  if (u < 0.2) {
    // 主页从左边滑回来，关注列表往右滑走
    const gone = 1 - Math.pow(1 - clamp(u / 0.2), 3);
    p.save();
    p.translate(-180 * (1 - gone), 0);
    profile(p);
    p.restore();
    p.save();
    p.translate(600 * gone, 0);
    followingPage(p);
    p.restore();
  } else profile(p);
  const step = {
    sheet: phase(u, 0.62, 0.8) * (1 - phase(u, 1.02, 1.1)),
    hot: phase(u, 0.94, 1.0),
    confirm: phase(u, 1.08, 1.2),
    done: phase(u, 1.46, 2.15),
  };
  blockPage(p, words, step, { menu: hold(menu), dialog: hold(dialog), tip: hold(tip) });
}

/** 手指点着的圆点；菜单、确认框拖开了，点在上面的手指跟着走 */
const touches = (c, abs) => [
  tap(abs, EV.block + TAPS.back, ...BACK_AT),
  tap(abs, EV.block + TAPS.dots, ...MENU_AT),
  tap(abs, EV.block + TAPS.block, ...onMenu(c, menu, BLOCK_AT)),
  tap(abs, EV.block + TAPS.confirm, ...onDialog(c, dialog, CONFIRM_AT)),
];

stage(EV.block, (ctx, abs) => {
  const u = abs - EV.block; // 切进来几秒
  const place = phoneAt(u);
  // 她拉黑的时候房间压过来，做完了又亮起来
  const doing = easeInOut(phase(u, 0.6, 1.42));
  const relief = easeOut(phase(u, 1.46, 2.1));
  roomBokeh(ctx, abs, {
    dark: 0.2 + 0.2 * doing - 0.3 * relief,
    bright: 0.25 * relief,
    shift: [(place.cx - HELD.cx) * 0.12, (place.cy - HELD.cy) * 0.12],
  });
  herPhone(ctx, abs, place, phone, (p, hold) => screen(p, u, hold), {
    light: 1 - 0.2 * doing + 0.3 * relief,
    touches: (c) => touches(c, abs),
  });
});
