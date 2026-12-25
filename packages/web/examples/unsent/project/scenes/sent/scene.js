// 夜里，他把想了一晚上的一大段话发给她，屏住呼吸等。「对方正在输入...」闪了两次，她回了一个字：嗯。
import { bubbleAt, chatScreen } from "../../code/chat.js";
import {
  backOut,
  bloom,
  blurred,
  camera,
  fillBg,
  glow,
  H,
  shake,
  smearV,
  W,
} from "../../code/draw.js";
import {
  HIS_SIT,
  hisArmsInFront,
  hisBokeh,
  hisDuvet,
  hisInBed,
  hisPhoneBack,
  hisRoom,
} from "../../code/his-room.js";
import { crossedLegs, holdPhone } from "../../code/in-bed.js";
import {
  aim,
  aimLerp,
  clueGlow,
  drawPhone,
  kick,
  onPhone,
  phoneBox,
  pulseRings,
  spotlight,
  vignette,
  whip,
} from "../../code/lens.js";
import { clamp, phase, smooth } from "../../code/math.js";
import { actor, carried, cutAt, person, stage } from "../../code/stage.js";
import { hisNightChat, inWin } from "../../code/story.js";
import { BAR, EV } from "../../code/timing.js";

const he = person("he", "他");
const phone = actor("phone", "他的手机");

/** 他的头在画面里的高度 */
const FACE_Y = 800;

/** 手里的手机，中心在头的下面这么远，单位和 drawKid 一样 */
const HELD_Y = 236;

/** 标题栏上对方的名字，「对方正在输入...」就出现在这里。屏幕的坐标 */
const TITLE = [300, 120];

/** 她回的字删空了，镜头就对着聊天最下面的这一块。屏幕的坐标 */
const NOWHERE = { x: 106, y: 700, w: 90, h: 86 };

/** 「对方正在输入...」闪的两次，各是 [开始, 结束] */
const TYPING = [EV.typing1, EV.typing2];

/**
 * 坐在床上捧着手机的他，手机和照在脸上的光都跟着他。他被挪开的话，被子留在床上，盘着的腿露出来；手机单独挪开的话，
 * 手和光跟过去
 */
function himInBed(c, { pose, lit, flare = 0 }) {
  const { x, y, s } = HIS_SIT;
  const inPlace = (draw) => he(c, [x, y], s, draw, 420);
  const held = [x, y + HELD_Y * s];
  /** 手机上方 up 远的一点，手机挪开了就跟过去 */
  const overPhone = (k, up = 0) => carried(k, phone, held, [x, y + (HELD_Y - up) * s]);
  const holding = (k) => ({
    ...holdPhone(k, phone, s, hisPhoneBack),
    ...he.mood(pose),
    ...(he.moved() ? { holding: crossedLegs("he") } : {}),
  });
  const light = (k) => ({ lamp: 1, phone: lit, phoneAt: overPhone(k) });
  if (he.moved()) hisDuvet(c, 0, 0, true);
  inPlace((k) => hisInBed(k, holding(k), light(k)));
  if (!he.moved()) hisDuvet(c, 0, 0, true);
  if (phone.moved()) inPlace((k) => hisArmsInFront(k, holding(k), light(k)));
  // 从手机上沿漏出来的光；消息发出去的时候猛地亮一下
  inPlace((k) => {
    k.save();
    k.globalCompositeOperation = "screen";
    const spill = `rgba(160,190,255,${(0.32 * Math.min(1, lit)).toFixed(3)})`;
    glow(k, ...overPhone(k, 96), 170, spill);
    if (flare > 0.01) {
      const bright = `rgba(200,220,255,${(0.55 * flare).toFixed(3)})`;
      glow(k, ...overPhone(k, 100), 220, bright);
    }
    k.restore();
  });
}

/**
 * 他的近景。身后的房间虚着，镜头动的时候只动一半。参数：
 *   z、rot      镜头推多近、歪多少
 *   dy、jolt    甩镜头时往下偏多少、震动的偏移 [x, y]
 *   cold        画面冷下来多少，0 到 1
 *   pose、lit、flare   给 himInBed：姿势、屏幕多亮、消息发出去那一下多亮
 */
