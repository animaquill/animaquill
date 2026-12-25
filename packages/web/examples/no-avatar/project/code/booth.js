// 岗亭各个角度的入口，镜头都从这里调：从他背后看窗外（boothBack）、从正面看他身后的墙和身前的桌沿
// （boothFront、boothFrontDesk）、俯拍桌面（deskTop）、从外面看（boothOutside）。
// 厂门夜景、搪瓷缸和暖水瓶画在这里，各个角度的细节在 booth-*.js 和 desk-detail.js。
import { detailedBoothBack } from "./booth-detail.js";
import { detailedBoothFront, detailedFrontDesk } from "./booth-front-detail.js";
import { detailedBoothOutside } from "./booth-outside-detail.js";
import { detailedDeskTop } from "./desk-detail.js";
import {
  blob,
  blurred,
  fillBg,
  glow,
  H,
  hash,
  inkLine,
  onScreen,
  oval,
  paint,
  poly,
  rbox,
  text,
  vgrad,
} from "./draw.js";
import { snow } from "./her-bedroom.js";
import { FONT, INK } from "./look.js";
import { SIGNS } from "./signs.js";

/** 钠灯的颜色 "r,g,b"，是从岗亭外面来的光。 */
export const LAMP = "255,168,86";

// ---------------------------------------------------------------- 外面：夜里的厂门
/** 画下雪的夜里、钠灯下的厂门，铺满整幅画面。abs 是全片时间（秒），ox 是左右平移的像素。
 * o.quiet 时亮灯的窗更少、厂名发暗、小灯箱不写字。 */
