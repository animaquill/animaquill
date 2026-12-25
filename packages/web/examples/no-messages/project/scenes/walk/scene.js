// 他低头看着手机往前走，手里提着给自己买的小蛋糕，路灯一盏一盏从身边过去。
import {
  blinkEyes,
  blit,
  bloom,
  buffer,
  camera,
  devScale,
  easeInOut,
  fillBg,
  filtered,
  glow,
  grade,
  H,
  handheld,
  hash,
  ik2,
  inkLine,
  lerp2,
  oval,
  paint,
  poly,
  rr,
  shaded,
  vgrad,
  W,
} from "../../code/draw.js";
import { drawHand, drawKid, sleeveArm } from "../../code/kid.js";
import { GREY, INK } from "../../code/look.js";
import { phase } from "../../code/math.js";
import { phoneBack } from "../../code/phone.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { EV, idle } from "../../code/timing.js";

/** 地平线在画面的这个高度 */
const HORIZON = 700;

/** 镜头的焦距，像素。街是按透视画的：长度和远近用米，镜头在他前面往后退 */
const FOCAL = 1661;

/** 镜头离地多高，米 */
const CAMERA_HEIGHT = 1.3;

/** 他离镜头多远，米 */
const KID_Z = 3;

/** 两盏路灯隔多远，米 */
const LAMP_GAP = 6.5;

/** 他走多快，一秒几米 */
const SPEED = 3.2;

/** 离镜头 z 米、往右 x 米的东西，在画面的哪个横坐标 */
const acrossAt = (x, z) => 540 + (FOCAL * x) / z;

/** 离镜头 z 米、离地 h 米的东西，在画面的哪个纵坐标 */
const heightAt = (h, z) => HORIZON + (FOCAL * (CAMERA_HEIGHT - h)) / z;

const he = person("he", "他");
const phone = actor("phone", "他的手机");
const cakeBox = actor("cakeBox", "蛋糕盒");

/** 他画多大 */
const KID_SCALE = 0.93;

/** 他的头在画面的这个高度，脚正好踩在离镜头 KID_Z 米的地上 */
const HEAD_Y = 693;

/** 他走了多少米：匀速走，快到下一个镜头时慢慢停下 */
function walked(abs) {
  const u = abs - EV.walk,
    a = 1.45,
    b = EV.chat - EV.walk - 0.08;
  if (u <= a) return SPEED * Math.max(0, u);
  const v = Math.min(u, b) - a;
  return SPEED * (a + v - (v * v) / (2 * (b - a)));
}

/** 每盏路灯离镜头多远，由近到远。镜头往后退，灯就越来越远 */
const lampZs = (travel) =>
  Array.from({ length: 9 }, (_, k) => 1.2 + k * LAMP_GAP + (travel % LAMP_GAP)).filter(
    (z) => z > 0.7,
  );

/** 一盏路灯，z 是离镜头多远，k 是第几盏 */
function lamp(c, z, k) {
  const w = (FOCAL * 0.11) / z;
  inkLine(
    c,
    [
      [acrossAt(1.6, z), heightAt(0, z)],
      [acrossAt(1.6, z), heightAt(4.3, z)],
    ],
    2400 + k,
    Math.max(2, w),
    "#3a3d48",
  );
  inkLine(
    c,
    [
      [acrossAt(1.6, z), heightAt(4.3, z)],
      [acrossAt(1.2, z), heightAt(4.5, z)],
      [acrossAt(0.7, z), heightAt(4.35, z)],
    ],
    2420 + k,
    Math.max(1.5, w * 0.6),
    "#3a3d48",
  );
  const r = (FOCAL * 0.2) / z;
  oval(c, acrossAt(0.7, z), heightAt(4.25, z), r, r * 0.5, 2440 + k, 0.4);
  paint(c, "#fff3d0", INK, Math.max(1.5, w * 0.3));
}

/** 他和镜头之间的路灯，从画面右边过去 */
function nearLamps(c, travel) {
  lampZs(travel)
    .filter((z) => z < KID_Z)
    .forEach((z, k) => lamp(c, z, k));
}

