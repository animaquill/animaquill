// 她明白过来，眼泪掉下来，伸手去拿手机。
import { camera, easeInOut, easeOut, glow, H, litFigure, smearV, W } from "../../code/draw.js";
import { darkRound, whip } from "../../code/lens.js";
import { INK } from "../../code/look.js";
import { phase } from "../../code/math.js";
import { actor, aside, carried, cutAt, person, stage } from "../../code/stage.js";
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
  offHer,
  PHONE_HELD,
  ROOM_ZOOM,
  SIT,
  SIT_HANDS,
  wholeBody,
} from "../../code/world.js";

const she = person("she", "她", { who: "girl" });
const phone = actor("phone", "她的手机");
const lamp = actor("lamp", "台灯");
const bear = actor("bear", "小熊", {}, { round: true });

/** 最后镜头从她的脸往下甩到手机，甩出去用这么久 */
const WHIP_OUT = 0.16;

/** 甩过去以后，这么久停稳 */
const WHIP_IN = 0.24;

/** 她的手腕要去的几个地方 */
const { holdL, holdR, pillow, underL, underR } = SIT_HANDS;

/**
 * 她的手机转了多少弧度，朝着镜头多少：镜头比手机高一点，看下去是斜的；大于 0 时看得见屏幕。
 * up 0 是亮着躺在枕头上，1 是竖在她手里、背对着我们，中间慢慢转过去。straight 0 到 1 是右手也扶住以后摆正了多少。
 */
const turned = (up, straight) => [
  -0.08 * (1 - straight) + 1.62 * (1 - up),
  Math.sin(0.47 - (up * Math.PI) / 2),
];

/** 她的手机，中心在 at（头的单位） */
function turningPhone(c, at, up, straight) {
  const [rot, facing] = turned(up, straight);
  c.save();
  c.translate(at[0], at[1]);
  c.scale(1, Math.max(0.04, Math.abs(facing)));
  c.rotate(rot);
  if (facing > 0) {
    c.beginPath();
    c.roundRect(-46, -88, 92, 176, 16);
    c.fillStyle = "#17161d";
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = INK;
    c.stroke();
    c.beginPath();
    c.roundRect(-39, -80, 78, 160, 11);
    c.fillStyle = "#dfe7fb";
    c.fill();
    // 停在朋友权限那一页：几行字，一个打开的绿色开关
    c.fillStyle = "#c9d2e6";
    for (let i = 0; i < 4; i++) c.fillRect(-32, -60 + i * 26, 46, 7);
    c.fillStyle = "#45c26b";
    c.fillRect(18, -36, 14, 8);
  } else herPhoneBack(c, 0, 0, ...PHONE_HELD, 0);
  c.restore();
}

