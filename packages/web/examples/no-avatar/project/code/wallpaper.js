// 他手机的锁屏：二十年前公园里的合照，年轻的他跪在草地上，从背后抱着小时候的她；上面是大大的时间和日期。
import { drawDad } from "./dad.js";
import {
  blob,
  fit,
  hash,
  inkLine,
  lerp2,
  oval,
  paint,
  poly,
  rr,
  shaded,
  text,
  tubePts,
} from "./draw.js";
import { dadLegs } from "./his-face.js";
import { drawKid } from "./kid.js";
import { FONT, INK } from "./look.js";
import { clamp } from "./math.js";
import { SH, SW } from "./phone.js";
import { clipRect } from "./photos.js";

/** 照片里他的脸在哪里，横竖各占照片的几分之几。黑屏里映出的脸也画在这里，亮屏时两张脸正好叠上 */
export const PHOTO_FACE = [0.5, 0.44];

/** 照片 600 宽时，他画多大（drawDad 的大小） */
export const PHOTO_SCALE = 1.15;

/** 她在他怀里：比他小多少，头的中心在哪里（以他的头为原点，用他的单位） */
const HUG = { scale: 0.66, head: [10, 245] };

/** 年轻时的肤色 */
const YOUNG_SKIN = "#f1d2a6";

/** 浅蓝的棉布衬衫 */
const SHIRT = "#b9d1ea";

/** 衬衫的暗处 */
const SHIRT_SHADE = "rgba(64,92,140,0.24)";

/** 灰裤子 */
const TROUSERS = "#4c5160";

/** 裤子的暗处 */
const TROUSERS_SHADE = "#3b3f4c";

/** 年轻的他脖子以下：衬衫敞着领口，露出里面的白 T 恤。太阳在他右后方，右边一道暖光，左边是冷的暗处。原点是他的头 */
function youngBody(c) {
  // 脖子，下巴底下暗一点
  shaded(
    c,
    () =>
      blob(
        c,
        [
          [-44, 96],
          [44, 96],
          [50, 176],
          [-50, 176],
        ],
        3850,
        1,
      ),
    YOUNG_SKIN,
    () => {
      blob(
        c,
        [
          [-60, 90],
          [60, 90],
          [60, 132],
          [-60, 128],
        ],
        3851,
        1,
      );
      paint(c, "rgba(176,118,70,0.35)", null);
    },
    INK,
    5,
  );
  const T = [
    [-58, 150],
    [-118, 174],
    [-148, 224],
    [-156, 600],
    [0, 614],
    [156, 600],
    [148, 224],
    [118, 174],
    [58, 150],
    [0, 166],
  ];
  shaded(
    c,
    () => blob(c, T, 3852, 1.1),
    SHIRT,
    () => {
      // 左边冷的暗处，右边晒着太阳
      blob(
        c,
        [
          [-180, 180],
          [-100, 220],
          [-90, 640],
          [-180, 640],
        ],
        3853,
        1.2,
      );
      paint(c, SHIRT_SHADE, null);
      blob(
        c,
        [
          [124, 172],
          [176, 220],
          [176, 620],
          [140, 620],
          [134, 300],
        ],
        3854,
        1.2,
      );
      paint(c, "rgba(255,226,170,0.45)", null);
      // 头投在胸口的影子
      oval(c, 10, 196, 120, 40, 3855, 1);
      paint(c, "rgba(64,92,140,0.22)", null);
      // 腋下的褶子、肩缝
      for (const side of [-1, 1]) {
        inkLine(
          c,
          [
            [side * 144, 300],
            [side * 114, 340],
            [side * 102, 392],
          ],
          3856 + side,
          2.2,
          "rgba(60,84,124,0.45)",
        );
        inkLine(
          c,
          [
            [side * 140, 420],
            [side * 112, 452],
          ],
          3858 + side,
          2,
          "rgba(60,84,124,0.35)",
        );
        inkLine(
          c,
          [
            [side * 96, 170],
            [side * 118, 206],
            [side * 126, 248],
          ],
          3860 + side,
          1.8,
          "rgba(90,116,160,0.55)",
        );
      }
      // 布纹
      for (let i = 0; i < 90; i++) {
        const x = -150 + hash(i * 5.3) * 300,
          y = 180 + hash(i * 2.9) * 420;
        inkLine(
          c,
          [
            [x, y],
            [x + 3, y + 1.5],
          ],
          3870 + i,
          0.8,
          "rgba(255,255,255,0.18)",
          0.1,
        );
      }
      // 门襟、扣子和胸前的口袋
      inkLine(
        c,
        [
          [14, 236],
          [16, 600],
        ],
        3865,
        2,
        "rgba(70,96,140,0.5)",
      );
      for (let i = 0; i < 4; i++) {
        oval(c, 0, 280 + i * 90, 6, 6, 3866 + i, 0.3);
        paint(c, "#f4f1e8", "rgba(60,80,120,0.6)", 1.5);
      }
      rr(c, 76, 290, 56, 64, 6);
      paint(c, null, "rgba(70,96,140,0.55)", 2);
      inkLine(
        c,
        [
          [76, 304],
          [132, 304],
        ],
        3867,
        1.6,
        "rgba(70,96,140,0.5)",
      );
    },
    INK,
    5.5,
  );
  // 领口里的白 T 恤，再是立起来一点的两片领子
  poly(
    c,
    [
      [-42, 152],
      [42, 152],
      [0, 226],
    ],
    3880,
    0.6,
  );
  paint(c, "#f7f4ec", INK, 3.5);
  inkLine(
    c,
    [
      [-30, 160],
      [0, 176],
      [30, 160],
    ],
    3881,
    2,
    "rgba(150,150,140,0.6)",
  );
  for (const side of [-1, 1]) {
    poly(
      c,
      [
        [side * 44, 148],
        [side * 92, 146],
        [side * 106, 196],
        [side * 40, 236],
      ],
      3882 + side,
      0.6,
    );
    paint(c, "rgba(64,92,140,0.35)", null);
    poly(
      c,
      [
        [side * 8, 160],
        [side * 74, 140],
        [side * 92, 190],
        [side * 26, 232],
      ],
      3884 + side,
      0.6,
    );
    paint(c, side > 0 ? "#cfe0f1" : SHIRT, INK, 4);
    inkLine(
      c,
      [
        [side * 22, 172],
        [side * 70, 156],
      ],
      3886 + side,
      1.4,
      "rgba(80,104,150,0.5)",
    );
  }
}

