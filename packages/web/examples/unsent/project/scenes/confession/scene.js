// 她擦干眼泪，重新打开聊天，把那一大段改完，加上最不敢说的那一句，发了出去。然后一直等到睡着。
import { chatScreen, draftLines } from "../../code/chat.js";
import {
  backOut,
  bloom,
  blurred,
  camera,
  fillBg,
  glow,
  H,
  measure,
  text,
  W,
} from "../../code/draw.js";
import {
  bearOnBed,
  HER_SIT,
  herBokeh,
  herClose,
  herRoomNight,
  herUnderDuvet,
} from "../../code/her-room.js";
import { appWindow, CHAT_AT } from "../../code/home-screen.js";
import { aim, aimLerp, drawPhone, kick, phoneBox, vignette } from "../../code/lens.js";
import { FONT } from "../../code/look.js";
import { clamp, lerp, phase, smooth } from "../../code/math.js";
import { SH } from "../../code/phone.js";
import { actor, person, stage } from "../../code/stage.js";
import {
  ACTUALLY,
  CONFESSED_AT,
  CONFESSION_EDITS,
  editing,
  HER_NIGHT_DRAFT,
  herHome,
  herItems,
  HIS_NAME,
  inWin,
  LOVE,
  REST_L,
  REST_R,
  typingThumbs,
} from "../../code/story.js";
import { beatAt, EV } from "../../code/timing.js";

const she = person("she", "她", { who: "girl" });
const phone = actor("phone", "她的手机");
const bear = actor("bear", "小熊", {}, { round: true });
const lamp = actor("lamp", "台灯");
const mark = actor("mark", "黄色的底");

/** 凑到输入框跟前，看她写最后一句 */
const WRITES_LOVE = beatAt(81);

/** 镜头回到她脸上，拇指停在发送上面 */
const DARES = beatAt(83);

/** 聊天的输入框里，键盘开着时，最后一行字的中线在屏幕的这么高 */
const LAST_ROW_Y = SH - 498;

/** 输入框里一行字占多高 */
const ROW_H = 50;

/** 输入框里的字从屏幕的这里开始 */
const ROW_X = 100;

/** 输入框里的字有多大 */
const WORD_SIZE = 37;

/** 输入框最多看得见几行 */
const ROWS = 7;

/** 她写的时候一行差不多这么宽，正好八个字 */
const PHRASE_W = 8 * WORD_SIZE;

/** 屏幕的光照到房间里，带一点粉 */
const HALO = "255,180,210";

/** 她的草稿分成几行：一句话另起一行，太长就折行，标点不放在行首 */
function inPhrases(c, draft) {
  const lines = [""];
  for (const each of draft) {
    const line = lines[lines.length - 1];
    const closing = /[，。！？、…,.!?]/.test(each);
    const ended = /[。！？!?]$/.test(line);
    const full = measure(c, line + each, WORD_SIZE, FONT.ui) > PHRASE_W + 0.5;
    if (line && !closing && (ended || full)) lines.push(each);
    else lines[lines.length - 1] += each;
  }
  return lines;
}

/** 她手机上这一刻的聊天，输入框里是改到一半的那一大段 */
function herChat(c, abs) {
  const draft = editing(abs, ...EV.type4, HER_NIGHT_DRAFT, CONFESSION_EDITS);
  return {
    title: HIS_NAME,
    time: CONFESSED_AT,
    me: "girl",
    them: "boy",
    items: herItems(abs, "present"),
    dark: true,
    draft: inPhrases(c, draft).join("\n"),
    caret: true,
    keyboard: true,
  };
}

/** 她用手背擦掉眼泪，咬住嘴唇，低头看手机 */
function wipesTears(c, abs) {
  const wiping = abs < EV.wiped;
  herClose(c, abs, {
    z: 1.7,
    fy: 800,
    phone: 0.8,
    things: { she, phone, bear, lamp },
    pose: {
      eyes: wiping ? "shut" : "open",
      brows: wiping ? "sad" : "angry",
      mouth: wiping ? "wobble" : "bite",
      tears: wiping ? 0.6 : 0.25,
      look: [0, 0.6],
      phoneY: 236,
      ...(wiping && { handR: [70, 70], shapeR: "fist" }),
    },
  });
}

/** 两只拇指这一刻在哪里：先点开聊天，再打字 */
function herThumbs(abs) {
  if (inWin(abs, EV.type4)) return typingThumbs(abs, ...EV.type4, 41);
  if (abs >= EV.openApp + 0.06) return { right: REST_R, left: REST_L };
  const land = smooth(phase(abs, EV.phoneAgain + 0.02, EV.openApp - 0.06));
  const touch = abs > EV.openApp - 0.08 ? 1 : 0;
  return { right: { x: CHAT_AT[0], y: CHAT_AT[1] + 40 * (1 - land), touch }, left: REST_L };
}