/** 他身后的整条街，由远到近。travel 是走了多少米 */
function street(c, abs, travel) {
  nightSky(c, abs);
  farBlocks(c);
  ground(c, travel);
  haze(c);
  lamplight(c, travel);
  lampZs(travel)
    .toReversed()
    .forEach((z, k) => {
      if (z >= KID_Z) lamp(c, z, k);
    });
  // 近处的路面沉进黑里
  c.fillStyle = vgrad(c, 1480, H + 60, [
    [0, "rgba(6,7,14,0)"],
    [1, "rgba(6,7,14,0.5)"],
  ]);
  c.fillRect(-60, 1480, W + 120, H - 1420);
}

/** 夜空、一闪一闪的星星和月亮 */
function nightSky(c, abs) {
  fillBg(
    c,
    vgrad(c, 0, HORIZON, [
      [0, "#0b1030"],
      [1, "#2a2d4a"],
    ]),
  );
  for (let i = 0; i < 40; i++) {
    c.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(idle(abs) * 1.1 + i));
    c.fillStyle = "#fff";
    c.fillRect(hash(i * 1.7) * W, 60 + hash(i * 2.9) * 520, 3, 3);
  }
  c.globalAlpha = 1;
  glow(c, 880, 250, 170, "rgba(255,250,220,0.22)");
  oval(c, 880, 250, 44, 44, 2401, 0.6);
  paint(c, "#f4efd8", INK, 4);
}

/** 街尽头的一排楼，几扇窗还亮着 */
function farBlocks(c) {
  for (let k = 0; k < 12; k++) {
    const x = -40 + k * 100 + hash(k * 3.1) * 30,
      bw = 80 + hash(k * 5.3) * 70,
      top = HORIZON - 60 - hash(k * 7.7) * 200;
    poly(
      c,
      [
        [x, top],
        [x + bw, top],
        [x + bw, HORIZON + 4],
        [x, HORIZON + 4],
      ],
      2460 + k,
      0.8,
    );
    paint(c, "#1b1d2e", INK, 3);
    for (let r = 0; r < 8; r++)
      for (let q = 0; q < 3; q++) {
        if (hash(k * 13 + r * 3.7 + q) < 0.72 || top + 18 + r * 26 > HORIZON - 10) continue;
        c.fillStyle = "rgba(255,226,160,0.75)";
        c.fillRect(x + 12 + (q * (bw - 24)) / 3, top + 16 + r * 26, 12, 14);
      }
  }
}

/** 左边的马路，他走的人行道，中间的路沿。砖缝和路中间的虚线跟着往后退 */
function ground(c, travel) {
  c.fillStyle = "#26262c";
  c.fillRect(-60, HORIZON, W + 120, H - HORIZON + 60);
  const near = 0.65,
    far = 400;
  poly(
    c,
    [
      [acrossAt(-0.9, far), HORIZON],
      [acrossAt(1.9, far), HORIZON],
      [acrossAt(1.9, near), heightAt(0, near)],
      [acrossAt(-0.9, near), heightAt(0, near)],
    ],
    2470,
    0.4,
  );
  paint(c, "#45454e", null);
  inkLine(
    c,
    [
      [acrossAt(-0.9, far), HORIZON],
      [acrossAt(-0.9, near), heightAt(0, near)],
    ],
    2471,
    5,
  );
  for (let j = 0; j < 40; j++) {
    const z = 1 + j + (travel % 1);
    c.globalAlpha = Math.min(1, 6 / z) * 0.5;
    inkLine(
      c,
      [
        [acrossAt(-0.9, z), heightAt(0, z)],
        [acrossAt(1.9, z), heightAt(0, z)],
      ],
      2500 + j,
      Math.max(1, 30 / z),
      "#2e2e35",
    );
  }
  for (let j = 0; j < 14; j++) {
    const z0 = 1 + j * 5 + (travel % 5);
    c.globalAlpha = Math.min(1, 8 / z0);
    poly(
      c,
      [
        [acrossAt(-3.6, z0), heightAt(0, z0)],
        [acrossAt(-3.4, z0), heightAt(0, z0)],
        [acrossAt(-3.4, z0 + 2), heightAt(0, z0 + 2)],
        [acrossAt(-3.6, z0 + 2), heightAt(0, z0 + 2)],
      ],
      2550 + j,
      0.2,
    );
    paint(c, "#bdbdb0", null);
  }
  c.globalAlpha = 1;
}

