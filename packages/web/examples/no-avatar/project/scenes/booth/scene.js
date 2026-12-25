// 镜头往后拉：雪夜的岗亭里，一个穿保安制服的人背对着我们，一个人看着手机。他叹了口气。
import { boothBack } from "../../code/booth.js";
import {
  blurred,
  camera,
  easeInOut,
  easeOut,
  glow,
  litFigure,
  onScreen,
  oval,
  paint,
  smearV,
} from "../../code/draw.js";
import { wholeDad } from "../../code/his-face.js";
import {
  BOOTH_BLUR,
  boothLight,
  darkEdges,
  haloStrength,
  hisPost,
  IN_BOOTH,
  missing,
  PHONE_AT,
} from "../../code/his-phone.js";
import { COOL, drawPhone, halo, lerpRgb, phoneVignette, WARM, whip } from "../../code/lens.js";
import { clamp, phase } from "../../code/math.js";
import { SH, SW } from "../../code/phone.js";
import { actor, carried, cutAt, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

const dad = actor("dad", "爸爸", {}, { round: true });
const phone = actor("phone", "他的手机");
const photoHer = person("photoHer", "她和男朋友合照里的她", { who: "girl" });

/** 他从背后看，画多大 */
const DAD_S = 1.12;

/** 他的头在这个高度 */
const DAD_Y = 1170;

/** 叹气时上身从胯这里伸长、缩短，衣摆几乎不动 */
const HIP = 1880;

/** 上一个场景结束时，屏幕的光已经暖到什么程度，0 到 1 */
const WARMTH = missing(EV.booth);

/** 镜头从手机退到看得见整间岗亭，要这么多秒 */
const BACK_OUT = 1.5;

/** 他在画面里占多大：从头顶到衣摆，两边到肩膀。x 是他在哪里 */
const dadAt = (x) => [
  [x, DAD_Y + 217 * DAD_S],
  [568 * DAD_S, 845 * DAD_S],
];

/** 他叹气的动作：低头看照片，抬眼看窗外，吸一口长气，停一下，再慢慢呼出来，肩膀比原来更低 */
function sigh(abs) {
  const lookOut = easeInOut(phase(abs, EV.sigh - 0.45, EV.sigh - 0.05));
  const lean = easeInOut(phase(abs, EV.booth + 0.2, EV.booth + 1.3)) * (1 - lookOut);
  const inhale = easeInOut(phase(abs, EV.sigh - 0.2, EV.sigh + 0.32));
  const exhale = easeOut(phase(abs, EV.sigh + 0.44, EV.sigh + 1));
  const chest = inhale * (1 - exhale);
  return {
    tall: 1 + 0.04 * chest - 0.032 * exhale,
    wide: 1 + 0.018 * chest - 0.008 * exhale,
    headY: 11 * lean - 8 * lookOut * (1 - exhale) - 7 * chest + 26 * exhale,
    tilt: 0.1 * lean - 0.02 * lookOut * (1 - exhale) + 0.07 * exhale,
  };
}

/** 他呼出的一团白气，从帽子上方升起来。x 是他在哪里，pose 是 sigh 的结果 */
function breath(c, abs, x, pose) {
  const out = EV.sigh + 0.44;
  const puff = phase(abs, out, out + 0.9);
  if (puff <= 0 || puff >= 1) return;
  const top = HIP - (HIP - (DAD_Y - 168 * DAD_S)) * pose.tall + pose.headY;
  for (let i = 0; i < 5; i++) {
    const k = clamp(puff * 1.2 - i * 0.07);
    if (k <= 0) continue;
    const a = 0.5 * Math.sin(Math.PI * Math.min(1, k * 1.15)) * (1 - i * 0.12);
    glow(
      c,
      x - 30 + 30 * k + (i - 2) * 22 * k,
      top + 30 - 210 * k - i * 14,
      34 + 80 * k + i * 8,
      `rgba(226,233,248,${Math.max(0, a).toFixed(3)})`,
    );
  }
}

/** 他的手机立在桌上，屏幕上是她的照片，底下有影子，四周有屏幕的光。e 是镜头退了多少，0 到 1 */
function phoneOnDesk(c, abs, e) {
  const { cx, cy, s } = IN_BOOTH;
  phone(c, [cx, cy], [(SW + 52) * s, (SH + 52) * s], (k) => {
    k.save();
    k.globalAlpha = 0.26;
    oval(k, cx + 8, 1203, 96, 17, 88400, 0.4);
    paint(k, "#091520", null);
    k.restore();
    const warm = lerpRgb(COOL, WARM, WARMTH).split(",").map(Number);
    const strength = haloStrength(EV.booth);
    halo(k, IN_BOOTH, strength + (0.55 - strength) * e, lerpRgb(warm, [150, 180, 255], e));
    drawPhone(k, abs, IN_BOOTH, (p) => hisPost(p, abs, { her: photoHer }), { old: true });
  });
}

/** 他的背影，暗暗的，帽子和肩膀上有月光，朝着手机的一边有屏幕的光。x 是他在哪里 */
function dadFromBehind(c, abs, x) {
  const pose = sigh(abs);
  const room = c.getTransform();
  // 屏幕的光从手机现在的地方照过来：两样东西各挪各的，要换算到他的坐标里
  const screen = carried(c, phone, [IN_BOOTH.cx, IN_BOOTH.cy], [IN_BOOTH.cx, IN_BOOTH.cy]);
  dad(c, ...dadAt(x), (k) => {
    breath(k, abs, x, pose);
    const { x: lx, y: ly } = dad.moved()
      ? k.getTransform().inverse().multiply(room).transformPoint({ x: screen[0], y: screen[1] })
      : { x: screen[0], y: screen[1] };
    const sighing = (q) => {
      q.save();
      q.translate(x, HIP);
      q.scale(pose.wide, pose.tall);
      q.translate(-x, -HIP);
      wholeDad(q, dad, [x, DAD_Y], DAD_S, {
        view: "back",
        coat: true,
        backDetails: true,
        headY: pose.headY,
        tilt: pose.tilt,
      });
      q.restore();
    };
    litFigure(k, sighing, {
      shade: 0.55,
      shadeCol: "rgb(16,26,48)",
      lights: [
        { x: lx, y: ly, r: 285, rgb: "150,185,255", a: 0.34 },
        { x: 300, y: 700, r: 650, rgb: "160,185,240", a: 0.14 },
      ],
      rim: { ux: -0.35, uy: -1, rgb: "190,210,255", a: 0.5, width: 7 },
    });
  });
}

/** 从手机屏幕一路退出来，停下以后还慢慢离他远去，画面越来越冷。开头接上一个场景的最后一帧 */
function backAway(c, abs) {
  const e = easeInOut(phase(abs, EV.booth, EV.booth + BACK_OUT));
  const drift = easeInOut(phase(abs, EV.booth + BACK_OUT, EV.desk));
  const zoom = Math.pow(1 / IN_BOOTH.s, 1 - e) * (1 + 0.1 * e - 0.1 * drift);
  const light = boothLight(EV.booth);
  c.save();
  // 开头接上一个场景：手机近在眼前
  const { cx, cy } = IN_BOOTH;
  camera(c, cx, cy, zoom, 0, (PHONE_AT.cx - cx) * (1 - e), (PHONE_AT.cy - cy) * (1 - e));
  blurred(
    c,
    onScreen(c, BOOTH_BLUR * (1 - e)),
    (k) => boothBack(k, abs, { lonely: true }),
    "booth room",
    1,
    "source-over",
    ` brightness(${(light + (1 - light) * e - 0.12 * drift).toFixed(3)}) saturate(${(1 - 0.4 * drift).toFixed(3)})`,
  );
  // 他离镜头最近，镜头退过他身边，他从左边滑进来
  const x = 510 - (420 * (1 - e)) / zoom;
  // 他的帽子只挡住手机的一角，框却盖住大半个屏幕：先算画过他，点到屏幕上就是手机和照片
  dad(c, ...dadAt(x), () => {});
  phoneOnDesk(c, abs, e);
  dadFromBehind(c, abs, x);
  c.restore();
  phoneVignette(c, darkEdges(EV.booth) * (1 - e) + 0.4 * drift, PHONE_AT.cx, PHONE_AT.cy + 40 * e);
}

stage(EV.booth, (ctx, abs) => {
  // 最后镜头往下一甩，下一个场景落在桌上的手机
  const [dy, smear] = whip(abs, cutAt(EV.desk), -900, 0.14, 0.24);
  const draw = (c) => {
    c.translate(0, dy);
    backAway(c, abs);
  };
  smearV(ctx, draw, smear, "booth whip");
});
