// 他掉眼泪了。镜头冲进他的眼睛：手机上「对方正在输入...」又闪了两次，然后没有了。画面慢慢沉进那个「嗯」里。
import { chatScreen } from "../../code/chat.js";
import { bloom, blurred, glow, H, litFigure, rr, W, zoomBlur } from "../../code/draw.js";
import { HIS_SIT, hisBokeh, hisPhoneBack, hisRoom } from "../../code/his-room.js";
import { armsInFront, crossedLegs, holdPhone } from "../../code/in-bed.js";
import { drawKid } from "../../code/kid.js";
import {
  aim,
  clueGlow,
  drawPhone,
  onPhone,
  phoneBox,
  pulseRings,
  vignette,
} from "../../code/lens.js";
import { clamp, lerp, phase, smooth } from "../../code/math.js";
import { CHAT_FROM, wordAt, wordPlacement, wordSpotlight } from "../../code/one-word.js";
import { FACE_ON_FRAME, FACE_SIZE, portraitScale } from "../../code/portrait.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { hisNightChat, inWin } from "../../code/story.js";
import { beatAt, EV, pulse, sinceBeat } from "../../code/timing.js";

const he = person("he", "他");
const phone = actor("phone", "他的手机");

/** 他的头在这里，这么大。镜头怎么推近是另外算的。 */
const HEAD = [540, 860];

const HEAD_S = 1.25;

/** 他捧着的手机比坐在床上时低多少 */
const PHONE_DOWN = 44;

/** 手机照到他脸上的光从手机的这里来；手机的中心在 PHONE_AT。0, 0 是他的头，单位和 drawKid 一样 */
const PHONE_AT = [0, 236 + PHONE_DOWN];

const LIGHT_AT = [0, 256];

/** 眼睛离脸的中线多远、在头的中心下面多远，单位和 drawKid 一样 */
const EYE_X = 52;

const EYE_Y = 36;

/** 眼珠里映着的手机画面，是画面缩小成这么高，和画面一样是竖的 */
const PUPIL_H = 11 * HEAD_S;

const PUPIL_W = (PUPIL_H * 9) / 16;

/** 眼珠里那个画面的中心：side 是 -1（画面左边的眼睛）或 1 */
const pupilAt = (side) => [HEAD[0] + (side * EYE_X + 3) * HEAD_S, HEAD[1] + (EYE_Y + 3) * HEAD_S];

/** 倒影在上一个镜头结束时有多大、在画面多高，他真的脸就从那里开始 */
const REFLECTION_S = FACE_SIZE * portraitScale(EV.mirrorEnd);

const REFLECTION_Y = FACE_ON_FRAME + 14 * REFLECTION_S;

/** 镜头从这一刻起冲进他的眼睛，之前停在 NEAR 倍 */
const DIVE_FROM = beatAt(43);

const NEAR = 3.3;

/** 冲到最后，眼珠里的画面正好铺满整个画面 */
const FULL = H / PUPIL_H;

/** 这些表情里看不见眼珠 */
const EYES_CLOSED = ["shut", "happy", "sleepy"];

/** 标题栏上「对方正在输入...」出现的两段时间 */
const TYPING = [EV.typingA, EV.typingB];

/** a 到 b 按倍数走，k 是走了多少，推近时快慢看着才均匀 */
const zoomBetween = (a, b, k) => Math.exp(lerp(Math.log(a), Math.log(b), k));

/** 他盯着的那个「嗯」：黑从四周收拢，拍子上亮一下、荡开一圈白。x、y 是它在画面的哪里。 */
function wordGlow(c, abs, { x, y, s, rot, dark }) {
  wordSpotlight(c, x, y, s, dark);
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, x, y, 120 * s, `rgba(150,180,255,${(0.16 + 0.2 * pulse(abs, 6)).toFixed(3)})`);
  c.restore();
  const k = sinceBeat(abs) / 0.5;
  if (k >= 1) return;
  c.save();
  c.globalAlpha = 0.55 * (1 - k);
  c.strokeStyle = "#e8eeff";
  c.lineWidth = 4;
  c.beginPath();
  c.ellipse(x, y, (52 + 46 * k) * s, (40 + 36 * k) * s, rot, 0, Math.PI * 2);
  c.stroke();
  c.restore();
}

