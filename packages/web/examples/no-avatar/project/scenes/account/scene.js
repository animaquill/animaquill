// 她点进那个号的主页：0 获赞，1 关注，0 粉丝。点开那个 1，里面只有她自己。镜头猛地一退。
import { newBuzz } from "../../code/comments.js";
import { easeInOut, easeOut, shake, smearV } from "../../code/draw.js";
import { aim, aimLerp, HELD, tap, whip } from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { slide } from "../../code/screen-parts.js";
import { actor, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import { accountPage, followingPage, FOLLOWS_AT, herPhone } from "../../code/video-app.js";
import { roomBokeh } from "../../code/world.js";

const phone = actor("phone", "她的手机");
const box = actor("box", "黄色的框");

/** 切进来这么多秒，她点了「1 关注」 */
const TAP = 0.78;

/** 镜头盯着「1 关注」时，手机放大到这么大 */
const CLOSE = 2.4;

/** 对着「1 关注」，size 是手机的大小 */
const onFollows = (size) => aim(...FOLLOWS_AT, 540, 780, size);

/** 对着关注列表里她那一行，上面的标题和下面的「已显示全部关注」也看得见 */
const onHer = (size) => aim(300, 262, 540, 760, size);

/** 镜头：甩过来直接落在「1 关注」上，跟到她那一行慢慢凑近；到了 recoil 秒猛地退开，再稳住 */
function phoneAt(u, recoil, end) {
  const settle = CLOSE * (0.94 + 0.06 * easeOut(phase(u, 0.05, 0.4)));
  if (u <= recoil) {
    const near = onHer(1.75 + 0.17 * easeInOut(phase(u, 1.17, recoil)));
    return aimLerp({ ...onFollows(CLOSE), s: settle }, near, easeInOut(phase(u, 0.82, 1.17)));
  }
  const jolt = 1 - Math.pow(1 - phase(u, recoil, recoil + 0.2), 4);
  const back = aimLerp(onHer(1.92), { cx: 540, cy: 955, s: 0.92 }, jolt);
  return aimLerp(back, HELD, easeInOut(phase(u, recoil + 0.2, end)));
}

/** 手机屏幕：主页上的黄框框住「1 关注」，点开滑到关注列表，黄框跟着镜头收紧，框住她那一行 */
function screen(p, u, recoil, hold) {
  const follows = { ring: phase(u, 0.18, 0.55), a: phase(u, 0.18, 0.24), gap: 10 };
  const her = {
    a: phase(u, 1.14, 1.22) * (1 - phase(u, recoil, recoil + 0.06)),
    gap: 8 + 36 * (1 - easeOut(phase(u, 1.14, recoil))),
  };
  const profile = (q, frame) => accountPage(q, { mark: follows, box: frame });
  if (u < 0.8) profile(p, hold(box));
  else {
    const old = (q) => profile(q, box); // 滑走的一页盖在新的一页下面
    slide(p, (u - 0.8) / 0.2, old, (q) => followingPage(q, { mark: her, box: hold(box) }));
  }
}

stage(EV.account, (ctx, abs) => {
  const u = abs - EV.account; // 切进来几秒
  const recoil = EV.recoil - EV.account;
  const end = EV.block - EV.account;
  const [whipped, blur] = u < 0.22 ? whip(abs, EV.account, -900) : [0, 0];
  const place = phoneAt(u, recoil, end);
  const [dx, dy] = u > recoil ? shake(abs, 11 * (1 - phase(u, recoil, recoil + 0.42)), 41) : [0, 0];
  // 她盯着自己的名字时，房间暗下去；镜头退开，又亮回来
  const dark =
    0.2 + 0.32 * easeInOut(phase(u, 0.95, recoil)) * (1 - easeInOut(phase(u, recoil + 0.05, end)));
  const draw = (c) => {
    c.save();
    c.translate(dx, whipped + dy);
    roomBokeh(c, abs, { dark, shift: [(place.cx - HELD.cx) * 0.12, (place.cy - HELD.cy) * 0.12] });
    herPhone(c, abs, place, phone, (p, hold) => screen(p, u, recoil, hold), {
      buzz: newBuzz(abs),
      touches: () => [tap(abs, EV.account + TAP, ...FOLLOWS_AT)],
    });
    c.restore();
  };
  smearV(ctx, draw, blur, "whip");
});
