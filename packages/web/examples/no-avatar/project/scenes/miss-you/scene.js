// 手机放在桌上，他在键盘上一笔一笔写下：我想你了。没有发出去。屏幕自己暗了，黑屏里映出一张老人的脸。他点亮屏幕，锁屏是年轻的他抱着小时候的她。
import { boothFront, deskTop } from "../../code/booth.js";
import { L_PHOTO, phoneContact } from "../../code/desk-detail.js";
import {
  blurred,
  easeInOut,
  easeOut,
  filtered,
  fit,
  glow,
  rr,
  smearV,
  text,
} from "../../code/draw.js";
import { photoOnDesk, wholeDad } from "../../code/his-face.js";
import { hisPost } from "../../code/his-phone.js";
import { drawPhone, halo, tap, whip } from "../../code/lens.js";
import { FONT } from "../../code/look.js";
import { clamp, phase } from "../../code/math.js";
import { phoneBox, SH, statusBar, SW } from "../../code/phone.js";
import { actor, carried, person, stage, through } from "../../code/stage.js";
import { DATE_LINE, LATER_TIME, LOCK_TIME, MISS_YOU, WRITTEN_TIME } from "../../code/story.js";
import { EV } from "../../code/timing.js";
import { writingFinger, writingPage } from "../../code/video-app.js";
import { dadLock, PHOTO_FACE, PHOTO_SCALE } from "../../code/wallpaper.js";

const dad = person("dad", "爸爸", { who: "dad" });
const phone = actor("phone", "他的手机");
const print = actor("photoLittle", "桌上她小时候的照片");
const photoHer = person("photoHer", "她和男朋友合照里的她", { who: "girl" });
const youngDad = person("youngDad", "锁屏照片里年轻的爸爸", { who: "dad" });
const littleShe = person("littleShe", "锁屏照片里小时候的她", { who: "girl" });

/** 她的照片在桌上的 [x, y, 转多少, 大小, 哪一张] */
const PRINT = [...L_PHOTO, 1.18, 0];

/** 手机屏幕上，手写键盘从这个高度开始，再往下全是键盘 */
const PAD_TOP = 500;

/** 他写的字，一个一个写 */
const CHARS = [...MISS_YOU];

/** 从键盘出来到写第一个字，隔这么多秒 */
const BEFORE_WRITING = 0.2;

/** 全部写完用几秒，字多字少都一样 */
const WRITING = 0.8;

/** 每个字用几秒 */
const EACH = WRITING / Math.max(1, CHARS.length);

/** 第 i 个字从什么时候开始写。前一个字写完，后一个字就叠在上面写 */
const writeAt = (i) => EV.padUp + BEFORE_WRITING + i * EACH;

/** 写完最后一个字，手指抬起来 */
const LIFTED = writeAt(CHARS.length);

/** 从这时起他看着写好的话，镜头慢慢移向发送键，又退回来 */
const THINK = LIFTED + 0.1;

/** 屏幕重新亮起来 */
const LIT = EV.wake + 0.05;

/** 屏幕上的发送键在哪里 */
const SEND_AT = [535, 560];

/** 屏幕上映出的脸在哪里：和锁屏照片里他的脸在同一处 */
const FACE = [PHOTO_FACE[0] * SW, PHOTO_FACE[1] * SH];

/** 每个字写到了几成、墨还有多浓：写下一个字时，上一个字淡掉 */
function inksAt(abs) {
  return CHARS.map((ch, i) => {
    const from = writeAt(i),
      to = writeAt(i + 1);
    const last = i === CHARS.length - 1;
    const fade = 1 - phase(abs, to, to + (last ? 0.24 : 0.16));
    return {
      ch,
      k: phase(abs, from, to - 0.02),
      alpha: abs < from ? 0 : abs < to ? 1 : fade,
    };
  });
}

/** 输入框里已经认出了几个字：写下一个字时认出上一个，最后一个等手指抬起来 */
const recognised = (abs) =>
  CHARS.filter((_, i) => abs >= writeAt(i + 1) + (i === CHARS.length - 1 ? 0.06 : 0)).length;