function closeOnHim(c, abs, { z, rot = 0, dy, jolt: [jx, jy], cold = 0, ...him }) {
  const { x, y } = HIS_SIT;
  fillBg(c, "#0c0f1f");
  blurred(
    c,
    1.6 + 0.9 * (z - 1.6),
    (b) => {
      const near = 1 + (z - 1) * 0.62;
      camera(b, x, y, near, rot * 0.6, 540 - x + jx * 0.5, FACE_Y - y + dy * 0.5 + jy * 0.5);
      hisRoom(b, abs, { lamp: 1 });
    },
    "roomBehindHim",
  );
  c.save();
  camera(c, x, y, z, rot, 540 - x + jx, FACE_Y - y + dy + jy);
  himInBed(c, him);
  c.restore();
  // 屏幕的冷光从下面漫上来，四周压暗
  glow(c, 540, H + 80, 1000, `rgba(140,170,255,${(0.18 + 0.15 * cold).toFixed(3)})`);
  if (cold) {
    c.save();
    c.globalCompositeOperation = "multiply";
    c.fillStyle = `rgba(150,170,230,${(0.35 * cold).toFixed(3)})`;
    c.fillRect(-60, -60, W + 120, H + 120);
    c.restore();
  }
  vignette(c, 0.42 + 0.2 * cold, 540, FACE_Y + 120, 360, 1250);
}

/** 他刚把那一大段发出去：屏幕的光在脸上一跳，他屏住呼吸，镜头慢慢凑近，然后顺着他的视线往下甩到手机上 */
function holdsBreath(c, abs) {
  const [off, trail] = whip(abs, EV.whip1, -1150, 0.15, 0.24);
  const sent = abs >= EV.sent;
  const hit = kick(abs, EV.sent, 0.12);
  const creep = clamp(abs / (EV.whip1 - 0.15));
  const flare = sent ? Math.exp(-(abs - EV.sent) / 0.25) : 0;
  const him = {
    z: (1.62 + 0.05 * creep) * (1 + 0.035 * hit),
    dy: off,
    jolt: shake(abs, 6 * hit, 3),
    lit: 0.7 + 0.6 * flare,
    flare,
    pose: {
      eyes: sent && abs < EV.sent + 0.22 ? "wide" : "open",
      brows: "worried",
      mouth: sent ? "flat" : "bite",
      look: [0, 0.62],
    },
  };
  smearV(c, (k) => closeOnHim(k, abs, him), trail, "whipOffFace");
}

/** 他手机上这一刻的聊天，键盘还开着 */
const chatNow = (abs) =>
  hisNightChat(abs, { typing: TYPING.some((span) => inWin(abs, span)), keyboard: true });

/**
 * 手机摆在哪里（p），她回的那个字的气泡在屏幕的哪里（um，中心是 at；没有回就是 null）。「对方正在输入...」一出现，镜头就屏住气
 * 往标题凑；那个字落下来，镜头弹过去，然后几乎不动，只慢慢再近一点。
 */
function lookAtChat(c, abs) {
  // 那个字还没来的时候，也先知道它会落在哪里
  const view = chatNow(Math.max(abs, EV.um1 + 0.2));
  const um = bubbleAt(c, view, view.items.length - 1) ?? NOWHERE;
  const at = [um.x + um.w / 2, um.y + um.h / 2];
  const breath = ([from, to]) =>
    smooth(phase(abs, from, from + 0.2)) * (1 - smooth(phase(abs, to, to + 0.28)));
  const lean = breath(EV.typing1) + breath(EV.typing2);
  let p = aimLerp(aim(300, 640, 540, 1110, 1.0), aim(...TITLE, 540, 600, 1.07), 0.6 * lean);
  if (abs >= EV.um1) {
    const hit = backOut(phase(abs, EV.um1, EV.um1 + 0.16));
    const creep = smooth(phase(abs, EV.um1 + 0.2, EV.hisFace));
    const land = aim(...at, 500, 1080, 1.34, -0.035);
    const end = aim(...at, 510, 1070, 1.34 * 1.06, -0.045);
    p = aimLerp(aimLerp(p, land, hit), end, creep);
    const jolt = kick(abs, EV.um1, 0.12);
    p.cx += Math.sin(abs * 90) * 16 * jolt;
    p.cy += Math.cos(abs * 77) * 12 * jolt;
  }
  return { p, um: um === NOWHERE ? null : um, at };
}

