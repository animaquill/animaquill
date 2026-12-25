// 他的房间：夜里的窗、架子和日历、墙上的小灯串和照片、书桌。要改房间里摆什么、窗外是什么样，来这里。
import {
  blob,
  bokehDisc,
  curve,
  fillBg,
  glow,
  H,
  hash,
  inkLine,
  jit,
  oval,
  paint,
  poly,
  rbox,
  shaded,
  text,
  vgrad,
  W,
} from "./draw.js";
import { COLOR, FONT, INK } from "./look.js";
import { TODAY } from "./story.js";
import { idle } from "./timing.js";

/**
 * 夜里的房间背景，不含书桌，按整幅设计坐标画。abs 是秒，星星和云跟着它动。moon 是月光的浓度。
 * clue 从 0 到 1，是彩蛋露出几成：窗底下几点手机光和一角粉色横幅，同学们已经在楼下等着了。
 */
export function bedroom(ctx, abs, moon = 1, clue = 0) {
  // 墙：深蓝，带很淡的条纹墙纸
  fillBg(
    ctx,
    vgrad(ctx, 0, H, [
      [0, "#171c3a"],
      [0.6, "#121731"],
      [1, "#0b0e1f"],
    ]),
  );
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.strokeStyle = "#9fb0ff";
  ctx.lineWidth = 3;
  for (let x = 30; x < W; x += 54) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + jit(x, 2), H);
    ctx.stroke();
  }
  ctx.restore();
  // 窗：夜空、带环形山的月亮、远处楼下的屋顶和亮着的窗户
  const wx = 640,
    wy = 300,
    ww = 330,
    wh = 400;
  ctx.save();
  rbox(ctx, wx, wy, ww, wh, 10, 11, 2);
  ctx.clip();
  ctx.fillStyle = vgrad(ctx, wy, wy + wh, [
    [0, "#1d2a63"],
    [0.7, "#3a3f80"],
    [1, "#5a4f86"],
  ]);
  ctx.fillRect(wx - 10, wy - 10, ww + 20, wh + 20);
  for (let i = 0; i < 14; i++) {
    const x = wx + 10 + hash(i * 3.1) * (ww - 20),
      y = wy + 10 + hash(i * 7.3) * (wh * 0.6);
    const big = i % 3 === 0 ? 2 : 0;
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(idle(abs) * 1.3 + i * 1.7));
    ctx.fillStyle = "#fff";
    ctx.fillRect(x, y, 3 + big, 3 + big);
  }
  // 亮星之间再撒一些暗的远星
  for (let i = 0; i < 26; i++) {
    ctx.globalAlpha = 0.25 + 0.3 * Math.abs(Math.sin(idle(abs) * 0.9 + i * 2.3));
    ctx.fillStyle = "#dfe6ff";
    ctx.fillRect(
      wx + 6 + hash(i * 4.9 + 1) * (ww - 12),
      wy + 6 + hash(i * 8.3 + 2) * (wh * 0.62),
      1.6,
      1.6,
    );
  }
  ctx.globalAlpha = 1;
  glow(ctx, 870, 390, 190, "rgba(255,244,200,0.38)", moon);
  oval(ctx, 870, 390, 46, 46, 12, 1.2);
  paint(ctx, "#fff4c8", null);
  for (const [cx, cy, r] of [
    [856, 378, 9],
    [884, 402, 6],
    [872, 372, 4],
  ]) {
    oval(ctx, cx, cy, r, r, 18 + r, 0.4);
    paint(ctx, "rgba(220,200,140,0.55)", null);
  }
  // 几片薄云从月亮前面飘过，底边被月光照亮
  for (const [cx, cy, w, k] of [
    [760, 352, 120, 0],
    [915, 452, 105, 1],
    [700, 520, 90, 2],
  ]) {
    const ox = ((idle(abs) * 9 + k * 37) % 70) - 35;
    const pts = [
      [cx - w + ox, cy + 6],
      [cx - w * 0.55 + ox, cy - 16],
      [cx - w * 0.1 + ox, cy - 28],
      [cx + w * 0.4 + ox, cy - 18],
      [cx + w + ox, cy + 4],
      [cx + w * 0.3 + ox, cy + 15],
      [cx - w * 0.4 + ox, cy + 16],
    ];
    blob(ctx, pts, 3140 + k, 1.4);
    paint(ctx, "rgba(52,62,120,0.62)", null);
    ctx.save();
    ctx.globalAlpha = 0.5;
    curve(
      ctx,
      [
        [cx - w * 0.7 + ox, cy + 14],
        [cx + ox, cy + 18],
        [cx + w * 0.7 + ox, cy + 10],
      ],
      3150 + k,
      1,
    );
    paint(ctx, null, "rgba(190,200,255,0.8)", 3);
    ctx.restore();
  }
  const roofs = [
    [wx - 10, wy + wh + 10],
    [wx - 10, wy + 300],
    [wx + 50, wy + 300],
    [wx + 50, wy + 270],
    [wx + 110, wy + 270],
    [wx + 110, wy + 318],
    [wx + 170, wy + 318],
    [wx + 170, wy + 250],
    [wx + 230, wy + 250],
    [wx + 230, wy + 296],
    [wx + 290, wy + 296],
    [wx + 290, wy + 276],
    [wx + ww + 10, wy + 276],
    [wx + ww + 10, wy + wh + 10],
  ];
  poly(ctx, roofs, 19, 1);
  paint(ctx, "#121633", null);
  for (let i = 0; i < 12; i++) {
    const x = wx + 8 + hash(i * 5.7) * (ww - 30),
      y = wy + 290 + hash(i * 2.3) * 90;
    ctx.fillStyle = hash(i * 9.1) > 0.4 ? "rgba(255,214,140,0.9)" : "rgba(255,214,140,0.35)";
    ctx.fillRect(x, y, 8, 10);
  }
  if (clue > 0) {
    ctx.save();
    ctx.globalAlpha *= clue;
    for (let i = 0; i < 6; i++) {
      const lx = wx + 118 + i * 15 + Math.sin(idle(abs) * 2 + i) * 2,
        ly = wy + wh - 13 - (i % 2) * 5;
      glow(ctx, lx, ly, 13, "rgba(255,255,230,0.9)", 0.6 + 0.4 * Math.sin(idle(abs) * 5 + i));
      ctx.fillStyle = "#fffbe6";
      ctx.fillRect(lx - 1.5, ly - 1.5, 3, 3);
    }
    ctx.fillStyle = "#ff7fb0";
    ctx.fillRect(wx + 146, wy + wh - 27, 36, 8);
    ctx.restore();
  }
  ctx.restore();
  rbox(ctx, wx, wy, ww, wh, 10, 11, 2);
  paint(ctx, null, INK, 7);
  inkLine(
    ctx,
    [
      [wx + ww / 2, wy],
      [wx + ww / 2, wy + wh],
    ],
    13,
    10,
    "#1b1f3a",
  );
  inkLine(
    ctx,
    [
      [wx, wy + wh / 2],
      [wx + ww, wy + wh / 2],
    ],
    14,
    10,
    "#1b1f3a",
  );
  rbox(ctx, wx - 26, wy + wh - 4, ww + 52, 30, 6, 20, 1.2);
  paint(ctx, "#2a2f55", INK, 5);
  // 照进屋里的月光
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  poly(
    ctx,
    [
      [wx, wy + wh],
      [wx + ww, wy + wh],
      [wx + ww - 120, H],
      [wx - 340, H],
    ],
    9,
    1,
  );
  ctx.fillStyle = `rgba(150,170,255,${0.05 * moon})`;
  ctx.fill();
  ctx.restore();
  // 两边束起的窗帘和褶子
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? wx - 40 : wx + ww + 40;
    const pts =
      side < 0
        ? [
            [x0 - 30, wy - 40],
            [x0 + 70, wy - 40],
            [x0 + 52, wy + 160],
            [x0 + 70, wy + wh + 60],
            [x0 - 40, wy + wh + 70],
          ]
        : [
            [x0 - 70, wy - 40],
            [x0 + 30, wy - 40],
            [x0 + 40, wy + wh + 70],
            [x0 - 70, wy + wh + 60],
            [x0 - 52, wy + 160],
          ];
    shaded(
      ctx,
      () => blob(ctx, pts, 21 + side, 2),
      "#34426e",
      () => {
        for (let k = 0; k < 3; k++) {
          const fx = x0 + (k - 1) * 22;
          inkLine(
            ctx,
            [
              [fx, wy - 30],
              [fx + side * 6, wy + 200],
              [fx - side * 4, wy + wh + 50],
            ],
            23 + k + side * 5,
            4,
            "#26315a",
          );
        }
      },
      INK,
      5,
    );
  }
  inkLine(
    ctx,
    [
      [wx - 110, wy - 44],
      [wx + ww + 110, wy - 44],
    ],
    24,
    9,
    "#5b5f80",
  );
  // 放着书和盆栽的架子
  rbox(ctx, 60, 250, 300, 22, 4, 25, 1);
  paint(ctx, "#5a4632", INK, 5);
  const spines = [
    [76, 88, "#c0564f"],
    [102, 104, "#e8b04a"],
    [130, 92, "#4f8fbf"],
    [156, 110, "#7ea86b"],
    [184, 84, "#d9d2c3"],
  ];
  for (const [x, h, col] of spines) {
    rbox(ctx, x, 250 - h, 24, h, 3, 26 + x, 0.8);
    paint(ctx, col, INK, 4);
  }
  poly(
    ctx,
    [
      [262, 250],
      [322, 250],
      [314, 206],
      [270, 206],
    ],
    27,
    0.8,
  );
  paint(ctx, "#c97a4a", INK, 4);
  for (let k = 0; k < 4; k++) {
    blob(
      ctx,
      [
        [292, 206],
        [292 + (k - 1.5) * 26, 150 - (k % 2) * 20],
        [292 + (k - 1.5) * 34, 176],
      ],
      28 + k,
      1,
    );
    paint(ctx, "#5f9a58", INK, 3.5);
  }
  // 他身后墙上的小灯串
  fairyString(ctx);
  // 这个月的日历，今天画了红圈。只画得下 20 天
  ctx.save();
  ctx.translate(150, 775);
  ctx.rotate(0.03);
  shaded(
    ctx,
    () => rbox(ctx, -70, -85, 140, 170, 6, 30, 1),
    "#efe6d2",
    () => {
      ctx.fillStyle = "#d9534f";
      ctx.fillRect(-80, -95, 160, 46);
    },
    INK,
    4,
  );
  text(ctx, TODAY.month, 0, -64, { size: 30, font: FONT.marker, fill: "#fff" });
  ctx.fillStyle = "rgba(60,50,40,0.5)";
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 5; c++) ctx.fillRect(-58 + c * 25, -28 + r * 28, 12, 10);
  const box = (TODAY.day - 1) % 20;
  oval(ctx, -52 + 25 * (box % 5), -23 + 28 * Math.floor(box / 5), 17, 15, 31, 0.8);
  paint(ctx, null, COLOR.red, 4);
  ctx.restore();
}