/** 镜头跟着她的眼睛落到手机上，她点开聊天，那一大段还在；再凑近输入框，看她改 */
function opensChat(c, abs) {
  const view = herChat(c, abs);
  const thumbs = herThumbs(abs);
  const pressed = inWin(abs, [EV.openApp - 0.08, EV.openApp + 0.06]) ? 1 : 0;
  const open = smooth(phase(abs, EV.openApp, EV.openApp + 0.3));
  const arrive = 1 - Math.pow(1 - smooth(phase(abs, EV.phoneAgain, EV.phoneAgain + 0.3)), 2);
  const lean = smooth(phase(abs, EV.openApp + 0.25, WRITES_LOVE));
  const p = aimLerp(
    { cx: 540, cy: 960 - 500 * (1 - arrive), s: 1.0, rot: 0 },
    aim(300, 682, 540, 960, 1.3),
    lean,
  );
  herBokeh(c, abs, {
    dark: 0.2 + 0.1 * lean,
    shift: [0, (1 - arrive) * -200 + (p.cy - 960) * 0.1],
  });
  const screen = (s) => {
    if (open < 1) herHome(s, abs, view.time, { press: pressed, zoom: 1 + 0.08 * open });
    appWindow(s, open, CHAT_AT, (app) => chatScreen(app, abs, view));
  };
  phone(c, ...phoneBox(p), (k) =>
    drawPhone(k, abs, p, screen, { thumbs: [thumbs.right, thumbs.left], haloRgb: HALO }),
  );
  vignette(c, 0.35, 540, 900, 380, 1200);
}

/** 凑在输入框跟前：她写出最不敢说的几个字，又删掉，停一口气，再写回来。那几个字刷上黄色的底 */
function writesLove(c, abs) {
  const view = herChat(c, abs);
  const at = (u) => EV.type4[0] + (EV.type4[1] - EV.type4[0]) * u;
  const erase = CONFESSION_EDITS[3],
    again = CONFESSION_EDITS[4];
  const erasing = [at(erase.u0), at(erase.u1)];
  const back = at(again.u0) + (at(again.u1) - at(again.u0)) * 0.3; // 几个字重新写完的时刻
  // 每删一个字，画面顿一下
  const jolt = kick(abs, erasing[0], 0.12);
  const press = inWin(abs, erasing) && ((abs - erasing[0]) * 10) % 1 < 0.5 ? 1 : 0;
  const hit = kick(abs, back + 0.12, 0.14);
  const creep = smooth(phase(abs, WRITES_LOVE, DARES));
  const p = aimLerp(
    aim(250, 650, 540, 760, 2.08, 0.02),
    aim(255, 660, 540, 770, 2.2, 0.005),
    creep,
  );
  p.s *= 1 + 0.015 * jolt + 0.012 * hit;
  p.cy += 5 * press + 10 * jolt;
  herBokeh(c, abs, { dark: 0.35 });
  const screen = (s) => {
    chatScreen(s, abs, view);
    highlight(s, view.draft, smooth(phase(abs, back + 0.02, back + 0.24)));
  };
  phone(c, ...phoneBox(p), (k) => drawPhone(k, abs, p, screen, { haloRgb: HALO }));
  vignette(c, 0.45, 540, 780, 360, 1150);
}

/** LOVE 在输入框的哪里：{ words, x, y, w }，折了行就有几段 */
function loveInDraft(c, rows) {
  const from = rows.join("").indexOf(ACTUALLY + LOVE) + ACTUALLY.length;
  if (!LOVE || from < ACTUALLY.length) return [];
  const wide = (words) => measure(c, words, WORD_SIZE, FONT.ui);
  let before = 0; // 前面几行一共几个字
  return rows.flatMap((row, j) => {
    const start = Math.max(0, from - before),
      end = Math.min(row.length, from + LOVE.length - before);
    before += row.length;
    if (start >= end) return [];
    const words = row.slice(start, end);
    return [{ words, x: ROW_X + wide(row.slice(0, start)), y: rowY(rows, j), w: wide(words) }];
  });
}

/** 输入框里第 j 行的中线 */
const rowY = (rows, j) => LAST_ROW_Y - (rows.length - 1 - j) * ROW_H;