/** 他的上臂，从肩膀垂到她身边的胳膊肘。side 是 -1 画左边，1 画右边 */
function upperArm(c, side) {
  // 从肩膀里面开始画，袖子像长出来的，不像垫了一块
  const top = [side * 124, 254],
    elbow = [side * 170, side > 0 ? 442 : 458];
  const arm = () =>
    blob(
      c,
      tubePts([top, lerp2(top, elbow, 0.5), elbow], [56, 52, 50], true, true),
      3740 + side,
      1.1,
    );
  shaded(
    c,
    arm,
    SHIRT,
    () => {
      blob(
        c,
        tubePts(
          [
            [top[0] + side * 20, top[1] + 10],
            [elbow[0] + side * 18, elbow[1]],
          ],
          [30, 26],
          true,
          true,
        ),
        3742 + side,
        1,
      );
      paint(c, SHIRT_SHADE, null);
    },
    null,
  );
  // 上端不描圈：外侧一条线从肩头画到胳膊肘，内侧一条从腋下开始，只有肘部照原样描边
  const len = Math.hypot(elbow[0] - top[0], elbow[1] - top[1]);
  const d = [(elbow[0] - top[0]) / len, (elbow[1] - top[1]) / len];
  const n = [d[1] * side, -d[0] * side];
  const along = (k, off) => [
    top[0] + d[0] * len * k + n[0] * off,
    top[1] + d[1] * len * k + n[1] * off,
  ];
  const cut = top[1] + (elbow[1] - top[1]) * 0.75;
  inkLine(
    c,
    [[side * 128, 186], [side * 146, 216], along(0.12, 27), along(0.45, 26), along(0.78, 25)],
    3746 + side,
    5.5,
    INK,
  );
  inkLine(c, [along(0.32, -26), along(0.55, -26), along(0.78, -25)], 3748 + side, 5.5, INK);
  c.save();
  c.beginPath();
  c.rect(-400, cut, 800, 600);
  c.clip();
  arm();
  paint(c, null, INK, 5.5);
  c.restore();
  // 肩膀下面的褶子
  inkLine(
    c,
    [
      [side * 106, 246],
      [side * 128, 234],
      [side * 150, 242],
    ],
    3744 + side,
    2.4,
    "rgba(120,124,140,0.55)",
  );
}

