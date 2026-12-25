// 夜里两点多，她坐在床上发了条动态：下雪了。手机一震，陌生人已经评论了：这么晚还不睡？
import {
  commentGuide,
  inboxTouch,
  newBuzz,
  postWithComment,
  PUZZLED,
  roomShift,
} from "../../code/comments.js";
import {
  backOut,
  camera,
  castShadow,
  easeInOut,
  easeOut,
  glow,
  H,
  litFigure,
  shake,
  smearV,
  W,
} from "../../code/draw.js";
import { aim, aimLerp, drawPhone, halo, whip } from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { phoneBox } from "../../code/phone.js";
import { actor, aside, carried, person, stage } from "../../code/stage.js";
import { NEW_COMMENTS } from "../../code/story.js";
import { EV } from "../../code/timing.js";
import {
  armsTo,
  bearOnBed,
  herInBed,
  herPhoneBack,
  herRoomSnow,
  herUnderDuvet,
  inBed,
  LAMP_AT,
  LAMP_MID,
  PHONE_HELD,
  roomBokeh,
  SIT,
  SIT_HANDS,
  wallOnly,
  wholeBody,
} from "../../code/world.js";

const she = person("she", "她", { who: "girl" });
const phone = actor("phone", "她的手机");
const lamp = actor("lamp", "台灯");
const bear = actor("bear", "小熊", {}, { round: true });
const box = actor("box", "黄色的框");

/** 她的脸往下甩到手机上，画面走这么远 */
const WHIP = -900;

/** 甩到手机以后，这么久才停稳 */
const LAND = 0.22;

/** 评论区第一条评论在画面里的位置，第二条正好在它下面弹出来 */
const ON_COMMENT = aim(300, 880, 540, 800, 1.5);

/** 她看不懂了，镜头从什么时候开始歪过去 */
const PUZZLED_AT = 1.25;

/** 她对着刚发的动态笑；手机一震，她把手机举近，眼睛睁大，镜头弹到她脸上 */
function smilesAtPost(c, abs) {
  const buzz = NEW_COMMENTS[0].at;
  const buzzed = abs >= buzz + 0.05;
  const kick = abs < buzz ? 0 : Math.exp(-(abs - buzz) / 0.12);
  const lift = easeOut(phase(abs, buzz + 0.02, buzz + 0.32));
  const near = backOut(phase(abs, buzz + 0.04, buzz + 0.44));
  const drift = phase(abs, buzz + 0.44, EV.comments);
  // 她一高兴，屋里的暖光亮起来
  const glad = phase(abs, buzz, buzz + 0.12) * (1 - 0.6 * phase(abs, buzz + 0.3, EV.comments));
  c.save();
  camera(c, SIT.x, SIT.y, 1.55 + 0.42 * near + 0.06 * drift, 0, 10 + 60 * near, 150 - 40 * near);
  const room = { lamp: 1, lampStand: lamp, bear, bearLater: true };
  herRoomSnow(c, abs, room);
  const bulb = carried(c, lamp, LAMP_MID, LAMP_AT);
  if (glad > 0) glow(c, bulb[0], bulb[1], 520, "rgba(255,196,130,0.22)", glad);

  const [bx, by] = kick > 0.03 ? shake(abs, 6 * kick, 13) : [0, 0];
  const { holdL, holdR } = SIT_HANDS;
  // 手机的中心，从她的头算
  const held = [-14 + bx, 316 - 46 * lift + by];
  const heldAt = [SIT.x - 14 * SIT.s, SIT.y + held[1] * SIT.s];
  /** 跟着她手里的手机画，坐标是房间的 */
  const onPhone = (k, draw) =>
    phone(
      k,
      heldAt,
      PHONE_HELD.map((v) => v * SIT.s),
      draw,
    );
  let hands, light;
  aside(() =>
    inBed(c, she, (k) => {
      onPhone(k, () => {}); // 手柄要在手机上，不在墙上的影子里
      const onIt = (hand) => carried(k, phone, held, hand, SIT.s);
      hands = armsTo(
        onIt([holdL[0] + 8 * lift + bx, holdL[1] - 46 * lift + by]),
        onIt([holdR[0] - 8 * lift + bx, holdR[1] - 46 * lift + by]),
      );
      light = carried(k, phone, heldAt, heldAt);
    }),
  );
  const pose = she.mood({
    eyes: buzzed ? "wide" : "open",
    brows: buzzed ? "up" : undefined,
    mouth: buzzed ? "grin" : "smile",
    look: [0.05, 0.72 - 0.12 * lift],
    headY: 4 * lift,
    tilt: -0.05 * lift,
    shapeL: "hold",
    shapeR: "hold",
    ...hands,
    ...wholeBody(c, she),
    grip: (g) => phone(g, held, PHONE_HELD, (k) => herPhoneBack(k, ...held, ...PHONE_HELD, -0.08)),
  });
  const her = (k) => herInBed(k, SIT.x, SIT.y, SIT.s, pose);
  aside(() => castShadow(c, bulb, 1.25, (k) => inBed(k, she, her), "#0b1026", 12, 0.36, wallOnly));
  const litHer = (k) => {
    litFigure(k, her, {
      shade: 0.2,
      shadeCol: "rgb(22,17,44)",
      lights: [
        { x: bulb[0], y: bulb[1], r: 520, rgb: "255,186,110", a: 0.35 + 0.1 * glad },
        // 屏幕朝着她，冷光照在脸上，手机一震就亮一下
        { x: light[0], y: light[1] - 150, r: 300, rgb: "180,205,255", a: 0.2 + 0.3 * kick },
      ],
      rim: { ux: bulb[0] < SIT.x ? -1 : 1, uy: -0.25, rgb: "255,205,150", a: 0.4 },
    });
    onPhone(k, (g) =>
      glow(g, heldAt[0], heldAt[1] - 20, 170, "rgba(175,200,255,0.3)", 0.7 + 0.8 * kick),
    );
  };
  herUnderDuvet(c, she, litHer, 0);
  bearOnBed(c, room);
  c.restore();
}