/** 小灯串的左端、右端，和中间往下垂多少，设计坐标。 */
export const FAIRY_A = [-30, 490],
  FAIRY_B = [630, 500],
  FAIRY_SAG = 110;

/** 灯串绳子上的一点，t 从 0（左端）到 1（右端）。 */
export const fairyAt = (t) => [
  FAIRY_A[0] + (FAIRY_B[0] - FAIRY_A[0]) * t,
  FAIRY_A[1] + (FAIRY_B[1] - FAIRY_A[1]) * t + FAIRY_SAG * 4 * t * (1 - t),
];

/** 每个灯泡玻璃罩的中心，挂在绳子下面 15 处。 */
export const FAIRY_BULBS = Array.from({ length: 13 }, (_, i) => {
  const [x, y] = fairyAt((i + 0.5) / 13);
  return [x, y + 15];
});

/** 画灯串本身：绳子、夹着的三张照片、没有光晕的灯泡。 */
export function fairyString(ctx) {
  inkLine(
    ctx,
    Array.from({ length: 21 }, (_, i) => fairyAt(i / 20)),
    3101,
    3,
    "#23242e",
  );
  // 夹在绳上的三张照片：晴天、山上的落日、一棵树
  const photos = [
    [0.12, -0.09, "#8fc6e8"],
    [0.3, 0.06, "#f0a982"],
    [0.5, -0.05, "#a9d4ee"],
  ];
  photos.forEach(([t, rot, sky], k) => {
    const [px, py] = fairyAt(t);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    shaded(
      ctx,
      () => rbox(ctx, -38, 2, 76, 92, 3, 3110 + k, 0.6),
      "#efe6d2",
      () => {
        ctx.fillStyle = "rgba(60,40,20,0.12)";
        ctx.fillRect(10, 2, 30, 92);
      },
      INK,
      3,
    );
    ctx.save();
    ctx.beginPath();
    ctx.rect(-30, 10, 60, 58);
    ctx.clip();
    ctx.fillStyle = sky;
    ctx.fillRect(-30, 10, 60, 58);
    if (k === 0) {
      oval(ctx, 12, 26, 9, 9, 3120, 0.3);
      paint(ctx, "#ffd84a", null);
      ctx.fillStyle = "#6fae5c";
      ctx.fillRect(-30, 54, 60, 14);
    } else if (k === 1) {
      oval(ctx, -4, 50, 13, 13, 3121, 0.3);
      paint(ctx, "#ffe08a", null);
      oval(ctx, 0, 76, 46, 18, 3122, 0.6);
      paint(ctx, "#5b4a6e", null);
    } else {
      ctx.fillStyle = "#7a5a3a";
      ctx.fillRect(-3, 40, 6, 28);
      oval(ctx, 0, 34, 18, 16, 3123, 0.8);
      paint(ctx, "#5f9a58", null);
    }
    ctx.restore();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(-30, 10, 60, 58);
    // 木夹子
    rbox(ctx, -5, -8, 10, 20, 2, 3125 + k, 0.3);
    paint(ctx, "#c9a36a", INK, 2);
    ctx.restore();
  });
  // 灯座和灯泡
  FAIRY_BULBS.forEach(([bx, by], i) => {
    ctx.fillStyle = "#23242e";
    ctx.fillRect(bx - 4, by - 19, 8, 9);
    oval(ctx, bx, by, 7, 10, 3130 + i, 0.3);
    paint(ctx, "#fff1cf", INK, 2);
  });
}