/** 他的小臂：袖子卷过胳膊肘，搂过她的腰，两只手在她身前握住。画在她的身子和她的胳膊之间 */
function forearm(c, side) {
  const elbow = [side * 170, side > 0 ? 442 : 458],
    hand = side > 0 ? [12, 450] : [-14, 464];
  const wrist = lerp2(elbow, hand, 0.86);
  shaded(
    c,
    () =>
      blob(
        c,
        tubePts([elbow, lerp2(elbow, wrist, 0.5), wrist], [54, 50, 44], true, false),
        3800 + side,
        1,
      ),
    YOUNG_SKIN,
    () => {
      blob(
        c,
        tubePts(
          [
            [elbow[0], elbow[1] + 14],
            [wrist[0], wrist[1] + 12],
          ],
          [20, 16],
          true,
          true,
        ),
        3802 + side,
        1,
      );
      paint(c, "rgba(196,140,86,0.3)", null);
    },
    INK,
    5,
  );
  // 卷到胳膊肘的袖子
  const r0 = lerp2(elbow, wrist, -0.03),
    r1 = lerp2(elbow, wrist, 0.1);
  shaded(
    c,
    () => blob(c, tubePts([r0, r1], [64, 60], true, true), 3804 + side, 0.8),
    SHIRT,
    () => {
      blob(
        c,
        tubePts(
          [
            [r0[0], r0[1] + 18],
            [r1[0], r1[1] + 18],
          ],
          [32, 28],
          true,
          true,
        ),
        3805 + side,
        0.6,
      );
      paint(c, "rgba(150,160,190,0.25)", null);
    },
    INK,
    4.5,
  );
  const mid = lerp2(r0, r1, 0.5);
  inkLine(
    c,
    [
      [mid[0], mid[1] - 26],
      [mid[0] + side * 3, mid[1]],
      [mid[0], mid[1] + 26],
    ],
    3806 + side,
    2,
    "rgba(120,124,140,0.6)",
  );
  // 圆圆的手，手背朝外
  oval(c, hand[0], hand[1], 31, 32, 3807 + side, 0.8);
  paint(c, YOUNG_SKIN, INK, 4.5);
  c.save();
  oval(c, hand[0], hand[1], 31, 32, 3807 + side, 0.8);
  c.clip();
  oval(c, hand[0] + 14, hand[1] + 16, 22, 18, 3808 + side, 0.6);
  paint(c, "rgba(180,120,70,0.3)", null);
  c.restore();
  for (let k = 0; k < 3; k++)
    inkLine(
      c,
      [
        [hand[0] - side * 4, hand[1] - 16 + k * 12],
        [hand[0] - side * 20, hand[1] - 13 + k * 12],
      ],
      3809 + side * 4 + k,
      2.2,
      "#a8825a",
    );
}

/**
 * 锁屏的那张合照，画在 x, y 起、宽 w 高 h 的框里。cast 可以不给：{ dad, she } 是场景里建的 person，
 * 给了就能在画面上分别选中年轻的他和小时候的她。
 */