/** 街和天相接的地方，一层夜雾 */
function haze(c) {
  c.save();
  c.globalCompositeOperation = "lighter";
  c.fillStyle = vgrad(c, HORIZON - 220, HORIZON + 260, [
    [0, "rgba(120,130,180,0)"],
    [0.45, "rgba(120,130,180,0.16)"],
    [1, "rgba(120,130,180,0)"],
  ]);
  c.fillRect(-60, HORIZON - 220, W + 120, 480);
  c.restore();
}

/** 每盏路灯的光：灯下的光柱、灯的光晕、地上的一圈亮 */
function lamplight(c, travel) {
  c.save();
  c.globalCompositeOperation = "lighter";
  for (const z of lampZs(travel)) {
    const lx = acrossAt(0.7, z),
      ly = heightAt(4.25, z),
      floor = heightAt(0, z),
      half = (FOCAL * 0.9) / z;
    const cg = c.createLinearGradient(0, ly, 0, floor);
    cg.addColorStop(0, `rgba(255,228,170,${Math.min(0.14, 0.5 / z).toFixed(3)})`);
    cg.addColorStop(1, "rgba(255,228,170,0.01)");
    c.fillStyle = cg;
    c.beginPath();
    c.moveTo(lx - half * 0.12, ly);
    c.lineTo(lx + half * 0.12, ly);
    c.lineTo(lx + half, floor);
    c.lineTo(lx - half, floor);
    c.closePath();
    c.fill();
    glow(c, lx, ly, (FOCAL * 0.55) / z, `rgba(255,238,200,${Math.min(0.35, 1.2 / z).toFixed(3)})`);
    const rx = (FOCAL * 1.7) / z,
      ry = Math.max(4, (FOCAL * CAMERA_HEIGHT * 1.7) / (z * z));
    const g = c.createRadialGradient(
      acrossAt(0.7, z),
      heightAt(0, z),
      0,
      acrossAt(0.7, z),
      heightAt(0, z),
      rx,
    );
    g.addColorStop(0, "rgba(255,226,160,0.32)");
    g.addColorStop(1, "rgba(255,226,160,0)");
    c.save();
    c.translate(acrossAt(0.7, z), heightAt(0, z));
    c.scale(1, ry / rx);
    c.translate(-acrossAt(0.7, z), -heightAt(0, z));
    c.fillStyle = g;
    c.fillRect(acrossAt(0.7, z) - rx, heightAt(0, z) - rx, rx * 2, rx * 2);
    c.restore();
  }
  c.restore();
}

/**
 * 离镜头 z 米的那盏灯，把他的影子投在地上：灯在他身后，影子长长地伸向我们；灯过去了，影子转到他身后。
 * 影子是把 draw 画的他从脚下推倒在地上，strength 是有多深。
 */
function walkShadow(g, draw, z, strength) {
  if (strength <= 0.02) return;
  // 头顶的影子落在离镜头多远的地上：灯高 4.25 米，在他右边 0.7 米
  const tip = 5 - 0.667 * z;
  if (tip < 0.9) return;
  const footX = 540,
    footY = heightAt(0, KID_Z),
    tall = 860;
  const leanX = (acrossAt(-0.467, tip) - footX) / -tall,
    leanY = (heightAt(0, tip) - footY) / -tall,
    wide = Math.min(1.25, Math.max(0.55, KID_Z / tip));
  const b = buffer(g, "walkShadow");
  b.save();
  b.transform(wide, 0, leanX, leanY, footX - wide * footX - leanX * footY, footY - leanY * footY);
  draw(b);
  b.restore();
  b.save();
  b.setTransform(1, 0, 0, 1, 0, 0);
  b.globalCompositeOperation = "source-in";
  b.fillStyle = "#04050b";
  b.fillRect(0, 0, b.canvas.width, b.canvas.height);
  b.restore();
  const soft = (2 + Math.abs(tip - KID_Z) * 2.5) * devScale(g);
  blit(g, b, "source-over", strength, `blur(${soft.toFixed(1)}px)`);
}

/** 他的左胳膊，提着蛋糕盒：肩膀在哪里，肘往哪边弯，拳头离手腕多远。单位和 drawKid 一样，0, 0 是他的头 */
const LEFT = { shoulder: [-100, 192], bend: -1, fist: 34 };

/** 他的右胳膊，拿着手机 */
const RIGHT = { shoulder: [100, 192], bend: 1, fist: 30 };