/** 他盯着手机：「对方正在输入...」闪了两次，然后那个字落下来，四周慢慢暗下去，只剩它 */
function waitsForReply(c, abs) {
  const [off, trail] = whip(abs, EV.whip1, -1150, 0.15, 0.24);
  const { p, um, at } = lookAtChat(c, abs);
  const after = smooth(phase(abs, EV.um1 + 0.2, EV.hisFace));
  const title = onPhone(p, ...TITLE),
    word = onPhone(p, ...at);
  /** 从屏幕上的一处扩开的黄圈，rx、ry 是屏幕上的半径 */
  const rings = (k, middle, rx, ry, starts) =>
    pulseRings(k, abs, ...middle, rx * p.s, ry * p.s, starts, p.rot ?? 0);
  smearV(
    c,
    (k) => {
      hisBokeh(k, abs, { shift: [0, off * 0.2], dark: 0.3 * after });
      k.save();
      k.translate(0, off);
      phone(k, ...phoneBox(p), (q) => {
        drawPhone(q, abs, p, (screen) => chatScreen(screen, abs, chatNow(abs)), {
          buzz: abs >= EV.um1 ? 1 - phase(abs, EV.um1, EV.um1 + 0.25) : 0,
        });
        // 标题栏上的提示是给观众看的，他的眼睛一直在屏幕下面
        for (const span of TYPING) clueGlow(q, ...title, 260 * p.s, inWin(abs, span) ? 1 : 0);
        rings(
          q,
          title,
          170,
          40,
          TYPING.map(([from]) => from),
        );
        // 圈住那个字；回得长一点，圈就大一点
        if (um)
          rings(q, word, Math.max(64, um.w / 2 + 23.5), Math.max(46, um.h / 2 + 3), [
            EV.um1 + 0.05,
            EV.um1 + 0.45,
          ]);
      });
      // 暗的是整个画面，手机挪开了，亮圈跟过去
      const [x, y] = carried(k, phone, phoneBox(p)[0], word);
      spotlight(k, x, y, 320 * phone.value("scale"), 0.75 * after);
      k.restore();
    },
    trail,
    "whipToPhone",
  );
}

/** 他看见了：先是一惊，再慢慢明白过来，难过。镜头推近、歪一点，光冷下去；最后跟着他垂下的眼睛往下甩 */
function sinksIn(c, abs) {
  const snap = backOut(phase(abs, EV.hisFace, EV.hisFace + 0.13));
  const sad = smooth(phase(abs, EV.hisFace + 0.6, BAR(2)));
  const droop = smooth(phase(abs, EV.hisFace + 0.75, EV.hisFace + 1.15));
  const [off, trail] = whip(abs, cutAt(BAR(2)), -900, 0.13, 0.22);
  const face =
    abs < EV.hisFace + 0.37
      ? { eyes: "wide", brows: "up", mouth: "o", look: [0, 0.5] }
      : abs < EV.hisFace + 0.77
        ? { eyes: "open", brows: "worried", mouth: "flat", look: [0, 1] }
        : { eyes: "sad", brows: "sad", mouth: "frown", look: [0, 1] };
  const him = {
    z: 1.95 * (1 + 0.07 * snap) * (1 + 0.16 * sad),
    rot: -0.045 * sad,
    dy: off,
    jolt: shake(abs, 9 * kick(abs, EV.hisFace, 0.1), 5),
    lit: 0.65,
    cold: sad,
    pose: { ...face, tilt: -0.06 * droop, headY: 10 * droop },
  };
  smearV(c, (k) => closeOnHim(k, abs, him), trail, "whipOffSadFace");
}

stage(0, (ctx, abs) => {
  if (abs < EV.whip1) holdsBreath(ctx, abs);
  else if (abs < EV.hisFace) waitsForReply(ctx, abs);
  else sinksIn(ctx, abs);
  bloom(ctx, 0.22, 24);
});