export const wallpaperPhoto = (c, x, y, w, h, cast = {}) =>
  clipRect(c, x, y, w, h, () => {
    const sw = w / 600;
    const X = (u) => x + u * w,
      Y = (v) => y + v * h;
    const glowAt = (gx, gy, r, col, a) => {
      const gg = c.createRadialGradient(gx, gy, 0, gx, gy, r);
      gg.addColorStop(0, `rgba(${col},${a})`);
      gg.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = gg;
      c.fillRect(gx - r, gy - r, 2 * r, 2 * r);
    };
    // 傍晚前的天：上面蓝，树梢那里暖
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#6fb6ea");
    g.addColorStop(0.4, "#b9def4");
    g.addColorStop(0.62, "#ffe6bd");
    g.addColorStop(1, "#f3d9a0");
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    // 云
    for (const [u, v, k] of [
      [0.18, 0.12, 1],
      [0.7, 0.32, 0.8],
      [0.12, 0.42, 0.6],
    ]) {
      for (let j = 0; j < 4; j++) {
        oval(
          c,
          X(u) + (j - 1.5) * 46 * sw * k,
          Y(v) - (j % 2) * 16 * sw * k,
          (44 + 14 * (j % 2)) * sw * k,
          (26 + 8 * (j % 2)) * sw * k,
          3760 + j,
          1,
        );
        paint(c, "rgba(255,255,255,0.55)", null);
      }
      oval(c, X(u) + 30 * sw * k, Y(v) + 6 * sw * k, 70 * sw * k, 12 * sw * k, 3765, 1);
      paint(c, "rgba(255,226,190,0.5)", null);
    }
    // 右边偏低的太阳和光芒
    const sx = X(0.84),
      sy = Y(0.3);
    glowAt(sx, sy, w * 0.75, "255,226,160", 0.5);
    glowAt(sx, sy, w * 0.18, "255,250,225", 0.95);
    c.save();
    c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 9; i++) {
      const a = 1.9 + i * 0.18 + 0.05 * hash(i * 3.3);
      c.fillStyle = `rgba(255,236,190,${(0.05 + 0.04 * hash(i * 1.7)).toFixed(3)})`;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(sx + Math.cos(a - 0.03) * w * 1.4, sy + Math.sin(a - 0.03) * w * 1.4);
      c.lineTo(sx + Math.cos(a + 0.03) * w * 1.4, sy + Math.sin(a + 0.03) * w * 1.4);
      c.closePath();
      c.fill();
    }
    c.restore();
    // 左边天上的红风筝
    c.save();
    c.translate(X(0.16), Y(0.3));
    c.rotate(-0.25);
    poly(
      c,
      [
        [0, -34 * sw],
        [22 * sw, 0],
        [0, 40 * sw],
        [-22 * sw, 0],
      ],
      3769,
      1,
    );
    paint(c, "#e8574f", INK, 3 * sw);
    inkLine(
      c,
      [
        [0, -34 * sw],
        [0, 40 * sw],
      ],
      3770,
      1.5 * sw,
      "rgba(60,20,20,0.6)",
    );
    inkLine(
      c,
      [
        [0, 40 * sw],
        [10 * sw, 70 * sw],
        [-6 * sw, 100 * sw],
        [8 * sw, 130 * sw],
      ],
      3771,
      2 * sw,
      INK,
    );
    for (const [bx, by] of [
      [8, 66],
      [-4, 98],
      [6, 126],
    ]) {
      oval(c, bx * sw, by * sw, 6 * sw, 4 * sw, 3772 + by, 1);
      paint(c, "#ffd25a", null);
    }
    c.restore();
    inkLine(
      c,
      [
        [X(0.16) + 8 * sw, Y(0.3) + 30 * sw],
        [X(0.3), Y(0.5)],
        [X(0.4), Y(0.62)],
      ],
      3775,
      1 * sw,
      "rgba(80,80,90,0.35)",
    );
    // 远处的树，再是近处的
    for (let i = 0; i < 9; i++) {
      const tx = X(-0.04 + i * 0.13),
        ty = Y(0.57 + 0.02 * hash(i * 2.1));
      oval(c, tx, ty, 60 * sw, 50 * sw, 3780 + i, 1.2);
      paint(c, "rgba(150,186,140,0.85)", null);
    }
    const tree = (tx, ty, r, i) => {
      c.fillStyle = "#6a4a2c";
      c.fillRect(tx - 7 * sw, ty + r * 0.6, 14 * sw, r * 1.1);
      // 一圈起伏的树冠
      const crown = [];
      for (let j = 0; j < 22; j++) {
        const a = (j / 22) * Math.PI * 2;
        const rr2 = r * (0.92 + 0.1 * Math.abs(Math.sin(a * 3.5 + i)) + 0.04 * hash(i * 9 + j));
        crown.push([tx + Math.cos(a) * rr2, ty + Math.sin(a) * rr2 * 0.92]);
      }
      shaded(
        c,
        () => blob(c, crown, 3784 + i, 0.8),
        i % 2 ? "#78b866" : "#68aa5c",
        () => {
          // 背光的一边暗，朝阳的一边暖
          c.fillStyle = "rgba(40,90,70,0.35)";
          c.beginPath();
          c.arc(tx - r * 0.55, ty + r * 0.45, r * 0.85, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = "rgba(255,230,140,0.4)";
          c.beginPath();
          c.arc(tx + r * 0.45, ty - r * 0.4, r * 0.55, 0, Math.PI * 2);
          c.fill();
        },
        "rgba(30,60,30,0.65)",
        3 * sw,
      );
    };
    [
      [0.02, 0.6, 82],
      [0.24, 0.63, 70],
      [0.76, 0.62, 74],
      [0.98, 0.6, 86],
    ].forEach(([u, v, r], i) => tree(X(u), Y(v), r * sw, i));
    // 草地和小花
    const lawn = c.createLinearGradient(0, Y(0.7), 0, y + h);
    lawn.addColorStop(0, "#a8d47a");
    lawn.addColorStop(1, "#6fae58");
    c.fillStyle = lawn;
    c.beginPath();
    c.moveTo(x, Y(0.67));
    c.quadraticCurveTo(X(0.35), Y(0.63), X(0.6), Y(0.66));
    c.quadraticCurveTo(X(0.85), Y(0.68), x + w, Y(0.64));
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    c.closePath();
    c.fill();
    for (let i = 0; i < 60; i++) {
      const gx = X(hash(i * 4.1)),
        gy = Y(0.69 + 0.31 * hash(i * 2.9));
      inkLine(
        c,
        [
          [gx, gy],
          [gx + 3 * sw, gy - 10 * sw],
        ],
        3790 + i,
        1.4 * sw,
        "rgba(60,110,50,0.5)",
      );
      if (hash(i * 7.3) > 0.6) {
        c.fillStyle = hash(i * 5.5) > 0.5 ? "#fff6e0" : "#ffd74f";
        c.beginPath();
        c.arc(gx + 6 * sw, gy - 4 * sw, 3.5 * sw, 0, Math.PI * 2);
        c.fill();
      }
    }
    const fx = x + w * PHOTO_FACE[0],
      fy = y + h * PHOTO_FACE[1];
    const s = PHOTO_SCALE * sw;
    const alone = !!(cast.dad?.moved() || cast.she?.moved());
    const dadPose = {
      young: true,
      body: "head",
      eyes: "happy",
      mouth: "laugh",
      seed: 871,
    };
    let him; // 他现在在哪里、多大：小臂画在她身前，也要跟着他
    const drawHim = (k) => {
      k.save();
      k.translate(fx, fy);
      k.scale(s, s);
      him = k.getTransform();
      // 裤子只露到照片的边；挪开以后要看得见腿
      if (cast.dad?.moved()) dadLegs(k, TROUSERS, TROUSERS_SHADE);
      else {
        blob(
          k,
          [
            [-158, 560],
            [158, 560],
            [168, 760],
            [-168, 760],
          ],
          3730,
          1,
        );
        paint(k, TROUSERS, INK, 5.5);
      }
      youngBody(k);
      k.restore();
      drawDad(k, fx, fy, s, cast.dad ? cast.dad.mood(dadPose) : dadPose);
      k.save();
      k.setTransform(him);
      for (const side of [-1, 1]) upperArm(k, side);
      if (!alone) {
        // 她落在他衬衫上的影子；两个人分开了就没有
        oval(k, HUG.head[0] - 14, HUG.head[1] + 12, 104, 100, 3734, 1);
        paint(k, "rgba(96,104,138,0.16)", null);
        blob(
          k,
          [
            [HUG.head[0] - 96, 360],
            [HUG.head[0] + 70, 360],
            [HUG.head[0] + 76, 640],
            [HUG.head[0] - 104, 640],
          ],
          3735,
          1,
        );
        paint(k, "rgba(96,104,138,0.16)", null);
      }
      k.restore();
    };
    // 她站在他身前，头顶在他下巴底下；他的小臂从她胳膊底下搂过去，她的手搭在他手上
    const herAt = [fx + HUG.head[0] * s, fy + HUG.head[1] * s];
    const herPose = {
      who: "girl",
      outfit: "pajamas",
      body: "full",
      eyes: "happy",
      mouth: "laugh",
      blush: 0.6,
      tilt: 0.05,
      arms: "custom",
      elbowL: [-128, 338],
      handL: [-64, 316],
      elbowR: [130, 334],
      handR: [70, 308],
      shapeL: "flat",
      shapeR: "flat",
      seed: 872,
      holding: (k) => {
        k.save();
        k.setTransform(him);
        forearm(k, -1);
        forearm(k, 1);
        k.restore();
      },
    };
    const drawHer = (k) =>
      drawKid(k, herAt[0], herAt[1], HUG.scale * s, cast.she ? cast.she.mood(herPose) : herPose);
    if (cast.dad) cast.dad(c, [fx, fy], s, drawHim, 620);
    else drawHim(c);
    if (cast.she) cast.she(c, herAt, HUG.scale * s, drawHer, 560);
    else drawHer(c);
    // 太阳照过来的暖光和光斑，再盖一层老照片的黄
    c.save();
    c.globalCompositeOperation = "lighter";
    glowAt(X(0.78), Y(0.42), w * 0.45, "255,200,120", 0.16);
    for (const [u, v, r, a] of [
      [0.9, 0.42, 22, 0.16],
      [0.12, 0.58, 30, 0.1],
      [0.95, 0.62, 16, 0.14],
    ]) {
      glowAt(X(u), Y(v), r * sw, "255,230,180", a);
      c.strokeStyle = `rgba(255,236,200,${(a * 0.8).toFixed(3)})`;
      c.lineWidth = 1.2 * sw;
      c.beginPath();
      c.arc(X(u), Y(v), r * sw * 0.8, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
    c.fillStyle = "rgba(255,200,120,0.1)";
    c.fillRect(x, y, w, h);
    const vg = c.createRadialGradient(X(0.55), Y(0.45), 0.3 * w, X(0.55), Y(0.45), 0.85 * h);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(90,50,20,0.28)");
    c.fillStyle = vg;
    c.fillRect(x, y, w, h);
  });

/** 他的锁屏：合照上面压暗一点，再写时间和日期。o 和 dadLockText 一样，cast 和 wallpaperPhoto 一样 */
export function dadLock(c, o, cast) {
  wallpaperPhoto(c, 0, 0, SW, SH, cast);
  c.fillStyle = "rgba(0,0,0,0.12)";
  c.fillRect(0, 0, SW, SH);
  dadLockText(c, o);
}

/** 锁屏上的字离屏幕两边至少这么远 */
const MARGIN = 40;

/**
 * 锁屏上的小锁、时间、日期和底下的横条，不画照片。o.time、o.date 是写的字，太长会缩小；
 * o.open 0 到 1 是小锁弹开，o.lift 0 到 1 是手指往上划，时间和日期跟着上去、淡掉。
 */
export function dadLockText(c, o) {
  const open = clamp(o.open ?? 0),
    lift = clamp(o.lift ?? 0);
  const a = 1 - clamp(lift / 0.75);
  if (a <= 0) return;
  c.save();
  c.globalAlpha *= a;
  const dy = -260 * lift;
  c.translate(SW / 2, 250 + dy);
  c.scale(1 - 0.08 * lift, 1 - 0.08 * lift);
  c.translate(-SW / 2, -250);
  // 小锁，锁钩抬起来再转开
  c.save();
  c.translate(SW / 2, 140);
  c.shadowColor = "rgba(0,0,0,0.35)";
  c.shadowBlur = 8;
  c.fillStyle = "#fff";
  rr(c, -15, -4, 30, 24, 6);
  c.fill();
  c.strokeStyle = "#fff";
  c.lineWidth = 5;
  c.lineCap = "round";
  c.beginPath();
  const up = 7 * open;
  c.translate(9, 0);
  c.rotate(0.55 * open);
  c.translate(-9, 0);
  c.moveTo(-9, -4 - up);
  c.lineTo(-9, -12 - up);
  c.arc(0, -12 - up, 9, Math.PI, 0);
  c.lineTo(9, -4 - up);
  c.stroke();
  c.restore();
  const line = (words, y, size, shadow) =>
    text(c, words, SW / 2, y, {
      size: fit(c, words, size, SW - 2 * MARGIN, FONT.ui, 700),
      font: FONT.ui,
      weight: 700,
      fill: "#fff",
      shadow,
    });
  line(o.time, 250, 150, 10);
  line(o.date, 360, 40, 8);
  c.restore();
  // 最底下的横条
  c.save();
  c.globalAlpha *= a;
  c.fillStyle = "rgba(255,255,255,0.9)";
  rr(c, SW / 2 - 70, SH - 26 - 40 * lift, 140, 8, 4);
  c.fill();
  c.restore();
}