/** 正在写第几个字，没在写是 -1 */
const writingNow = (abs) => CHARS.findIndex((_, i) => abs >= writeAt(i) && abs < writeAt(i + 1));

/** 写着第 i 个字时的候选字，最多五个：参数里用这个字开头的那一行，没有就只有它自己 */
function candidates(i) {
  const rows = aq.param("candidates").split("\n");
  const row = rows.find((each) => each.trim().startsWith(CHARS[i])) ?? CHARS[i];
  return [...row.trim()].slice(0, 5);
}

/** 她的照片变暖一点，像暗处唯一的暖光。bottom 是照片露到屏幕的哪个高度 */
function warmPhoto(p, bottom) {
  p.save();
  p.globalCompositeOperation = "soft-light";
  p.fillStyle = "rgba(255,140,50,0.6)";
  p.fillRect(0, 0, SW, bottom);
  p.globalCompositeOperation = "screen";
  glow(p, SW * 0.42, bottom * 0.45, 420, "rgba(255,170,95,0.2)");
  p.restore();
}

/** 照片的暖光落在键盘上面一截，从 top 往下淡掉。up 是键盘出来了多少 */
function warmSpill(p, top, up) {
  const g = p.createLinearGradient(0, top, 0, top + 360);
  g.addColorStop(0, `rgba(255,150,80,${(0.16 * up).toFixed(3)})`);
  g.addColorStop(1, "rgba(255,150,80,0)");
  p.save();
  p.globalCompositeOperation = "screen";
  p.fillStyle = g;
  p.fillRect(0, top, SW, 360);
  p.restore();
}

/** 照片底下的输入框，他点一下，键盘就出来 */
function commentBar(p) {
  p.fillStyle = "rgba(20,21,29,0.72)";
  rr(p, 24, 1150, SW - 48, 64, 32);
  p.fill();
  const hint = aq.param("hint");
  const size = fit(p, hint, 30, SW - 120, FONT.ui);
  text(p, hint, 60, 1182, { size, font: FONT.ui, fill: "#b8b9c2", align: "left" });
}

/** 从底下滑上来的手写键盘，和他写的字 */
function handwriting(p, abs, up) {
  p.fillStyle = `rgba(0,0,0,${(0.08 * up).toFixed(3)})`;
  p.fillRect(0, 0, SW, PAD_TOP);
  const now = writingNow(abs);
  const done = recognised(abs);
  const choosing = now >= 0 ? now : done > 0 && abs < THINK ? done - 1 : -1;
  p.save();
  p.translate(0, (1 - up) * (SH - PAD_TOP));
  writingPage(p, {
    draft: CHARS.slice(0, done).join(""),
    hint: aq.param("hint"),
    caret: Math.floor(abs * 2) % 2 === 0,
    inks: inksAt(abs),
    cands: choosing >= 0 ? candidates(choosing) : undefined,
    top: PAD_TOP,
  });
  p.restore();
}

/** 熄屏以前的屏幕：她的照片，照片下面的键盘和写好的话。没人碰它，熄屏前先暗一点 */
function draftScreen(p, abs) {
  const up = easeOut(phase(abs, EV.padUp, EV.padUp + 0.16));
  const photoBottom = SH - (SH - PAD_TOP) * up;
  // 照片跟着键盘往上走，她的笑脸一直露着
  through(p, [0, 0, SW, photoBottom], () => {
    p.save();
    p.translate(0, -330 * up);
    hisPost(p, abs, { her: photoHer });
    p.restore();
  });
  warmPhoto(p, photoBottom);
  if (up > 0) {
    const time = abs < EV.minute ? LATER_TIME : WRITTEN_TIME;
    statusBar(p, { time, battery: 0.3 });
  }
  if (up < 1) {
    p.save();
    p.globalAlpha = 1 - up;
    commentBar(p);
    p.restore();
  }
  if (up > 0) {
    handwriting(p, abs, up);
    warmSpill(p, photoBottom, up);
  }
  // 他没按的发送键：镜头停在它上面时微微发亮
  const hover = towardSend(abs);
  if (hover > 0.01)
    glow(p, SEND_AT[0], SEND_AT[1], 120, `rgba(255,70,100,${(0.6 * hover).toFixed(3)})`);
  const dim = 0.45 * clamp((abs - EV.dim) / 0.12);
  if (dim > 0) {
    p.fillStyle = `rgba(0,0,0,${dim.toFixed(3)})`;
    p.fillRect(0, 0, SW, SH);
  }
}

