// 他在班级群里打了一句「其实…今天是我生日」，发出去，旁边跳出红色的感叹号。他长按那条消息，把它删了。
import {
  backOut,
  bloom,
  camera,
  easeIn,
  easeInOut,
  easeOut,
  fit,
  glow,
  grade,
  handheld,
  measure,
  rr,
  shake,
  text,
  writeOn,
} from "../../code/draw.js";
import { screenSpill } from "../../code/light.js";
import { FONT, GREY } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { popWords } from "../../code/messages.js";
import { CAST } from "../../code/people.js";
import {
  chatScreen,
  failMark,
  inPhone,
  myLastBubble,
  phone,
  phoneSize,
  SH,
  SW,
} from "../../code/phone.js";
import { actor, stage } from "../../code/stage.js";
import { CLASS, CLASS_SIZE, NAME } from "../../code/story.js";
import { streetBokeh } from "../../code/street.js";
import { EV, idle } from "../../code/timing.js";

/** 他的手机：聊天和它照出来的光 */
const hisPhone = actor("phone", "他的手机");

/** 发不出去的那条消息旁边的感叹号 */
const failAlert = actor("alert", "红色感叹号");

/** 长按消息弹出来的一条菜单 */
const popMenu = actor("menu", "长按菜单");

/** 弹在画面上的「发送失败」 */
const failedWords = actor("failed", "「发送失败」");

/** 手机的中心在画面的这里 */
const PHONE_AT = [540, 800];

/** 手机画多大 */
const PHONE_S = 0.72;

/** 菜单的右边缘，在屏幕的坐标里 */
const MENU_RIGHT = 550;

/** 这一刻键盘还开着 */
const typingNow = (abs) => abs < EV.keyboardDown;

/** 发出去的那条还在不在群里。打的字是空的，就什么也没发 */
const stillThere = (abs) =>
  abs >= EV.send && phase(abs, ...EV.erase) < 1 && aq.param("message") !== "";

/** 这一刻手机屏幕上的班级群 */
function classGroup(c, abs) {
  const words = aq.param("message");
  const messages = [
    {
      from: NAME.monitor,
      text: aq.param("monitorSays"),
      avatar: CAST.monitor,
      time: aq.param("earlier"),
    },
    { from: NAME.liu, text: aq.param("liuSays"), avatar: CAST.a },
  ].filter((message) => message.text !== "");
  if (stillThere(abs))
    messages.push({
      me: true,
      text: words,
      sending: abs < EV.fail ? abs - EV.send : 0,
      // 挪开了的感叹号由 redMark 画，这里不留一份
      failed:
        abs >= EV.fail && !failAlert.moved() ? easeOut(phase(abs, EV.fail, EV.fail + 0.2)) : 0,
    });
  const sent = abs >= EV.send;
  chatScreen(c, {
    status: { time: aq.param("time"), airplane: true },
    title: `${CLASS} (${CLASS_SIZE})`,
    messages,
    input: sent ? "" : writeOn(words, phase(abs, ...EV.typing)),
    caret: !sent && Math.floor(idle(abs) * 3) % 2 === 0,
    keyboard: typingNow(abs),
  });
}

/** 长按菜单，贴在那条消息上面，参数里一行是一项；最后一项被点中，变红 */
function longPressMenu(c, abs) {
  const shown = phase(abs, ...EV.menu) * (1 - phase(abs, ...EV.menuGone));
  const items = aq
    .param("menu")
    .split("\n")
    .filter((item) => item.trim());
  if (shown <= 0 || !items.length || !stillThere(abs)) return;
  const longest = Math.max(...items.map((item) => measure(c, item, 28, FONT.ui)));
  const pitch = Math.min(Math.max(96, longest + 36), 510 / items.length);
  const width = pitch * items.length + 16;
  const left = MENU_RIGHT - width,
    top = myLastBubble(c, aq.param("message"), false).top - 82;
  const size = Math.min(...items.map((item) => fit(c, item, 28, pitch - 16, FONT.ui)));
  popMenu(c, [left + width / 2, top + 46], [width, 92], (m) => {
    m.save();
    m.globalAlpha = shown;
    m.fillStyle = "#4c4c4c";
    rr(m, left, top, width, 92, 16);
    m.fill();
    items.forEach((item, i) => {
      const hot = i === items.length - 1 && abs > EV.menuHot;
      if (hot) {
        m.fillStyle = "#6a6a6a";
        rr(m, left + 10 + i * pitch, top + 8, pitch - 4, 76, 10);
        m.fill();
      }
      text(m, item, left + 8 + (i + 0.5) * pitch, top + 46, {
        size,
        font: FONT.ui,
        fill: hot ? "#ff6b6b" : "#fff",
      });
    });
    m.restore();
  });
}

