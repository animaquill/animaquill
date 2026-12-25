// 他读完了她的话：愣住，然后笑着哭了出来，爱心从他身边飘起来。
import { backOut, bloom, blurred, camera, fillBg, glow, H, W } from "../../code/draw.js";
import {
  HIS_SIT,
  hisArmsInFront,
  hisDuvet,
  hisInBed,
  hisPhoneBack,
  hisRoom,
} from "../../code/his-room.js";
import { crossedLegs, holdPhone, phoneLight } from "../../code/in-bed.js";
import { vignette } from "../../code/lens.js";
import { clamp, phase, smooth } from "../../code/math.js";
import { heart } from "../../code/props.js";
import { actor, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

const he = person("he", "他");
const phone = actor("phone", "他的手机");
const hearts = actor("hearts", "飘着的心", {}, { sparse: true });

/** 他的头停在画面这么高的地方 */
const FACE_Y = 800;

/** 镜头离他的脸多近，1 是看得见整个房间 */
const CLOSE = 1.9;

/** 他的框（见 person）：下面到被子边 */
const HIS_BOX = [-214, -200, 214, 435];

/** 把房间里的他放到画面中间，放大 z 倍、转 rot，再左右偏 dx */
const onHim = (c, z, rot = 0, dx = 0) =>
  camera(c, HIS_SIT.x, HIS_SIT.y, z, rot, 540 - HIS_SIT.x + dx, FACE_Y - HIS_SIT.y);

/** 身后虚着的房间，太阳照进来。镜头推近时它放大得慢一些 */
function roomBehind(c, abs, z) {
  fillBg(c, "#2a2430");
  blurred(
    c,
    6,
    (b) => {
      onHim(b, 1 + (z - 1) * 0.45);
      hisRoom(b, abs, { lamp: 0, dawn: 1 });
    },
    "readingBg",
  );
}

/** 坐在床上捧着手机的他。joy 是笑出来了没有，k 是笑开了多少，creep 是愣住的时候镜头推近了多少 */
function himReading(c, joy, k, creep) {
  const at = [HIS_SIT.x, HIS_SIT.y];
  // 挪开以后被子留在床上，他整个人在被子前面
  if (he.moved()) hisDuvet(c, 0, 1, true);
  const light = (b) => ({
    lamp: 0,
    phone: 0.8,
    dawn: 1,
    phoneAt: phoneLight(b, phone, at, HIS_SIT.s),
  });
  const pose = (b) => ({
    ...he.mood({
      eyes: joy ? "happy" : "wide",
      mouth: joy ? "grin" : "o",
      brows: "up",
      tears: joy ? 0.3 : 0,
    }),
    blush: joy ? 0.6 + 0.4 * k : 0.25 * creep,
    look: [0, 0.6],
    ...holdPhone(b, phone, HIS_SIT.s, hisPhoneBack),
    ...(he.moved() ? { holding: crossedLegs("he") } : {}),
  });
  he(c, at, HIS_SIT.s, (b) => hisInBed(b, pose(b), light(b)), HIS_BOX);
  if (!he.moved()) hisDuvet(c, 0, 1, true);
  if (phone.moved()) he(c, at, HIS_SIT.s, (b) => hisArmsInFront(b, pose(b), light(b)), HIS_BOX);
}

/** 八颗爱心从他两边往上飘，边飘边淡 */
function floatingHearts(c, abs) {
  for (let i = 0; i < 8; i++) {
    const t = ((abs - EV.joy) * 0.9 + i * 0.13) % 1;
    c.save();
    c.globalAlpha *= (1 - t) * clamp((abs - EV.joy) * 5);
    heart(c, 540 + Math.sin(i * 2.1) * 360, 760 - t * 380, 22 + (i % 3) * 9, "#ff7fa8", 3930 + i);
    c.restore();
  }
}

stage(EV.read, (ctx, abs) => {
  // 愣住的时候镜头慢慢推近；笑出来的那一下暖光一闪，镜头弹开再停稳
  const joy = abs >= EV.joy;
  const k = phase(abs, EV.joy, EV.joy + 0.3);
  const creep = smooth(phase(abs, EV.read, EV.joy));
  const bounce = joy ? 1 - backOut(phase(abs, EV.joy, EV.joy + 0.35)) : 0;
  const z = joy
    ? CLOSE * (1.08 + 0.12 * bounce + 0.04 * smooth(phase(abs, EV.joy + 0.35, EV.reply)))
    : CLOSE * (1.0 + 0.16 * creep);
  const jolt = Math.exp(-Math.max(0, abs - EV.read) / 0.1);
  roomBehind(ctx, abs, z);
  if (joy) glow(ctx, 540, 600, 900, `rgba(255,220,160,${(0.25 + 0.3 * k).toFixed(3)})`);
  ctx.save();
  onHim(ctx, z * (1 + 0.04 * jolt), joy ? 0 : -0.03 * creep, Math.sin(abs * 90) * 8 * jolt);
  himReading(ctx, joy, k, creep);
  ctx.restore();
  if (joy && abs < EV.joy + 0.22) {
    ctx.fillStyle = `rgba(255,246,224,${(0.7 * (1 - phase(abs, EV.joy, EV.joy + 0.22))).toFixed(3)})`;
    ctx.fillRect(-60, -60, W + 120, H + 120);
  }
  if (joy)
    he(
      ctx,
      [540, FACE_Y],
      z * HIS_SIT.s,
      (c) => hearts(c, [540, 580], [-345, -135, 345, 225], (b) => floatingHearts(b, abs)),
      HIS_BOX,
    );
  vignette(ctx, joy ? 0.25 : 0.4 + 0.2 * creep, 540, 820, 340, 1150);
  bloom(ctx, 0.2, 24);
});