/** 她一边哭，一边伸左手去枕头上拿手机，右手扶住，低头看屏幕 */
function picksUp(c, abs) {
  const t = abs - EV.tears;
  const reach = easeInOut(phase(t, 0.28, 0.6));
  const up = easeInOut(phase(t, 0.64, 1.0));
  const right = easeInOut(phase(t, 0.78, 1.06));
  const look = easeInOut(phase(t, 0.98, 1.22));
  // 镜头慢慢推近她的脸，她伸手时跟着偏过去一点
  const push = easeOut(phase(abs, EV.tears, EV.allow));
  const lean = Math.sin(Math.PI * phase(t, 0.2, 0.95));
  c.save();
  camera(
    c,
    SIT.x,
    SIT.y,
    ROOM_ZOOM + 0.16 * push,
    -0.025 * push,
    -17.5 + 30 * lean,
    145 - 40 * push,
  );
  const room = { lamp: 0, lampStand: lamp, bear, bearLater: true };
  herRoomSnow(c, abs, room);

  const held = up > 0;
  let handL, handR, light;
  const place = (draw) => inBed(c, she, draw, handL?.[0]);
  // 枕头上的一点（头的单位），在挪过的她那边是哪里
  const fromHead = (point) => {
    if (!she.moved()) return point;
    const [x, y] = fromHer(c, she, place, bedPoint(point));
    return [(x - SIT.x) / SIT.s, (y - SIT.y) / SIT.s];
  };
  const [rot, facing] = turned(up, right);
  const phoneSize = herPhoneBox(rot, Math.abs(facing));
  /** 她手里或者枕头上的手机，中心在 mid（头的单位）；draw 的坐标是房间的 */
  const onPhone = (mid, draw) => {
    const size = phoneSize.map((v) => v * SIT.s);
    if (held) place((k) => phone(k, bedPoint(mid), size, draw));
    else phone(c, bedPoint(mid), size, draw);
  };

  // 没碰过东西时两只手走的路，手机在它们中间
  const pathL = held ? handPath(fromHead(pillow), holdL, up, 40) : pillow;
  const pathR = handPath(underR, holdR, right, 10);
  const spot = held
    ? [
        pathL[0] + ((pathR[0] - pathL[0]) / 2) * right,
        pathL[1] + ((pathR[1] - pathL[1]) / 2) * right - 24 * right,
      ]
    : pillow;
  const mid = [spot[0] + 26 * (1 - up), spot[1] - 14 * (1 - up)];

  // 手机被拖开了，手和光都跟到那里
  if (held)
    aside(() =>
      place((k) => {
        const onIt = (point) => carried(k, phone, mid, point, SIT.s);
        handL = onIt(pathL);
        handR = handPath(pathR, onIt(pathR), right, 0);
        light = bedPoint(onIt(spot));
      }),
    );
  else {
    const there = fromHead(carried(c, phone, mid, pillow, SIT.s));
    handL = handPath(underL, there, reach, 30);
    handR = pathR;
    light = bedPoint(there);
  }

  /** 躺在枕头上的手机 */
  const lying = () =>
    onPhone(mid, (k) => {
      k.save();
      k.translate(SIT.x, SIT.y);
      k.scale(SIT.s, SIT.s);
      turningPhone(k, mid, 0, 0);
      k.restore();
    });
  const [lx, ly] = bedPoint(spot);
  const shine = () =>
    onPhone(mid, (k) => glow(k, lx, ly - 10, 260, "rgba(175,200,255,0.4)", 1 - up));
  const inFront = !held && phone.moved();
  if (!held && !inFront) lying();
  if (up < 1 && !inFront) shine();

  const sob = 4 * Math.sin(t * 14) * (1 - look);
  const pose = she.mood({
    eyes: "teary",
    brows: "sad",
    mouth: "wobble",
    tears: 0.45 + 0.55 * phase(t, 0, 0.7),
    // 先看枕头上的手机，再低头看手里的
    look: look > 0 ? [0, 0.85 * look] : [-0.7 * Math.max(0.4, reach), 0.45],
    headY: sob + 12 * look,
    tilt: -0.07 * reach * (1 - up),
    shapeL: reach > 0.8 || held ? "hold" : "relax",
    shapeR: right > 0.5 ? "hold" : "relax",
    ...armsTo(handL, handR),
    ...wholeBody(c, she),
    grip: (g) =>
      held &&
      phone(g, mid, phoneSize, (k) =>
        offHer(k, she, mid, 1 - up, (q) => turningPhone(q, mid, up, right)),
      ),
  });
  const her = (k) => herInBed(k, SIT.x, SIT.y, SIT.s, pose);
  const litHer = (k) =>
    litFigure(k, her, {
      shade: 0.5,
      shadeCol: "rgb(12,14,40)",
      lights: [
        { x: 880, y: 420, r: 760, rgb: "120,150,240", a: 0.22 },
        // 屏幕的光：先从枕头那边照过来，屏幕转向她以后只照脸，照到胸口会灰成一片
        {
          x: light[0] + 30 * up,
          y: light[1] - 190 * up,
          r: 380 - 60 * up,
          rgb: "175,200,255",
          a: 0.3 + 0.06 * up,
        },
      ],
      rim: { ux: 0.7, uy: -0.7, rgb: "170,195,255", a: 0.48 },
    });
  herUnderDuvet(c, she, litHer, 1, handL[0]);
  bearOnBed(c, room);
  if (inFront) {
    // 拖到哪里都在她和被子前面
    lying();
    shine();
  }
  c.restore();
  darkRound(c, 0.5 * push, 470, 760);
}

stage(EV.tears, (ctx, abs) => {
  const [dy, streak] = whip(abs, cutAt(EV.allow), -900, WHIP_OUT, WHIP_IN);
  if (streak === 0) return picksUp(ctx, abs);
  smearV(
    ctx,
    (c) => {
      // 她下面是被子和暗的地板，甩的时候扫过去
      c.fillStyle = "#140f24";
      c.fillRect(-60, -60, W + 120, H + 120);
      c.translate(0, dy);
      picksUp(c, abs);
    },
    streak,
    "whip",
  );
});