/** 他没留意的线索：标题栏上的「对方正在输入...」每次出现，都亮起黄光、荡开两圈。p 是手机怎么摆的。 */
function typingClue(c, abs, p) {
  const [x, y] = onPhone(p, 300, 120);
  const seen = TYPING.map(
    ([from, to]) => smooth(phase(abs, from, from + 0.1)) * (1 - smooth(phase(abs, to, to + 0.1))),
  );
  clueGlow(c, x, y, 220 * p.s, Math.max(...seen));
  const starts = TYPING.flatMap(([from]) => [from + 0.02, from + 0.2]);
  pulseRings(c, abs, x, y, 150 * p.s, 40 * p.s, starts, p.rot);
}

/** 夜里他的手机，一点一点沉进她那个「嗯」里。put 把手机放到它该在的地方。 */
function sinkIntoWord(c, abs, put) {
  const chat = hisNightChat(abs, { typing: TYPING.some((span) => inWin(abs, span)) });
  const word = wordPlacement(abs);
  const p = aim(...wordAt(c, chat), word.x, word.y, word.s, word.rot);
  hisBokeh(c, abs, { dark: 0.9 });
  put(c, ...phoneBox(p), (k) => {
    drawPhone(k, abs, p, (screen) => chatScreen(screen, abs, chat), { halo: 1 - word.dark * 0.6 });
    wordGlow(k, abs, word);
    typingClue(k, abs, p);
  });
}

/** 眼珠里映着的手机：下一个画面里手机挪了多少，缩小的这里也按比例挪多少，冲进去才接得上 */
function phoneInEye(c, at, size, draw) {
  if (!phone.moved()) return draw(c);
  c.save();
  c.translate(at[0] + phone.value("x"), at[1] + phone.value("y"));
  c.rotate((phone.value("rotation") * Math.PI) / 180);
  c.scale(phone.value("scale"), phone.value("scale"));
  c.translate(-at[0], -at[1]);
  draw(c);
  c.restore();
}

/** 两只眼睛的眼珠里都映着手机的画面。into 是冲进去多少，0 到 1。 */
function phoneInEyes(c, abs, into) {
  for (const side of [-1, 1]) {
    const [x, y] = pupilAt(side);
    c.save();
    rr(c, x - PUPIL_W / 2, y - PUPIL_H / 2, PUPIL_W, PUPIL_H, 1.6 * HEAD_S * (1 - into));
    c.clip();
    c.translate(x - PUPIL_W / 2, y - PUPIL_H / 2);
    c.scale(PUPIL_W / W, PUPIL_H / H);
    sinkIntoWord(c, abs, phoneInEye);
    c.fillStyle = `rgba(150,180,255,${(0.35 * (1 - into)).toFixed(3)})`;
    c.fillRect(0, 0, W, H);
    c.restore();
  }
}

/** 捧着手机哭的他，画在 HEAD。dive 是冲进眼睛的进度，0 到 1。 */
function crying(c, abs, dive) {
  const into = smooth(dive);
  const view = c.getTransform();
  he(c, HEAD, HEAD_S, (d) => {
    // 刚开始往眼睛里冲，挪开的他就回到镜头对着的地方，正好从眼珠里穿过去
    if (he.moved() && dive > 0) {
      const now = d.getTransform();
      const back = (key) => lerp(now[key], view[key], smooth(clamp(dive * 2)));
      d.setTransform(back("a"), back("b"), back("c"), back("d"), back("e"), back("f"));
    }
    const held = holdPhone(d, phone, HEAD_S, hisPhoneBack, { down: PHONE_DOWN });
    // 两只手往外、往上一点，托着手机的下半截
    held.handL = [held.handL[0] - 2, held.handL[1] - 4];
    held.handR = [held.handR[0] + 2, held.handR[1] - 4];
    const pose = {
      body: "bust",
      ...he.mood({
        eyes: "teary",
        brows: "sad",
        mouth: "wobble",
        look: [0, 0.85],
        tears: 0.45 + 0.55 * smooth(phase(abs, EV.mirrorEnd, EV.mirrorEnd + 0.6)),
      }),
      ...held,
      ...(he.moved() && { holding: crossedLegs("he") }),
    };
    const light = carried(d, phone, PHONE_AT, LIGHT_AT, HEAD_S);
    const lit = (draw) =>
      litFigure(d, (k) => draw(k, ...HEAD, HEAD_S, pose), {
        shade: 0.34,
        shadeCol: "rgb(10,12,34)",
        lights: [
          {
            x: HEAD[0] + light[0] * HEAD_S,
            y: HEAD[1] + light[1] * HEAD_S,
            r: 460,
            rgb: "160,190,255",
            a: 0.36,
          },
        ],
        rim: { ux: 1, uy: -0.4, rgb: "160,185,255", a: 0.45 },
      });
    lit(drawKid);
    d.save();
    // 闭着眼看不见眼珠，冲进去的时候才露出来
    if (EYES_CLOSED.includes(pose.eyes)) d.globalAlpha *= smooth(phase(dive, 0.3, 0.7));
    phoneInEyes(d, abs, into);
    d.restore();
    // 手机挪开以后，它和拿着它的手在脸的前面；往眼睛里冲的时候淡掉
    if (!phone.moved() || into >= 1) return;
    d.globalAlpha *= 1 - into;
    lit(armsInFront);
  });
}