/** 黑屏里映出的他，慢慢显出来；亮屏时淡掉。mix 是锁屏亮了多少 */
function reflection(p, abs, mix) {
  p.fillStyle = "#040507";
  p.fillRect(0, 0, SW, SH);
  const ghost = 0.6 * clamp((abs - EV.sleep) / 0.35) * (1 - mix);
  const pose = dad.mood({
    coat: true,
    eyes: "tired",
    look: [0, 0.2],
    brows: "worried",
    mouth: "flat",
    tilt: 0.03,
  });
  // 先整个画好再变淡，身上叠着的部分才不会透出来
  const him = (q) =>
    dad(q, FACE, PHOTO_SCALE, (k) => wholeDad(k, dad, FACE, PHOTO_SCALE, pose), 620);
  if (ghost > 0.005) filtered(p, "none", him, "reflection", ghost);
  p.fillStyle = `rgba(4,8,20,${(0.5 * (1 - mix)).toFixed(3)})`;
  p.fillRect(0, 0, SW, SH);
}

/** 他手机的屏幕：写话，熄屏，再点亮，老去的脸化成锁屏照片里年轻的脸 */
function screen(p, abs) {
  if (abs < EV.sleep) {
    draftScreen(p, abs);
    return;
  }
  const mix = clamp((abs - LIT) / 0.55);
  if (mix < 1) reflection(p, abs, mix);
  const words = { time: LOCK_TIME, date: DATE_LINE };
  const lock = (q) => dadLock(q, words, { dad: youngDad, she: littleShe });
  if (mix >= 1) lock(p);
  else if (mix > 0) filtered(p, "none", lock, "lock screen", mix);
}

/** 手指点在屏幕上的地方：点输入框，一笔一笔写，最后点亮屏幕 */
function touches(abs) {
  const now = writingNow(abs);
  const k = now >= 0 ? inksAt(abs)[now].k : 0;
  const pen = k > 0 && k < 1 ? writingFinger(k, PAD_TOP) : null;
  return [
    tap(abs, EV.padUp, 300, 1182),
    ...(pen ? [{ x: pen[0], y: pen[1], k: 1 }] : []),
    tap(abs, LIT, 300, 1100),
  ];
}

/** 从一个位置走到另一个，k 是走了多少；大小按倍数变，推近才匀 */
const between = (p, q, k) => ({
  cx: p.cx + (q.cx - p.cx) * k,
  cy: p.cy + (q.cy - p.cy) * k,
  s: p.s * Math.pow(q.s / p.s, k),
  rot: p.rot + (q.rot - p.rot) * k,
});

/** 镜头凑近时手机的位置：写好的话和映出的脸都在画面中间。s 是手机多大 */
const near = (s) => ({ cx: 535, cy: 830 + (SH / 2 - FACE[1]) * s, s, rot: 0.035 });

/** 镜头对准发送键时手机的位置 */
const AT_SEND = {
  cx: 575 - (SEND_AT[0] - 300) * 1.8,
  cy: 820 - (SEND_AT[1] - 640) * 1.8,
  s: 1.8,
  rot: 0.045,
};

/** 手机拿在手里时的位置，下一个场景从这里接着演 */
const IN_HAND = { cx: 540, cy: 900, s: 1, rot: 0 };

/** 镜头移向发送键走了多少，0 到 1 */
const goToSend = (abs) => easeInOut(phase(abs, THINK, THINK + 0.75));

/** 镜头离开发送键走了多少，0 到 1 */
const leaveSend = (abs) => easeInOut(phase(abs, THINK + 0.95, EV.sleep - 0.15));

/** 镜头离发送键多近，0 到 1 */
const towardSend = (abs) => 0.9 * goToSend(abs) * (1 - leaveSend(abs));