/** 胳膊够得着这么远；东西挪得更远，他就松手 */
const REACH = 272;

/** 手机的宽高，单位和 drawKid 一样 */
const PHONE_SIZE = [68, 124];

/** 一条胳膊伸向 hand：手腕停在哪里，手朝哪个方向，拳头握在哪里。长度和 drawKid 的胳膊一样；手举高了，肘换到下面 */
function reach({ shoulder, bend: usual, fist }, hand) {
  const bent = (way) => ik2(shoulder, hand, 142, 134, way);
  const bend = bent(usual)[0][1] < shoulder[1] ? -usual : usual;
  const [elbow, wrist] = bent(bend);
  const angle = Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]);
  const grip = [wrist[0] + Math.cos(angle) * fist, wrist[1] + Math.sin(angle) * fist];
  return { hand, bend, wrist, angle, grip };
}

/** 一条胳膊让拳头正好落在 grip 上：把前臂和拳头当成一根来算。返回的和 reach 一样 */
function grasp({ shoulder, bend: usual, fist }, grip) {
  const bent = (way) => ik2(shoulder, grip, 142, 134 + fist, way);
  const high = bent(usual)[0][1];
  const bend = high < shoulder[1] && high < bent(-usual)[0][1] ? -usual : usual;
  const [elbow, end] = bent(bend);
  const angle = Math.atan2(end[1] - elbow[1], end[0] - elbow[0]);
  const wrist = lerp2(elbow, end, 134 / (134 + fist));
  return { hand: wrist, bend, wrist, angle, grip: end };
}

/**
 * 一只手和它拿着的东西（actor）。hand 是手原来伸到哪里，center 由拳头的位置算出东西的中心。
 * 东西挪了，手跟过去，够不着就松开，held 是 false。c 是画他的画布，还没缩放到 drawKid 的单位。
 */
function holding(c, thing, side, hand, center) {
  const usual = reach(side, hand);
  const at = center(usual.grip);
  const place = {
    at,
    now: carried(c, thing, at, at, KID_SCALE),
    turn: (thing.value("rotation") * Math.PI) / 180,
    scale: thing.value("scale"),
  };
  if (!thing.moved()) return { ...place, ...usual, held: true };
  const grip = carried(c, thing, at, usual.grip, KID_SCALE);
  const far = Math.hypot(grip[0] - side.shoulder[0], grip[1] - side.shoulder[1]);
  return { ...place, ...grasp(side, grip), held: far < REACH + side.fist };
}

/** 把 draw 画的东西放到它挪过以后的地方 */
function inPlace(k, { at, now, turn, scale }, draw) {
  k.save();
  k.translate(...now);
  k.rotate(turn);
  k.scale(scale, scale);
  k.translate(-at[0], -at[1]);
  draw();
  k.restore();
}

/** 蛋糕盒，粉色丝带提在左手里，手画成拇指朝着身子。松了手就没有提着的那一截 */
function leftHand(k, box) {
  const [x, y] = box.at;
  inPlace(k, box, () => {
    if (box.held)
      inkLine(
        k,
        [
          [x, y - 102],
          [x - 6, y - 72],
          [x, y - 44],
        ],
        2201,
        3,
        "#d9658f",
      );
    shaded(
      k,
      () => rr(k, x - 60, y - 46, 120, 92, 8),
      "#f4efe6",
      () => {
        k.fillStyle = "rgba(255,143,184,0.85)";
        k.fillRect(x - 9, y - 46, 18, 92);
        k.fillStyle = "rgba(0,0,0,0.08)";
        k.fillRect(x + 20, y - 46, 40, 92);
      },
      INK,
      4,
    );
  });
  if (box.held) drawHand(k, ...box.wrist, 1, box.angle, "hold", false, 2280);
}

/** 手机背对着我们，右手握着下半截，拇指朝上 */
function rightHand(k, held) {
  inPlace(k, held, () => phoneBack(k, ...held.at, ...PHONE_SIZE, -0.08));
  if (held.held) drawHand(k, ...held.wrist, 1, held.angle, "hold", true, 2290);
}

/**
 * 走路的他和手里的东西，头在 at。挪动过的东西画在他前面，胳膊也再画一遍，不会藏到头后面。
 * box 和 mobile 是 holding 算出来的两只手。
 */