/** 屏幕亮了，倒影变成他真的脸，还是那个位置、那么大。他哭了；镜头推近他的眼睛，再从一只眼睛里冲进去。 */
function hisTears(c, abs) {
  const near = smooth(phase(abs, EV.mirrorEnd + 0.15, DIVE_FROM));
  const dive = phase(abs, DIVE_FROM, CHAT_FROM);
  const into = smooth(dive);
  const z =
    dive > 0 ? zoomBetween(NEAR, FULL, into) : zoomBetween(REFLECTION_S / HEAD_S, NEAR, near);
  // 镜头对着的点先从脸移到两眼中间，再移到右边那只眼珠
  const eyesY = HEAD[1] + EYE_Y * HEAD_S;
  const pupil = pupilAt(1);
  const toPupil = smooth(clamp(dive / 0.6));
  const fx = 540 + (pupil[0] - 540) * toPupil,
    fy = (HEAD[1] + (eyesY - HEAD[1]) * near) * (1 - toPupil) + pupil[1] * toPupil;
  // 那个点在画面的 540, y
  const y = lerp(REFLECTION_Y, 900, near) + 60 * into;
  // 关了灯的房间虚着，只跟着动一半
  hisBokeh(c, abs, { dark: 0.9, zoom: 1 + 0.6 * near + 3 * into });
  blurred(
    c,
    3 + 5 * near,
    (b) => {
      const zoom = 1 + (z - 1) * 0.5;
      b.translate(540, y);
      b.scale(zoom, zoom);
      b.translate(-fx, -fy);
      b.translate(...HEAD);
      b.scale(HEAD_S / HIS_SIT.s, HEAD_S / HIS_SIT.s);
      b.translate(-HIS_SIT.x, -HIS_SIT.y);
      hisRoom(b, abs, { lamp: 0, lights: 0.25 });
    },
    "tearsRoom",
    0.75 * (1 - into),
  );
  const figure = (k) => {
    k.save();
    k.translate(540, y);
    k.scale(z, z);
    k.translate(-fx, -fy);
    crying(k, abs, dive);
    k.restore();
  };
  zoomBlur(c, figure, 540, y, 0.4 * Math.sin(Math.PI * into), "eyeRush");
  // 眼珠四周越来越黑，只剩里面的画面
  if (dive > 0) {
    const r0 = Math.hypot(PUPIL_W, PUPIL_H) * 0.5 * z;
    const g = c.createRadialGradient(540, y, r0, 540, y, r0 * 1.8 + 40);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(2,3,10,${(0.92 * smooth(clamp(dive * 1.6))).toFixed(3)})`);
    c.fillStyle = g;
    c.fillRect(-60, -60, W + 120, H + 120);
  }
  if (into < 1) {
    c.save();
    c.globalAlpha = 1 - into;
    vignette(c, 0.85, 540, 900, 260, 950);
    c.restore();
  }
  // 屏幕亮起来的那一下冷光
  const lit = 1 - phase(abs, EV.mirrorEnd, EV.mirrorEnd + 0.25);
  if (lit > 0) {
    c.fillStyle = `rgba(190,210,255,${(0.25 * lit * lit).toFixed(3)})`;
    c.fillRect(-60, -60, W + 120, H + 120);
  }
}

stage(EV.mirrorEnd, (ctx, abs) => {
  if (abs < CHAT_FROM) hisTears(ctx, abs);
  else sinkIntoWord(ctx, abs, phone);
  bloom(ctx, 0.22, 24);
});