/** 黄色的底，刷了 k 这么多。spans 是 loveInDraft 的那几段 */
function yellow(c, spans, k) {
  for (const { x, y, w } of spans) {
    c.save();
    c.beginPath();
    c.rect(x - 8, y - 30, (w + 16) * k, 60);
    c.clip();
    c.beginPath();
    c.moveTo(x - 8, y - 22);
    c.lineTo(x + w + 8, y - 25);
    c.lineTo(x + w + 6, y + 24);
    c.lineTo(x - 6, y + 26);
    c.fill();
    c.restore();
  }
}

/** 给最不敢说的几个字刷上黄色的底，从左刷到右，k 是刷了多少。底在字的下面：挪到哪里，哪里的字就变黑，看得清 */
function highlight(c, draft, k) {
  const rows = draftLines(c, draft).slice(-ROWS);
  const spans = loveInDraft(c, rows);
  if (k <= 0 || !spans.length) return;
  const left = Math.min(...spans.map(({ x }) => x)),
    right = Math.max(...spans.map(({ x, w }) => x + w));
  const top = spans[0].y - 26,
    bottom = spans[spans.length - 1].y + 26;
  const middle = [(left + right) / 2, (top + bottom) / 2];
  mark(c, middle, [right - left + 16, bottom - top], (m) => {
    m.save();
    if (mark.moved()) {
      // 屏幕是深色的底、浅色的字：先去掉颜色、反过来、提亮，变成白底黑字，再染黄
      for (const [blend, color] of [
        ["saturation", "#808080"],
        ["difference", "#ffffff"],
        ["color-dodge", "#383838"],
        ["multiply", "#ffd84a"],
      ]) {
        m.globalCompositeOperation = blend;
        m.fillStyle = color;
        yellow(m, spans, k);
      }
    } else {
      m.fillStyle = "#ffd84a";
      yellow(m, spans, k);
    }
    m.restore();
  });
  if (mark.moved()) return;
  for (const { words, x, y, w } of spans) {
    c.save();
    c.beginPath();
    c.rect(x - 8, y - 24, (w + 16) * k, 48);
    c.clip();
    text(c, words, x, y, { size: WORD_SIZE, font: FONT.ui, fill: "#1a1a1a", align: "left" });
    c.restore();
  }
}

/**
 * 发送前后镜头离她多远。屏住呼吸时慢慢凑近，按下去顿一下，松一口气弹开；她盯着屏幕等，镜头越凑越快；
 * 两次都没有等到，时间一跳，镜头就退一步，再一直往后飘。lonely 是冷清了多少，0 到 1。
 */
function herCamera(abs) {
  const creep = phase(abs, DARES, EV.send3);
  const hit = kick(abs, EV.send3, 0.12);
  const relief = backOut(phase(abs, EV.send3 + 0.08, EV.send3 + 0.36));
  const hope = Math.pow(phase(abs, EV.send3 + 0.4, EV.late1), 2.2);
  const step1 = smooth(clamp((abs - EV.late1) / 0.28)),
    step2 = smooth(clamp((abs - EV.late2) / 0.28));
  const drift1 = phase(abs, EV.late1 + 0.28, EV.late2),
    drift2 = phase(abs, EV.late2 + 0.28, EV.nightFalls + 0.2);
  let z = 1.72 + 0.12 * creep;
  z *= 1 + 0.025 * hit;
  z *= Math.pow(1.6 / 1.84, relief);
  z *= Math.pow(1.68 / 1.6, hope);
  z *= Math.pow(1.3 / 1.68, step1) * Math.pow(1.24 / 1.3, drift1);
  z *= Math.pow(1.06 / 1.24, step2) * Math.pow(0.96 / 1.06, drift2);
  // 最近的时候对着她的脸，退到整个房间都看得见时，她在画面中间
  const wide = clamp((1 / 1.84 - 1 / z) / (1 / 1.84 - 1));
  const lonely = clamp(0.5 * step1 + 0.5 * step2 + 0.15 * drift2);
  const rot = 0.03 * creep * (1 - clamp(relief)) - 0.022 * lonely;
  return { z, wide, rot, lonely, creep, hit, relief: clamp(relief) };
}

/** 她的神情：咬着嘴唇，按下去闭上眼，松口气笑一下，盯着屏幕等，最后撑不住睡着。drowsy 是有多困，0 到 1 */
function waitingFace(abs, drowsy) {
  if (abs < EV.send3) return { eyes: "open", brows: "worried", mouth: "bite" };
  if (abs < EV.send3 + 0.35) return { eyes: "shut", mouth: "flat" };
  if (abs < EV.send3 + 0.55) return { eyes: "happy", mouth: "smile" };
  if (abs < EV.late1) return { eyes: "open", mouth: "smile" };
  const eyes = drowsy > 0.6 ? "shut" : drowsy > 0.2 ? "sleepy" : "open";
  return { eyes, brows: "sad", mouth: "flat" };
}

