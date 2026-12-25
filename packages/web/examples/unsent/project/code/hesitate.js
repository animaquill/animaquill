// 她的手机近景：一大段话已经打好，拇指按在「发送」上没有松开，最后她把聊天划走，回到主屏幕。
// unsent 演的就是这一段；thrilled 开头从它的最后一帧闪回两小时前。
import { chatScreen, sendButtonAt } from "./chat.js";
import { hash } from "./draw.js";
import { herBokeh } from "./her-room.js";
import { appWindow, CHAT_AT } from "./home-screen.js";
import { drawPhone, phoneBox, touchDot, vignette } from "./lens.js";
import { clamp, lerp, phase, smooth } from "./math.js";
import { SH, SW } from "./phone.js";
import { HER_NIGHT_DRAFT, herHome, herItems, HIS_NAME, LATE_NIGHT } from "./story.js";
import { EV } from "./timing.js";

/** 她读完那一大段、镜头开始移向「发送」的时刻 */
const READ = 30.5;

/** 第一滴眼泪落在屏幕上的时刻 */
const TEAR = 31.45;

/** 隔这么久再落下一滴 */
const TEAR_GAP = 0.45;

/** 第 i 滴眼泪落在屏幕的哪里 */
const tearAt = (i) => [140 + hash(i * 7.1) * 320, 420 + hash(i * 3.3) * 420];

/** 落在屏幕上的两滴眼泪，画在屏幕的坐标里。tears 是场景里能挪的「眼泪」，可以不给。 */
function tearDrops(c, abs, tears) {
  const fallen = [0, 1].filter((i) => abs >= TEAR + i * TEAR_GAP);
  if (!fallen.length) return;
  const draw = (g) => {
    for (const i of fallen) {
      const k = clamp((abs - (TEAR + i * TEAR_GAP)) / 0.2);
      const [x, y] = tearAt(i);
      g.save();
      g.globalAlpha = 0.55;
      g.fillStyle = "rgba(200,225,255,0.5)";
      g.beginPath();
      g.ellipse(x, y, 22 * k, 18 * k, 0.3, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(255,255,255,0.8)";
      g.beginPath();
      g.ellipse(x - 6, y - 6, 5 * k, 4 * k, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  };
  if (!tears) return draw(c);
  const [[x0, y0], [x1, y1]] = [tearAt(fallen[0]), tearAt(fallen.at(-1))];
  const size = [Math.abs(x1 - x0) + 60, Math.abs(y1 - y0) + 60];
  tears(c, [(x0 + x1) / 2, (y0 + y1) / 2], size, draw);
}

/** 在手机的玻璃上画：坐标和屏幕一样，但不会被屏幕的边裁掉。手机的中心在 at.cx, at.cy，大小是 at.s。 */
export function onGlass(c, at, draw) {
  c.save();
  c.translate(at.cx, at.cy);
  c.scale(at.s, at.s);
  c.translate(-SW / 2, -SH / 2);
  draw(c);
  c.restore();
}

/** 按在屏幕上的手指：一个半透明的圆点，没按下去的不画。finger 是场景里能挪的手指，可以不给。 */
export function fingertip(c, dot, finger) {
  if (dot.touch <= 0.6) return;
  if (finger) finger(c, [dot.x, dot.y], [76, 76], (k) => touchDot(k, dot));
  else touchDot(c, dot);
}

/**
 * 画一整段。things 是场景里能挪的东西，都可以不给：phone 是手机，tears 是落在屏幕上的眼泪，
 * send 是按住「发送」的手指。手机挪到哪里，别的跟到哪里。
 */
export function shotHesitate(c, abs, things = {}) {
  const pressed = abs >= EV.pressSend && abs < EV.toHome + 0.06;
  const view = {
    title: HIS_NAME,
    time: LATE_NIGHT,
    me: "girl",
    them: "boy",
    items: herItems(abs, "present"),
    dark: true,
    draft: HER_NIGHT_DRAFT,
    caret: true,
    keyboard: true,
    sendHot: pressed ? 1 : 0,
  };
  const button = sendButtonAt(c, view);
  const landing = smooth(phase(abs, EV.pressSend - 0.22, EV.pressSend));
  const send = {
    x: button[0] - 4,
    y: button[1] + 30 * (1 - landing),
    touch: pressed ? 1 : abs > EV.pressSend - 0.25 && abs < EV.toHome ? 0.7 : 0,
  };
  const swiping = phase(abs, EV.toHome - 0.04, EV.toHome + 0.26);
  const swipe = {
    x: 300,
    y: lerp(1255, 950, swiping),
    touch: swiping > 0 && swiping < 1 ? 1 : 0,
  };
  // 聊天还开着多少：1 占满屏幕，0 缩回了图标
  const open = 1 - smooth(phase(abs, EV.toHome, EV.toHome + 0.3));
  // 先对着那一大段，再移向「发送」；聊天划走时退回来看见整部手机
  const toSend = smooth(phase(abs, READ, EV.pressSend));
  const back = smooth(phase(abs, EV.toHome - 0.05, EV.toHome + 0.32));
  const s = lerp(
    1.34 +
      0.06 * smooth(phase(abs, EV.hesitate, EV.pressSend)) +
      0.06 * smooth(phase(abs, EV.pressSend, EV.toHome)),
    1.0,
    back,
  );
  const lookX = lerp(lerp(284, 336, toSend), 300, back),
    lookY = lerp(lerp(606, 636, toSend) + 16 * smooth(phase(abs, EV.hesitate, READ)), 640, back);
  const at = {
    cx: 540 - (lookX - 300) * s,
    cy: lerp(930, 960, back) - (lookY - 640) * s,
    s,
    rot: 0,
  };
  herBokeh(c, abs, { dark: 0.15, zoom: lerp(1.25, 1, back) });
  const screen = (q) => {
    if (open < 1) herHome(q, abs, LATE_NIGHT, { zoom: 1 + 0.08 * open });
    appWindow(q, open, CHAT_AT, (a) => {
      chatScreen(a, abs, view);
      tearDrops(a, abs, things.tears);
    });
  };
  const draw = (k) => {
    drawPhone(k, abs, at, screen, { haloRgb: "255,170,210", halo: 0.9 });
    onGlass(k, at, (g) => {
      fingertip(g, send, things.send);
      fingertip(g, swipe);
    });
  };
  if (things.phone) things.phone(c, ...phoneBox(at), draw);
  else draw(c);
  vignette(c, 0.3, 540, 900, 420, 1200);
}