export function gateNight(c, abs, ox = 0, o = {}) {
  fillBg(
    c,
    vgrad(c, 0, H, [
      [0, "#070b1d"],
      [0.45, "#141a33"],
      [0.62, "#231f35"],
      [1, "#2a2433"],
    ]),
  );
  c.save();
  c.translate(ox, 0);
  // 星星、远处的厂房、烟囱和水塔
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(255,255,255,${(0.25 + 0.4 * hash(i * 7.3)).toFixed(2)})`;
    c.fillRect(-200 + hash(i * 3.1) * 1500, hash(i * 5.7) * 520, 2.4, 2.4);
  }
  c.fillStyle = "#10142a";
  c.fillRect(-260, 600, 520, 520);
  c.fillRect(220, 680, 420, 440);
  c.fillRect(600, 560, 700, 560);
  poly(
    c,
    [
      [470, 330],
      [510, 330],
      [526, 690],
      [454, 690],
    ],
    6001,
    1,
  );
  paint(c, "#121733", "#0a0d1c", 3);
  for (let k = 0; k < 3; k++) {
    // 烟囱冒的烟
    const t = (abs * 0.08 + k / 3) % 1;
    oval(c, 490 + t * 140, 320 - t * 160, 40 + t * 70, 26 + t * 40, 6002 + k, 2);
    paint(c, `rgba(150,150,170,${(0.18 * (1 - t)).toFixed(3)})`, null);
  }
  rbox(c, 980, 470, 120, 90, 10, 6005, 1);
  paint(c, "#141a36", "#0a0d1c", 3);
  inkLine(
    c,
    [
      [1000, 560],
      [990, 700],
    ],
    6006,
    6,
    "#0f1430",
  );
  inkLine(
    c,
    [
      [1080, 560],
      [1090, 700],
    ],
    6007,
    6,
    "#0f1430",
  );
  for (let i = 0; i < 14; i++) {
    const lit = hash(i * 2.7) > (o.quiet ? 0.9 : 0.62);
    c.fillStyle = lit ? "rgba(255,200,120,0.75)" : "rgba(50,58,90,0.7)";
    c.fillRect(-200 + (i % 7) * 70, 660 + Math.floor(i / 7) * 70, 38, 30);
    c.fillStyle =
      hash(i * 4.1) > (o.quiet ? 0.93 : 0.7) ? "rgba(255,200,120,0.7)" : "rgba(50,58,90,0.6)";
    c.fillRect(640 + (i % 7) * 80, 620 + Math.floor(i / 7) * 80, 40, 34);
  }
  // 大门：两根顶着雪的砖柱，中间挂厂名牌
  for (const px of [150, 830]) {
    rbox(c, px, 760, 110, 380, 6, 6010 + px, 1);
    paint(c, "#5a4d4a", INK, 5);
    for (let r = 0; r < 9; r++)
      inkLine(
        c,
        [
          [px + 6, 800 + r * 40],
          [px + 104, 800 + r * 40],
        ],
        6012 + r,
        2,
        "rgba(0,0,0,0.3)",
      );
    blob(
      c,
      [
        [px - 12, 764],
        [px + 55, 740],
        [px + 122, 764],
        [px + 116, 776],
        [px - 6, 776],
      ],
      6020 + px,
      1,
    );
    paint(c, "#eef1f7", INK, 4);
  }
  rbox(c, 230, 700, 620, 90, 8, 6030, 1);
  paint(c, "#1d2440", INK, 5);
  text(c, SIGNS.factory, 540, 746, {
    size: 58,
    room: 580,
    font: FONT.ui,
    weight: 700,
    fill: o.quiet ? "rgba(150,70,66,0.5)" : "#d9443a",
  });
  blob(
    c,
    [
      [220, 702],
      [540, 684],
      [860, 702],
      [852, 712],
      [228, 712],
    ],
    6031,
    1,
  );
  paint(c, "#eef1f7", null);
  // 拦在车道上的伸缩门和门上的小灯箱
  for (let k = 0; k < 18; k++) {
    const gx = 260 + k * 32;
    inkLine(
      c,
      [
        [gx, 1060],
        [gx + 16, 1130],
        [gx + 32, 1060],
      ],
      6040 + k,
      3,
      "#9aa3b3",
    );
  }
  inkLine(
    c,
    [
      [260, 1058],
      [836, 1058],
    ],
    6060,
    5,
    "#c4cbd8",
  );
  rbox(c, 780, 1020, 70, 40, 4, 6061, 0.6);
  paint(c, "#111", INK, 3);
  if (!o.quiet)
    text(c, SIGNS.luck, 815, 1040, {
      size: 13,
      room: 62,
      font: FONT.ui,
      weight: 700,
      fill: "#ff5b4a",
    });
  // 路灯杆和它的光锥
  c.fillStyle = "#1b2036";
  c.fillRect(960, 500, 16, 700);
  inkLine(
    c,
    [
      [968, 510],
      [900, 492],
    ],
    6070,
    8,
    "#1b2036",
  );
  blob(
    c,
    [
      [880, 484],
      [920, 484],
      [924, 498],
      [876, 498],
    ],
    6071,
    0.6,
  );
  paint(c, "#ffe2a8", INK, 3);
  blob(
    c,
    [
      [870, 474],
      [930, 474],
      [936, 486],
      [864, 486],
    ],
    6072,
    0.6,
  );
  paint(c, "#eef1f7", null);
  c.save();
  c.globalCompositeOperation = "lighter";
  const cone = c.createLinearGradient(0, 500, 0, 1200);
  cone.addColorStop(0, `rgba(${LAMP},0.35)`);
  cone.addColorStop(1, `rgba(${LAMP},0)`);
  c.fillStyle = cone;
  c.beginPath();
  c.moveTo(886, 498);
  c.lineTo(914, 498);
  c.lineTo(1120, 1220);
  c.lineTo(680, 1220);
  c.closePath();
  c.fill();
  c.restore();
  glow(c, 900, 494, 300, `rgba(${LAMP},0.65)`);
  // 雪地：路灯附近亮一些，有车辙和通向岗亭的脚印
  c.fillStyle = "#cfd3e0";
  c.fillRect(-300, 1130, 1700, 900);
  glow(c, 900, 1220, 520, `rgba(${LAMP},0.45)`);
  for (const dx of [-30, 30])
    inkLine(
      c,
      [
        [420 + dx, 2000],
        [500 + dx, 1500],
        [560 + dx, 1140],
      ],
      6080 + dx,
      8,
      "rgba(80,86,110,0.35)",
    );
  for (let k = 0; k < 9; k++) {
    oval(c, 760 - k * 60 + (k % 2) * 18, 1180 + k * 70, 9, 14, 6090 + k, 0.4, 0.3);
    paint(c, "rgba(70,76,100,0.4)", null);
  }
  c.restore();
  // 雪：远处的细小，近处的大而虚
  snow(c, abs, { n: 150, seed: 41, speed: 90, size: 3.2, alpha: 0.85, drift: 26 });
  blurred(
    c,
    onScreen(c, 4),
    (k) => snow(k, abs, { n: 30, seed: 43, speed: 160, size: 9, alpha: 0.55, drift: 40 }),
    "gateSnow",
  );
}

/** 画一只白底红边带红花的搪瓷缸，(x, y) 是缸身中心，s 是缩放，热气随 abs 飘。 */
export function enamelMug(c, x, y, s, abs, seed) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  blob(
    c,
    [
      [46, -10],
      [74, -6],
      [80, 20],
      [70, 44],
      [46, 46],
    ],
    seed,
    0.8,
  );
  paint(c, null, INK, 6);
  rbox(c, -50, -60, 100, 120, 14, seed + 1, 0.8);
  paint(c, "#f2efe6", INK, 5);
  inkLine(
    c,
    [
      [-50, -52],
      [50, -52],
    ],
    seed + 2,
    6,
    "#c0392b",
  );
  oval(c, -8, 6, 16, 14, seed + 3, 0.6);
  paint(c, "#d9443a", null);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    oval(c, -8 + Math.cos(a) * 16, 6 + Math.sin(a) * 14, 9, 7, seed + 4 + k, 0.4, a);
    paint(c, "#e86a5e", null);
  }
  c.restore();
  // 热气
  for (let k = 0; k < 3; k++) {
    const t = (abs * 0.5 + k / 3) % 1;
    const sx = x + (k - 1) * 14 * s + Math.sin(abs * 2 + k * 2) * 10 * s;
    inkLine(
      c,
      [
        [sx, y - 70 * s - t * 90 * s],
        [sx + 10 * s, y - 100 * s - t * 90 * s],
        [sx - 4 * s, y - 130 * s - t * 90 * s],
      ],
      seed + 20 + k,
      4 * s,
      `rgba(230,236,250,${(0.4 * (1 - t)).toFixed(3)})`,
    );
  }
}

/** 画一只印花的红暖水瓶，(x, y) 在瓶身中部，s 是缩放。 */
export function thermos(c, x, y, s, seed) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  rbox(c, -40, -120, 80, 220, 30, seed, 1);
  paint(c, "#c0392b", INK, 5);
  rbox(c, -26, -150, 52, 36, 10, seed + 1, 0.8);
  paint(c, "#8f2a20", INK, 4);
  for (let k = 0; k < 3; k++) {
    oval(c, -10 + (k % 2) * 20, -60 + k * 50, 12, 10, seed + 2 + k, 0.5);
    paint(c, "#f3d37a", null);
  }
  inkLine(
    c,
    [
      [-30, -100],
      [-30, 80],
    ],
    seed + 6,
    5,
    "rgba(255,255,255,0.25)",
  );
  c.restore();
}

/** 从他背后看：岗亭里的窗、窗外和桌子，不画人。只有冷清夜色这一版。 */
export function boothBack(c, abs, o = {}) {
  detailedBoothBack(c, abs, o, { gate: gateNight, thermos, mug: enamelMug });
  return;
}

// ---------------------------------------------------------------- 里面：正对着他（身后的墙）
/** 从正面看他身后的墙：挂钟、日历、女儿的蜡笔画、侧窗、围巾和取暖器，不画人。
 * o.clock 是钟点（小时，可带小数，默认约 2 点 53 分），o.lonely 换成冷色夜景，
 * o.blur 大于 0.2 时按这个半径虚化。 */
export function boothFront(c, abs, o = {}) {
  const draw = (k) => {
    detailedBoothFront(k, abs, o);
    return;
  };
  const b = o.blur ?? 0;
  if (b > 0.2) blurred(c, onScreen(c, b), draw, "boothFront");
  else draw(c);
}

/** 正面角度的桌子前景，画在人之后。o.y 是桌子后沿的高度（默认 1495），
 * o.phoneLight 是桌上手机光的浓淡（0 到 1，默认 1），o.lonely 换成冷色。 */
export function boothFrontDesk(c, abs, o = {}) {
  detailedFrontDesk(c, abs, o, { mug: enamelMug });
}

/** 俯拍桌面：玻璃板下压着照片和便签。平常版还有值班本、笔、搪瓷缸和钥匙；
 * o.lonely 是只剩几样东西的冷清版。手机由镜头自己画，放在 (540, 880)。其余选项见 desk-detail.js。 */
export function deskTop(c, abs, o = {}) {
  detailedDeskTop(c, abs, o);
  return;
}

// ---------------------------------------------------------------- 从外面看岗亭
/** 从雪地里看岗亭：屋顶积雪、门上的灯、旧自行车和亮着暖光的窗。
 * inside(c) 画窗里的人，用整幅画面的坐标，看得见的范围是 x 430 到 750、y 830 到 1080。 */
export function boothOutside(c, abs, inside, o = {}) {
  detailedBoothOutside(c, abs, inside, o, { gate: gateNight });
  return;
}