/** 她按下发送，等他回。01:30 又发一条，03:00 再发一条，屏幕暗下去，她捧着手机睡着了 */
function sendsAndWaits(c, abs) {
  const { z, wide, rot, lonely, creep, hit, relief } = herCamera(abs);
  const { x, y, s } = HER_SIT;
  const lookY = lerp(y, y + 200, wide),
    screenY = lerp(790, 960, wide) + 50 * lonely + Math.cos(abs * 83) * 6 * hit;
  const drowsy = smooth(phase(abs, EV.late2 + 0.05, EV.nightFalls - 0.1));
  const asleep = smooth(phase(abs, EV.late2 + 0.2, EV.nightFalls));
  // 每发出去一条，屏幕的光在她脸上闪一下
  const fade = (at, seconds) => (abs >= at ? Math.exp(-(abs - at) / seconds) : 0);
  const flare = fade(EV.send3, 0.25);
  const flick = Math.max(fade(EV.late1, 0.2), fade(EV.late2, 0.2));
  // 离得近时房间是虚的，退远了就清楚
  fillBg(c, "#140d1c");
  const blur = 6 * (1 - wide);
  const near = 1 + (z - 1) * lerp(0.45, 1, wide);
  const behind = (b) => camera(b, x, lookY, near, rot * 0.6, 540 - x, screenY - lookY);
  const room = (b) => {
    behind(b);
    herRoomNight(b, abs, { lamp: 1, things: { bear, lamp } });
  };
  if (blur > 0.2) blurred(c, blur, room, "herSendRoom");
  else {
    c.save();
    room(c);
    c.restore();
  }
  c.save();
  camera(c, x, lookY, z, rot, 540 - x, screenY - lookY);
  const phoneY = 236 + 30 * drowsy;
  herUnderDuvet(
    c,
    {
      ...waitingFace(abs, drowsy),
      tears: 0.2,
      blush: abs < EV.late1 ? 0.45 + 0.3 * relief : 0.4,
      look: [0, 0.6 + 0.2 * drowsy],
      tilt: 0.04 + 0.16 * drowsy,
      headY: 18 * drowsy,
      phoneY,
      handL: [-50, 300 + 30 * drowsy],
      handR: [50, 300 + 30 * drowsy],
    },
    {
      lamp: 1,
      phone: (0.8 + 0.6 * Math.max(flare, flick)) * (1 - 0.85 * asleep),
      things: { she, phone, bear, lamp },
    },
  );
  // 从手机上沿漏出来、照到脸上的光
  const spill = (0.22 + 0.5 * Math.max(flare, 0.6 * flick)) * (1 - asleep);
  she(c, [x, y], s, (k) =>
    phone(k, [x, y + phoneY * s], [92 * s, 176 * s], (b) => {
      b.globalCompositeOperation = "screen";
      glow(b, x, y + (236 - 92) * s, 170, `rgba(255,190,215,${spill.toFixed(3)})`);
      b.globalCompositeOperation = "source-over";
    }),
  );
  c.restore();
  c.save();
  behind(c);
  bearOnBed(c, { bear, lamp });
  c.restore();
  moodOfRoom(c, relief * (1 - lonely), lonely);
  const edges = 0.42 + 0.12 * creep * (abs < EV.send3 ? 1 : 0) - 0.18 * relief * (1 - lonely);
  vignette(c, edges + 0.25 * lonely, 540, lerp(910, 860, wide), 360, lerp(1250, 1200, wide));
}

/** 整个画面的冷暖：刚发出去时暖了 warm 这么多，等不到，就越来越冷、越来越灰 */
function moodOfRoom(c, warm, lonely) {
  if (warm > 0) glow(c, 540, 700, 1100, `rgba(255,190,150,${(0.2 * warm).toFixed(3)})`);
  if (lonely <= 0) return;
  c.save();
  c.globalCompositeOperation = "multiply";
  c.fillStyle = `rgba(150,160,220,${(0.3 * lonely).toFixed(3)})`;
  c.fillRect(-60, -60, W + 120, H + 120);
  c.globalCompositeOperation = "saturation";
  c.fillStyle = `rgba(128,128,128,${(0.4 * lonely).toFixed(3)})`;
  c.fillRect(-60, -60, W + 120, H + 120);
  c.restore();
}

stage(EV.now, (ctx, abs) => {
  if (abs < EV.phoneAgain) wipesTears(ctx, abs);
  else if (abs < WRITES_LOVE) opensChat(ctx, abs);
  else if (abs < DARES) writesLove(ctx, abs);
  else sendsAndWaits(ctx, abs);
  bloom(ctx, 0.2, 24);
});
