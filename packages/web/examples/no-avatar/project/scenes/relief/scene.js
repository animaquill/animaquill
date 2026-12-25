// 她长出一口气，手机扣在枕头上，关了灯。
import {
  camera,
  castShadow,
  easeInOut,
  easeOut,
  glow,
  H,
  lerp2,
  litFigure,
  W,
} from "../../code/draw.js";
import { phase } from "../../code/math.js";
import { actor, aside, carried, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";
import {
  armsTo,
  bearOnBed,
  bedPoint,
  fromHer,
  handPath,
  herInBed,
  herPhoneBack,
  herPhoneBox,
  herRoomSnow,
  herUnderDuvet,
  inBed,
  LAMP_AT,
  LAMP_MID,
  LAMP_SIZE,
  offHer,
  PHONE_HELD,
  ROOM_ZOOM,
  SIT,
  SIT_HANDS,
  wallOnly,
  wholeBody,
} from "../../code/world.js";

const she = person("she", "她", { who: "girl" });
const herHand = actor("herHand", "她关灯的手", {}, { round: true });
const phone = actor("phone", "她的手机");
const lamp = actor("lamp", "台灯");
const bear = actor("bear", "小熊", {}, { round: true });

/** 台灯的开关，她的手按在这里 */
const SWITCH = [LAMP_AT[0] - 20, LAMP_AT[1] + 60];

/** 她的手腕要去的几个地方 */
const { holdL, holdR, pillow, underL, underR } = SIT_HANDS;

/** 她右边的肩膀，头的单位 */
const SHOULDER = [92, 192];

/** 右手的手掌过了这里，就在她身子外面了，这时才有自己的框 */
const BESIDE_HER = 215;

/** 手腕在 wrist 时，手掌的中心：顺着胳膊再往前一点 */
function palmOf(wrist) {
  const [dx, dy] = [wrist[0] - SHOULDER[0], wrist[1] - SHOULDER[1]];
  const far = Math.hypot(dx, dy);
  return [wrist[0] + (dx / far) * 45, wrist[1] + (dy / far) * 45];
}

/** 手机转了多少弧度、看下去有多扁。flat 0 是竖着拿在手里，1 是扣在枕头上 */
const turned = (flat) => [-0.08 + 1.7 * flat, 1 - 0.55 * flat];

/** 手机的背面，中心在 at（头的单位） */
function phoneFlat(c, at, flat) {
  const [rot, tall] = turned(flat);
  c.save();
  c.translate(at[0], at[1]);
  c.scale(1, tall);
  herPhoneBack(c, 0, 0, ...PHONE_HELD, rot);
  c.restore();
}

/** 她左手把手机扣到枕头上，右手伸过去关灯，然后两只手收回被子里 */
function turnsIn(c, abs) {
  const t = abs - EV.relief;
  const off = EV.lampOff - EV.relief;
  const lit = abs < EV.lampOff;
  const room = { lamp: lit ? 1 : 0, lampStand: lamp, bear, bearLater: true };
  herRoomSnow(c, abs, room);
  // 灯丝在按下开关以后才慢慢暗掉
  if (!lit)
    lamp(c, LAMP_MID, LAMP_SIZE, (k) => {
      const ember = Math.exp(-(abs - EV.lampOff) / 0.1);
      glow(k, LAMP_AT[0], LAMP_AT[1] + 20, 70, "rgba(255,170,90,0.65)", ember);
    });

  const carry = easeInOut(phase(t, 0.24, 0.5)),
    homeL = easeInOut(phase(t, 0.56, 0.86)),
    reach = easeInOut(phase(t, 0.3, off - 0.04)),
    homeR = easeInOut(phase(t, off + 0.14, off + 0.5));
  const press = Math.sin(Math.PI * phase(t, off - 0.05, off + 0.07));
  const holding = carry < 1;
  // 枕头、放下的手机、开关：她被拖开了，手也够到它们那里去
  const place = (draw) => inBed(c, she, draw);
  const fromHead = (point) => {
    const [x, y] = fromHer(c, she, place, point);
    return [(x - SIT.x) / SIT.s, (y - SIT.y) / SIT.s];
  };
  const onPillow = bedPoint(pillow);
  const drop = she.moved() ? fromHead(onPillow) : pillow;
  const button = fromHead(carried(c, lamp, LAMP_MID, SWITCH));
  const phoneSize = herPhoneBox(...turned(carry)).map((v) => v * SIT.s);

  const toPillow = handPath(holdL, drop, carry, 30);
  const inHand = carry > 0 ? toPillow : [-40, 330];
  const held = [inHand[0] + 26 * (1 - carry), inHand[1] - 14 * (1 - carry)];
  let handL = toPillow,
    handR = holdR;
  if (holding)
    aside(() =>
      place((k) => {
        phone(k, bedPoint(held), phoneSize, () => {}); // 手柄要在手机上，不在墙上的影子里
        handL = carried(k, phone, held, toPillow, SIT.s);
        handR = carried(k, phone, held, holdR, SIT.s);
      }),
    );
  else if (phone.moved()) handL = fromHead(carried(c, phone, onPillow, onPillow));
  if (homeL > 0) handL = handPath(phone.moved() ? handL : drop, underL, homeL, 30);
  handR = homeR > 0 ? handPath(button, underR, homeR, 20) : handPath(handR, button, reach, 60);
  if (homeR <= 0) handR[1] += 14 * press;
  // 去关灯的手能单独拖；还没伸到、往回收的时候，慢慢回到原来的路上
  const palm = palmOf(handR);
  const out = reach * (1 - homeR);
  if (herHand.moved())
    aside(() =>
      place((k) => {
        const dragged = carried(k, herHand, palm, handR, SIT.s);
        handR = lerp2(handR, dragged, out);
      }),
    );

  /** 扣在枕头上的手机 */
  const lying = () =>
    phone(c, onPillow, phoneSize, (k) => {
      k.save();
      k.translate(SIT.x, SIT.y);
      k.scale(SIT.s, SIT.s);
      phoneFlat(k, pillow, 1);
      k.restore();
    });
  if (!holding && !phone.moved()) lying();

  const pose = she.mood({
    eyes: t < 0.3 ? "sad" : t < 0.9 ? "shut" : "tired",
    mouth: t < 0.9 ? "o" : "flat",
    look: [0.5, -0.2],
    headY: t > 0.2 && t < 0.9 ? 8 : 0,
    tilt: 0.07 * reach * (1 - homeR),
    shapeL: holding ? "hold" : homeL > 0.5 ? "relax" : "flat",
    shapeR: reach <= 0 ? "hold" : homeR > 0.5 ? "relax" : "open",
    ...armsTo(handL, handR),
    ...wholeBody(c, she),
    grip: (g) =>
      holding &&
      phone(g, held, herPhoneBox(...turned(carry)), (k) =>
        offHer(k, she, held, carry, (q) => phoneFlat(q, held, carry)),
      ),
  });
  const her = (k) => herInBed(k, SIT.x, SIT.y, SIT.s, pose);
  const bulb = carried(c, lamp, LAMP_MID, LAMP_AT);
  if (lit)
    aside(() => {
      place(() => {}); // 手柄同样不在影子里
      castShadow(c, bulb, 1.25, (k) => inBed(k, she, her), "#0b1026", 12, 0.36, wallOnly);
    });
  const lights = lit
    ? {
        shade: 0.2,
        shadeCol: "rgb(22,17,44)",
        lights: [{ x: bulb[0], y: bulb[1], r: 520, rgb: "255,186,110", a: 0.35 }],
        rim: { ux: bulb[0] < SIT.x ? -1 : 1, uy: -0.25, rgb: "255,205,150", a: 0.4 },
      }
    : {
        shade: 0.5,
        shadeCol: "rgb(12,14,40)",
        lights: [{ x: 880, y: 420, r: 760, rgb: "120,150,240", a: 0.22 }],
        rim: { ux: 0.7, uy: -0.7, rgb: "170,195,255", a: 0.48 },
      };
  herUnderDuvet(c, she, (k) => litFigure(k, her, lights), lit ? 0 : 1, handL[0]);
  // 胳膊伸直的时候，小臂也在框里：它挡在小熊前面，点到的是她的手
  if (palm[0] > BESIDE_HER)
    place((k) => herHand(k, bedPoint(palm), [-68 - 70 * out, -55, 68, 62], () => {}));
  bearOnBed(c, room);
  if (!holding && phone.moved()) lying(); // 拖到哪里都在她和被子前面
}

/** 灯灭以后，黑暗从四周围到扣着的手机上 */
function darkCloses(c, creep) {
  if (creep <= 0) return;
  const g = c.createRadialGradient(240 + 70 * creep, 980, 260, 400, 900, 1250);
  g.addColorStop(0, "rgba(4,4,14,0)");
  g.addColorStop(1, `rgba(4,4,14,${(0.45 * creep).toFixed(3)})`);
  c.fillStyle = g;
  c.fillRect(-60, -60, W + 120, H + 120);
}

stage(EV.relief, (ctx, abs) => {
  // 镜头跟着她呼出那口气退一点；灯灭以后慢慢推向枕头上的手机
  const exhale = easeOut(phase(abs - EV.relief, 0, 0.5));
  const creep = phase(abs, EV.lampOff + 0.1, EV.litAgain);
  const [x, y] = [246, 826];
  const zoom = ROOM_ZOOM * (1 + 0.025 * (1 - exhale)) * (1 + 0.12 * creep);
  ctx.save();
  camera(ctx, x, y, zoom, 0, -73.5 + 70 * creep, 191.5 - 40 * creep);
  turnsIn(ctx, abs);
  ctx.restore();
  darkCloses(ctx, creep);
});
