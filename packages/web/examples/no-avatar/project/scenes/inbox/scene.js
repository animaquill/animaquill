// 她打开消息列表往下划，三年里的评论全是同一个没有头像的号，停在一句「瘦了」上。又弹下来一条：还在看手机？
import {
  commentGuide,
  inboxTouch,
  newBanner,
  newBuzz,
  postWithComment,
  PUZZLED,
  roomShift,
  WHOLE_PHONE,
} from "../../code/comments.js";
import { easeInOut, easeOut, shake, smear, smearV } from "../../code/draw.js";
import { aim, aimLerp, whip } from "../../code/lens.js";
import { clamp, phase } from "../../code/math.js";
import { slide } from "../../code/screen-parts.js";
import { actor, cutAt, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import { herPhone, inboxPage, STOP_AT, STOP_SCROLL, thump } from "../../code/video-app.js";
import { roomBokeh } from "../../code/world.js";

const phone = actor("phone", "她的手机");
const box = actor("box", "黄色的框");
const banner = actor("banner", "弹下来的提醒");

/** 列表飞快往下划，切进来这么多秒后停在那一条上 */
const LAND = 0.78;

/** 她心里咯噔一下，黄框跟着鼓：停在那一条上的时候，和新提醒弹下来的时候 */
const HEARTBEATS = { stop: 2.713, banner: 3.42 };

/** 对着停下来的那一条。放得低一些，新提醒弹下来才不挡住上面的标题；size 是手机的大小 */
const onStop = (size) => aim(300, STOP_AT, 540, 990, size);

/** 对着弹下来的提醒，放得很大 */
const ON_BANNER = aim(300, 128, 540, 650, 1.75);

/** 列表往上划了多远：飞快地划，猛地刹住，冲过一点再退回来。u 是切进来几秒 */
function scrolled(u) {
  const far = STOP_SCROLL * 1.02;
  if (u >= LAND) return STOP_SCROLL * (1.02 - 0.02 * easeOut((u - LAND) / 0.25));
  return far * (1 - Math.pow(1 - clamp((u - 0.2) / (LAND - 0.2)), 3.2));
}

/** 划得越快，列表糊得越长，最长 180 */
function scrollBlur(u) {
  if (u <= 0.2 || u >= LAND) return 0;
  const span = LAND - 0.2;
  const left = 1 - clamp((u - 0.2) / span);
  const speed = (STOP_SCROLL * 1.02 * 3.2 * Math.pow(left, 2.2)) / span;
  return Math.min(180, speed / 48);
}

/** 镜头：从那句评论退开，停到列表的那一条上慢慢凑近，新提醒一来就猛地冲过去，手开始抖 */
function phoneAt(abs, u, warned) {
  const back = easeInOut(phase(u, 0, 0.3));
  const land = easeOut(phase(u, LAND - 0.05, LAND + 0.3));
  const creep = phase(u, LAND + 0.15, warned + 0.05);
  const snap = 1 - Math.pow(1 - phase(u, warned + 0.04, warned + 0.2), 3);
  const held = aimLerp(
    aimLerp(aimLerp(PUZZLED(), WHOLE_PHONE, back), onStop(1.22 + 0.18 * creep), land),
    ON_BANNER,
    snap,
  );
  const [dx, dy] = u > warned ? shake(abs, 7 * phase(u, warned, warned + 0.12), 23) : [0, 0];
  const shaken = { ...held, cx: held.cx + dx, cy: held.cy + dy, rot: (held.rot ?? 0) + dx * 0.002 };
  return { held, shaken };
}

/** 手机屏幕：评论区滑走，消息列表滑进来往下划，新提醒弹下来 */
function screen(p, abs, u, warned, hold) {
  const things = { banner: hold(banner), box: hold(box) };
  // 框住那一条的黄框：跟着镜头慢慢收紧，新提醒一来就松开
  const onRow = {
    a: phase(u, LAND, LAND + 0.08) * (1 - phase(u, warned, warned + 0.1)),
    gap: 8 + 40 * (1 - easeOut(phase(u, LAND, warned + 0.05))),
    thump: thump(abs, HEARTBEATS.stop),
  };
  const words = { note: aq.param("note"), end: aq.param("end") };
  const list = (q) => inboxPage(q, words, { scroll: scrolled(u), mark: onRow, box: things.box });
  slide(
    p,
    (u - 0.04) / 0.2,
    (q) => postWithComment(q, abs, commentGuide(abs), { banner, box }), // 滑走的一页盖在新的一页下面
    (q) => smear(q, list, 0, scrollBlur(u), "fling"),
  );
  if (abs < EV.third) return;
  newBanner(p, abs, things, {
    a: phase(u, warned + 0.18, warned + 0.22),
    gap: 6,
    thump: thump(abs, HEARTBEATS.banner),
  });
}

stage(EV.inbox, (ctx, abs) => {
  const u = abs - EV.inbox; // 切进来几秒
  const warned = EV.third - EV.inbox; // 新提醒在第几秒弹下来
  const [whipped, blur] = whip(abs, cutAt(EV.herFace), 900); // 最后往上甩到她脸上
  const { held, shaken } = phoneAt(abs, u, warned);
  const dark =
    0.15 +
    0.35 * easeInOut(phase(u, LAND, warned)) +
    0.25 * easeOut(phase(u, warned, warned + 0.3));
  /** 往下划的手指 */
  const flick = {
    x: 300,
    y: 1050 - 600 * clamp((u - 0.14) / 0.12),
    k: u > 0.1 && u < 0.27 ? 1 : 0,
  };
  const draw = (c) => {
    c.save();
    c.translate(0, whipped);
    roomBokeh(c, abs, { dark, shift: roomShift(held) });
    herPhone(c, abs, shaken, phone, (p, hold) => screen(p, abs, u, warned, hold), {
      light: 1 - 0.35 * phase(u, LAND, warned + 0.3),
      buzz: newBuzz(abs),
      touches: () => [inboxTouch(abs), flick],
    });
    c.restore();
  };
  smearV(ctx, draw, blur, "whip");
});