/** 屏幕上的一点 [x, y]，手机中心在 at 时落在画面的哪里 */
const onPicture = (at, [x, y]) => [at[0] + (x - SW / 2) * PHONE_S, at[1] + (y - SH / 2) * PHONE_S];

/** 手机、屏幕和它照亮的一圈，灰着；at 是手机的中心，rot 是歪多少 */
function greyPhone(g, abs, at, rot) {
  hisPhone(g, at, phoneSize(PHONE_S), (c) => {
    screenSpill(c, ...at, PHONE_S, 1);
    phone(c, ...at, PHONE_S, rot, (screen) => classGroup(screen, abs));
    inPhone(c, ...at, PHONE_S, rot, (screen) => longPressMenu(screen, abs));
  });
}

/** 灰掉的画面里只有它是红的：感叹号和一圈红光，跟着手机走。at 是手机的中心 */
function redMark(ctx, abs, at) {
  if (abs < EV.fail || !stillThere(abs)) return;
  const k = easeOut(phase(abs, EV.fail, EV.fail + 0.2));
  const s = PHONE_S * (0.4 + 0.6 * k);
  const mark = onPicture(at, myLastBubble(ctx, aq.param("message"), typingNow(abs)).mark);
  hisPhone(ctx, at, phoneSize(PHONE_S), (c) =>
    failAlert(c, mark, [60 * PHONE_S, 60 * PHONE_S], (m) => {
      m.save();
      m.translate(...mark);
      m.scale(s, s);
      glow(m, 0, 0, 70, "rgba(240,67,67,0.45)", k);
      failMark(m);
      m.restore();
    }),
  );
}

/** 打字、发送、失败：镜头猛地冲向感叹号，晃一下，再退回来 */
function sendAndFail(ctx, abs) {
  const rush =
    easeIn(phase(abs, EV.fail, EV.fail + 0.35)) * (1 - smooth(phase(abs, ...EV.easeBack)));
  const [sx, sy] = shake(abs, rush > 0.9 && abs < EV.fail + 0.6 ? 8 : 0);
  const [hx, hy, hr] = handheld(abs, 4, 8);
  const zoom = 1 + 0.05 * easeInOut(phase(abs, EV.chat, EV.fail)) + rush * 0.9;
  const [markX, markY] = onPicture(PHONE_AT, myLastBubble(ctx, aq.param("message"), true).mark);
  const view = (c) => camera(c, markX, markY, zoom, hr, sx + hx, sy + hy);
  streetBokeh(ctx, abs, hx);
  grade(ctx, GREY, (g) => {
    g.save();
    view(g);
    greyPhone(g, abs, PHONE_AT, 0);
    g.restore();
  });
  ctx.save();
  view(ctx);
  redMark(ctx, abs, PHONE_AT);
  ctx.restore();
  if (abs > EV.fail + 0.3 && abs < EV.failGone)
    popWords(ctx, failedWords, aq.param("failed"), 760, 470, {
      size: 86,
      font: FONT.cn,
      fill: "#ff4d4d",
      stroke: "#fff",
      lw: 14,
      tilt: 0.1,
      pop: backOut(phase(abs, EV.fail + 0.3, EV.fail + 0.55)),
    });
}

/** 长按那条消息，点「删除」，它从群里消失 */
function deleteIt(ctx, abs) {
  const [hx, hy, hr] = handheld(abs, 4, 8);
  const at = [PHONE_AT[0] + hx, PHONE_AT[1] + hy];
  streetBokeh(ctx, abs, hx);
  grade(ctx, GREY, (g) => greyPhone(g, abs, at, hr));
  // 开始删了，红色先褪掉；挪开了的一直留到消息没了
  if (abs < EV.erase[0] || failAlert.moved()) redMark(ctx, abs, at);
}

stage(EV.chat, (ctx, abs) => {
  if (abs < EV.remove) sendAndFail(ctx, abs);
  else deleteIt(ctx, abs);
  bloom(ctx, 0.3);
});