/**
 * 灯串发出的光，轻轻一明一暗。灯是光源，要在房间压暗之后再画。abs 是秒；blur 是景深虚掉的量（设计单位），
 * 超过 0.3 时每个灯再加一个光斑；a 是亮度，0 到 1。
 */
export function fairyGlow(ctx, abs, blur = 0, a = 1) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  FAIRY_BULBS.forEach(([bx, by], i) => {
    const tw = a * (0.82 + 0.18 * Math.sin(idle(abs) * 1.7 + i * 2.3));
    glow(ctx, bx, by, 30, "rgba(255,228,180,0.6)", tw);
    glow(ctx, bx, by, 95, "rgba(255,215,160,0.1)", tw);
    if (blur > 0.3) bokehDisc(ctx, bx, by, 9 + blur * 6, "255,228,182", 0.2 * tw);
  });
  ctx.restore();
}

/** 书桌和上面的课本、笔筒。y 是桌面上沿的高度，桌子从这里一直铺到画面底下。 */
export function desk(ctx, y) {
  // 桌面：板缝、木纹，上沿一道暖色的反光
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-40, y],
          [W + 40, y - 10],
          [W + 40, H + 40],
          [-40, H + 40],
        ],
        21,
        2,
      ),
    "#4a3322",
    () => {
      for (let i = 0; i < 5; i++)
        inkLine(
          ctx,
          [
            [-20, y + 60 + i * 110],
            [W * 0.5, y + 70 + i * 110 + jit(i, 4)],
            [W + 20, y + 54 + i * 110],
          ],
          22 + i,
          3,
          "#3a2618",
        );
      ctx.save();
      ctx.globalAlpha = 0.4;
      for (let i = 0; i < 16; i++) {
        const gy = y + 30 + hash(i * 4.1) * 560,
          gx = hash(i * 6.7) * W;
        inkLine(
          ctx,
          [
            [gx - 120, gy],
            [gx, gy - 6],
            [gx + 140, gy + 2],
          ],
          40 + i,
          2,
          "#5e4430",
        );
      }
      ctx.restore();
      inkLine(
        ctx,
        [
          [-40, y + 8],
          [W + 40, y - 2],
        ],
        27,
        6,
        "rgba(255,210,150,0.22)",
      );
    },
    INK,
    7,
  );
  // 左边摞着的课本
  const books = [
    [40, y + 120, 220, "#3f6fa0"],
    [52, y + 86, 196, "#c9a14a"],
    [36, y + 52, 214, "#b8534d"],
  ];
  for (const [bx, by, bw, col] of books) {
    shaded(
      ctx,
      () => rbox(ctx, bx, by - 34, bw, 34, 4, 50 + bx, 0.8),
      col,
      () => {
        ctx.fillStyle = "rgba(250,246,232,0.9)";
        ctx.fillRect(bx + bw - 22, by - 30, 18, 26);
      },
      INK,
      4,
    );
  }
  // 右边的笔筒
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [968, y + 12],
          [1040, y + 12],
          [1034, y + 104],
          [974, y + 104],
        ],
        60,
        0.8,
      ),
    "#6d8fb3",
    () => {
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      ctx.fillRect(968, y + 12, 18, 92);
    },
    INK,
    4,
  );
  for (const [px, ph, col] of [
    [984, 84, "#ffd84a"],
    [1004, 104, "#e46f78"],
    [1022, 76, "#7ee081"],
  ]) {
    rbox(ctx, px - 5, y + 14 - ph, 10, ph, 2, 61 + px, 0.4);
    paint(ctx, col, INK, 3);
  }
}