function walker(c, at, pose, box, mobile) {
  const hands = [
    [cakeBox, box, leftHand, LEFT, -1],
    [phone, mobile, rightHand, RIGHT, 1],
  ];
  drawKid(c, ...at, KID_SCALE, {
    ...pose,
    ...(box.held && { handL: box.hand, bendL: box.bend, shapeL: "hidden" }),
    ...(mobile.held && { handR: mobile.hand, bendR: mobile.bend, shapeR: "hidden" }),
    grip: (k) => {
      for (const [thing, now, draw] of hands) if (!thing.moved()) draw(k, now);
    },
  });
  c.save();
  c.translate(...at);
  c.scale(KID_SCALE, KID_SCALE);
  for (const [thing, now, draw, { shoulder }, side] of hands) {
    if (!thing.moved()) continue;
    if (now.held) sleeveArm(c, shoulder, { wrist: now.hand, bend: now.bend }, side, 276 + 5 * side);
    draw(c, now);
  }
  c.restore();
}

/** 走到路灯下时，从上面照到他身上的一束光。aside 是他往旁边挪了多远，光跟过去 */
function lightFromAbove(c, alpha, aside) {
  c.save();
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = alpha;
  const beam = c.createLinearGradient(0, 0, 0, 1300);
  beam.addColorStop(0, "rgba(255,230,170,0.35)");
  beam.addColorStop(1, "rgba(255,230,170,0)");
  c.fillStyle = beam;
  c.beginPath();
  c.moveTo(620, -60);
  c.lineTo(760, -60);
  c.lineTo(900 + aside, 1300);
  c.lineTo(240 + aside, 1300);
  c.closePath();
  c.fill();
  c.restore();
}

stage(EV.walk, (ctx, abs) => {
  const travel = walked(abs);
  const moving = abs < EV.chat - 0.12;
  // 有一盏灯正好在他头顶时最亮
  const light = Math.max(0, ...lampZs(travel).map((z) => Math.exp(-(((z - KID_Z) / 1.5) ** 2))));
  const [hx, hy, hr] = handheld(abs, 4, 7);
  const push = easeInOut(phase(abs, EV.walk, EV.chat));
  const step = travel * 2.2;
  const at = [540, HEAD_Y + (moving ? -Math.abs(Math.sin(step)) * 7 : 0)];
  const pose = he.mood({
    body: "full",
    legs: moving ? "walk" : "stand",
    walk: step,
    eyes: blinkEyes(abs, 3, "sleepy"),
    look: [0.15, 0.95],
    headY: 8,
  });
  grade(ctx, GREY, (g) => {
    g.save();
    camera(g, 540, 760, 1.0 + 0.08 * push, hr, hx, hy);
    street(g, abs, travel);
    if (light > 0.02) lightFromAbove(g, light * 0.5, carried(g, he, at, at)[0] - at[0]);
    he(
      g,
      at,
      KID_SCALE,
      (c) => {
        const box = holding(c, cakeBox, LEFT, [-108 + 6 * Math.sin(step), 440], ([x, y]) => [
          x,
          y + 102,
        ]);
        const mobile = holding(c, phone, RIGHT, [50, 300], ([x, y]) => [x, y - 44]);
        const him = (k) => walker(k, at, pose, box, mobile);
        for (const z of lampZs(travel))
          walkShadow(c, him, z, 0.55 * Math.exp(-(((z - KID_Z) / 2.4) ** 2)));
        filtered(c, `brightness(${(0.62 + 0.48 * light).toFixed(3)})`, him, "walker");
        /** 他手里的一点在画面的哪里 */
        const onScene = ([x, y]) => [at[0] + x * KID_SCALE, at[1] + y * KID_SCALE];
        const sized = (size) => size.map((each) => each * KID_SCALE);
        // 屏幕照在他脸上的光，跟着手机走
        phone(c, onScene(mobile.at), sized(PHONE_SIZE), (k) =>
          glow(k, at[0] + 0.93 * 20, at[1] + 0.93 * 170, 260, "rgba(170,205,255,0.28)"),
        );
        // 盒子已经画在他手里了，这里只放手柄
        cakeBox(c, onScene(box.at), sized([126, 98]), () => {});
      },
      850,
    );
    nearLamps(g, travel);
    g.restore();
  });
  bloom(ctx, 0.3);
});