/** 她在床上；到了 EV.comments，镜头从她的脸往下甩 */
function herFirst(c, abs) {
  const [dy, streak] = whip(abs, EV.comments, WHIP);
  if (streak === 0) return smilesAtPost(c, abs);
  smearV(
    c,
    (k) => {
      // 她下面是被子的暗粉色，甩的时候扫过去
      k.fillStyle = "#2a1a33";
      k.fillRect(-60, -60, W + 120, H + 120);
      k.save();
      k.translate(0, dy);
      smilesAtPost(k, abs);
      k.restore();
    },
    streak,
    "whipOut",
  );
}

/** 手机上：动态底下已经有了评论，框弹出来，屋里的灯亮一下；接着「窗户关好」弹出来，镜头凑近、歪过去 */
function readsComments(c, abs) {
  const landing = abs < EV.comments + LAND;
  const [dy, streak] = whip(abs, EV.comments, WHIP);
  const tilt = easeInOut(phase(abs, PUZZLED_AT, EV.inbox));
  const bright =
    phase(abs, EV.comments, EV.comments + 0.12) * (1 - easeInOut(phase(abs, 1.15, 1.6)));
  const at = aimLerp(ON_COMMENT, PUZZLED(), tilt);
  smearV(
    c,
    (k) => {
      k.save();
      k.translate(0, landing ? dy : 0);
      roomBokeh(k, abs, { shift: roomShift(at), bright });
      phone(k, ...phoneBox(at), (g) => {
        halo(g, at, 1 + 0.35 * bright);
        drawPhone(
          g,
          abs,
          at,
          (screen) => postWithComment(screen, abs, commentGuide(abs), { box }),
          {
            buzz: newBuzz(abs),
            touches: [inboxTouch(abs)],
          },
        );
      });
      k.restore();
    },
    landing ? streak : 0,
    "whipIn",
  );
}

stage(0, (ctx, abs) => {
  if (abs < EV.comments) herFirst(ctx, abs);
  else readsComments(ctx, abs);
});