/** 躺在桌上的手机在画面里的位置：镜头先凑到发送键，退回那句话，对着映出的脸慢慢推近，再顺着照片从他的脸移到她的脸 */
function deskPlace(abs) {
  const rest = {
    cx: 540,
    cy: 880,
    s: 0.92 * (1 + 0.05 * easeInOut(phase(abs, EV.desk, THINK))),
    rot: 0.06,
  };
  const ponder = easeInOut(phase(abs, EV.sleep, EV.wake));
  const fond = easeInOut(phase(abs, EV.wake + 0.25, EV.pullBack + 0.15));
  const close = near(1.6 * (1 + 0.09 * ponder) * (1 + 0.03 * fond));
  close.cy -= 170 * fond;
  return between(between(rest, AT_SEND, 0.9 * goToSend(abs)), close, leaveSend(abs));
}

/** 他忽然想看看女儿，把手机拿了起来：从桌上到手里走了多少，0 到 1 */
const pickedUp = (abs) => easeInOut(phase(abs, EV.pullBack, EV.unlock));

/** 他想得多出神，0 到 1：手机四周跟着变虚、变暗 */
const lostInThought = (abs) => easeInOut(phase(abs, THINK, EV.sleep)) * (1 - pickedUp(abs));

/** 让桌子跟着躺在上面的手机走，place 是手机的位置 */
function onDesk(c, place) {
  c.translate(place.cx, place.cy);
  c.rotate(place.rot - 0.06);
  c.scale(place.s / 0.92, place.s / 0.92);
  c.translate(-540, -880);
}

/** 俯拍桌面，手机躺在中间；最后手机拿起来，桌子化成他身后的岗亭 */
function deskFromAbove(c, abs) {
  const light = abs < EV.dim ? 1 : abs < EV.sleep ? 0.55 : abs < LIT ? 0 : 1;
  const lying = deskPlace(abs);
  const thought = lostInThought(abs);
  // 照片或手机挪开以后，桌子上不画它们和它们的影子，下面单独画
  const loose = phone.moved() || print.moved();
  const desk = (k) => {
    onDesk(k, lying);
    deskTop(k, abs, {
      lonely: true,
      photos: !loose,
      phoneLight: loose ? 0 : light,
      phoneResting: !loose,
    });
    photoOnDesk(k, print, PRINT, loose, true);
  };
  if (thought > 0.02) blurred(c, 3.5 * thought, desk, "desk");
  else {
    c.save();
    desk(c);
    c.restore();
  }
  const up = pickedUp(abs);
  if (up > 0) {
    const room = (k) => boothFront(k, abs, { lonely: true });
    blurred(c, 9, room, "booth", up, "source-over", " brightness(0.75)");
  }
  const place = between(lying, IN_HAND, up);
  const [middle, size] = phoneBox(place);
  phone(c, middle, size, (k) => {
    if (loose) {
      k.save();
      k.globalAlpha = 1 - up;
      onDesk(k, lying);
      phoneContact(k, light, true, true);
      k.restore();
    }
    if (up > 0) halo(k, place, up, "150,180,255");
    drawPhone(k, abs, place, (p) => screen(p, abs), { old: true, touches: touches(abs) });
  });
  if (thought > 0.01) {
    // 四周暗下去，只剩写着那句话、映出他的脸的地方
    const [x, y] = carried(c, phone, middle, [place.cx, place.cy - 77 * place.s]);
    const v = c.createRadialGradient(x, y, 260, x, y + 60, 1150);
    v.addColorStop(0, "rgba(5,8,14,0)");
    v.addColorStop(0.5, `rgba(5,8,14,${(0.3 * thought).toFixed(3)})`);
    v.addColorStop(1, `rgba(5,8,14,${(0.72 * thought).toFixed(3)})`);
    c.fillStyle = v;
    c.fillRect(-60, -60, 1200, 2040);
  }
}

stage(EV.desk, (ctx, abs) => {
  // 开头接着上一个场景往下甩的镜头，桌面从模糊里滑进来
  const [dy, smear] = abs < EV.desk + 0.24 ? whip(abs, EV.desk, -900, 0.14, 0.24) : [0, 0];
  const draw = (c) => {
    c.translate(0, dy);
    deskFromAbove(c, abs);
  };
  smearV(ctx, draw, smear, "desk whip");
});
