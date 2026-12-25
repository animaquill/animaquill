// 学校：阳光里的灰尘、走廊、教室、课桌。要改学校的布景和上午的光，来这里。
import {
  fillBg,
  fit,
  glow,
  H,
  hash,
  inkLine,
  jit,
  lightShaft,
  oval,
  paint,
  poly,
  rbox,
  rr,
  shaded,
  text,
  vgrad,
  W,
} from "./draw.js";
import { paneLight, shadeAround } from "./light.js";
import { FONT, INK } from "./look.js";
import { CLASS, ON_BOARD } from "./story.js";
import { idle } from "./timing.js";

/** 光柱里慢慢往下落的灰尘。(x0, y0) 是范围的左上角，w、h 是宽和高，越往下越偏右；n 是粒数。abs 是秒。 */
export function dust(ctx, abs, x0, y0, w, h, seed, n = 12) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let k = 0; k < n; k++) {
    const u = hash(seed + k * 3.3),
      v = (hash(seed + k * 7.1) + idle(abs) * (0.03 + hash(seed + k) * 0.03)) % 1;
    const px = x0 + u * w + v * h * 0.15 + Math.sin(idle(abs) * 0.7 + k) * 6,
      py = y0 + v * h;
    ctx.globalAlpha = Math.sin(v * Math.PI) * 0.7;
    ctx.fillStyle = "#fffbe8";
    ctx.beginPath();
    ctx.arc(px, py, 2 + hash(seed + k * 5) * 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 上午的走廊：两扇窗、中间的教室门和班牌、地上的阳光。按整幅设计坐标画，abs 是秒，只有灰尘跟着它动。 */
export function corridor(ctx, abs = 0) {
  // 米色的墙，顶上两根亮着的灯管
  fillBg(
    ctx,
    vgrad(ctx, 0, 1100, [
      [0, "#efe4c8"],
      [1, "#e2d3b0"],
    ]),
  );
  ctx.fillStyle = "#f6efdc";
  ctx.fillRect(-60, -60, W + 120, 250);
  inkLine(
    ctx,
    [
      [-40, 188],
      [W + 40, 182],
    ],
    57,
    5,
  );
  for (const lx of [200, 760]) {
    glow(ctx, lx, 140, 260, "rgba(255,255,240,0.5)");
    rr(ctx, lx - 120, 120, 240, 26, 12);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  // 两扇窗外是操场的树和对面的楼，教室门在两扇窗中间
  for (const x of [40, 700]) {
    const y = 330,
      w = 300,
      h = 380;
    ctx.save();
    rbox(ctx, x, y, w, h, 6, 60 + x, 2);
    ctx.clip();
    ctx.fillStyle = vgrad(ctx, y, y + h, [
      [0, "#a9dcf2"],
      [1, "#e9f6ee"],
    ]);
    ctx.fillRect(x - 10, y - 10, w + 20, h + 20);
    rbox(ctx, x + 30, y + 190, 150, 200, 4, 61 + x, 1);
    paint(ctx, "#d9cdb4", null);
    for (let r = 0; r < 3; r++) {
      ctx.fillStyle = "rgba(120,140,160,0.45)";
      ctx.fillRect(x + 48, y + 214 + r * 46, 30, 22);
      ctx.fillRect(x + 110, y + 214 + r * 46, 30, 22);
    }
    for (let k = 0; k < 3; k++) {
      oval(ctx, x + 60 + k * 90, y + h - 60 - (k % 2) * 40, 80, 70, 62 + x + k, 3);
      paint(ctx, k % 2 ? "#7fb36a" : "#6aa05a", "#4f7d45", 4);
    }
    ctx.restore();
    rbox(ctx, x, y, w, h, 6, 60 + x, 2);
    paint(ctx, null, INK, 7);
    inkLine(
      ctx,
      [
        [x + w / 2, y],
        [x + w / 2, y + h],
      ],
      63 + x,
      6,
      "#8a7f6a",
    );
    inkLine(
      ctx,
      [
        [x, y + h / 2],
        [x + w, y + h / 2],
      ],
      66 + x,
      6,
      "#8a7f6a",
    );
    rbox(ctx, x - 16, y + h - 4, w + 32, 24, 4, 67 + x, 1);
    paint(ctx, "#d8c9a6", INK, 5);
    // 外面的上午很亮：玻璃发光，漫到窗框周围的墙上
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    glow(ctx, x + w / 2, y + h * 0.45, 330, "rgba(255,248,225,0.2)");
    ctx.restore();
  }
  shaded(
    ctx,
    () => rbox(ctx, 400, 360, 240, 720, 6, 68, 1.5),
    "#b9895a",
    () => {
      rbox(ctx, 440, 420, 160, 180, 4, 69, 1);
      paint(ctx, "rgba(190,225,240,0.9)", INK, 4);
      ctx.fillStyle = "rgba(0,0,0,0.1)";
      ctx.fillRect(560, 360, 80, 720);
      inkLine(
        ctx,
        [
          [430, 660],
          [610, 660],
        ],
        74,
        2.4,
        "rgba(0,0,0,0.25)",
      );
    },
    INK,
    6,
  );
  oval(ctx, 610, 760, 12, 12, 70, 0.6);
  paint(ctx, "#e8d39a", INK, 3);
  rr(ctx, 440, 300, 160, 46, 8);
  ctx.fillStyle = "#2f5b8a";
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();
  text(ctx, CLASS, 520, 324, {
    size: fit(ctx, CLASS, 28, 144, FONT.ui, 700),
    font: FONT.ui,
    weight: 700,
    fill: "#fff",
  });
  // 绿色的墙裙
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-40, 900],
          [W + 40, 896],
          [W + 40, 1120],
          [-40, 1124],
        ],
        71,
        1.5,
      ),
    "#7e9f88",
    () => {
      inkLine(
        ctx,
        [
          [-40, 910],
          [W + 40, 906],
        ],
        72,
        4,
        "rgba(255,255,255,0.35)",
      );
    },
    INK,
    5,
  );
  // 打过蜡的地面，地砖线按透视画
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-40, 1120],
          [W + 40, 1110],
          [W + 40, H + 40],
          [-40, H + 40],
        ],
        73,
        2,
      ),
    "#c4a57a",
    () => {
      for (let i = -6; i <= 6; i++)
        inkLine(
          ctx,
          [
            [540 + i * 60, 1120],
            [540 + i * 330, H + 40],
          ],
          75 + i,
          2.6,
          "#a8885e",
        );
      for (let r = 1; r < 6; r++) {
        const yy = 1120 + Math.pow(r / 5, 1.6) * 800;
        inkLine(
          ctx,
          [
            [-40, yy],
            [W + 40, yy - 4],
          ],
          90 + r,
          2.4,
          "#a8885e",
        );
      }
      // 地面淡淡地映出亮着的窗
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const x of [40, 700]) {
        ctx.fillStyle = vgrad(ctx, 1122, 1330, [
          [0, "rgba(225,240,255,0.16)"],
          [1, "rgba(225,240,255,0)"],
        ]);
        ctx.fillRect(x + 8, 1122, 284, 210);
      }
      ctx.restore();
    },
    INK,
    6,
  );
  // 窗户投在地上的阳光，分成四格，格子之间是窗棂的影子
  for (const x of [40, 700])
    paneLight(
      ctx,
      [
        [x + 70, 1134],
        [x + 310, 1134],
        [x + 450, 1440],
        [x + 140, 1440],
      ],
      "255,232,180",
      0.24,
      5,
      "panes",
    );
  // 空中柔和的光柱
  for (const x of [40, 700])
    lightShaft(
      ctx,
      [
        [x + 10, 345],
        [x + 290, 345],
        [x + 440, 1132],
        [x + 70, 1132],
      ],
      x + 150,
      345,
      x + 330,
      1500,
      "255,238,200",
      0.16,
      22,
      "shaft",
    );
  // 墙和地交界处的暗角
  ctx.fillStyle = vgrad(ctx, 1110, 1190, [
    [0, "rgba(60,40,20,0.18)"],
    [1, "rgba(60,40,20,0)"],
  ]);
  ctx.fillRect(-60, 1110, W + 120, 80);
  // 离窗远的地方压暗，看得出光是从哪里来的
  shadeAround(
    ctx,
    "58,38,24",
    0.24,
    [
      [190, 540, 560],
      [850, 540, 560],
      [330, 1300, 460],
      [990, 1300, 460],
    ],
    "shade",
  );
  dust(ctx, abs, 60, 360, 300, 740, 300);
  dust(ctx, abs, 720, 360, 300, 740, 700);
}

/** 上午的教室：钟、黑板、地面和从左边照进来的阳光，不含课桌。abs 是秒。 */
export function classroom(ctx, abs = 0) {
  fillBg(
    ctx,
    vgrad(ctx, 0, 1100, [
      [0, "#ece0c3"],
      [1, "#ddcfae"],
    ]),
  );
  // 黑板上方的钟
  oval(ctx, 940, 222, 50, 50, 78, 1);
  paint(ctx, "#fbf7ee", INK, 5);
  inkLine(
    ctx,
    [
      [940, 222],
      [940, 190],
    ],
    77,
    4,
  );
  inkLine(
    ctx,
    [
      [940, 222],
      [964, 232],
    ],
    76,
    4,
  );
  // 黑板：木框、擦花的板面、粉笔字和受力图，下面的槽里有粉笔和板擦
  rbox(ctx, 74, 284, 932, 452, 10, 75, 1.5);
  paint(ctx, "#8a6a44", INK, 7);
  shaded(
    ctx,
    () => rbox(ctx, 90, 300, 900, 420, 8, 80, 2),
    "#2f4a3c",
    () => {
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      for (let i = 0; i < 6; i++) {
        oval(
          ctx,
          160 + hash(i * 2.2) * 760,
          340 + hash(i * 3.3) * 330,
          90,
          30,
          100 + i,
          3,
          hash(i) * 0.6,
        );
        ctx.fill();
      }
    },
    INK,
    6,
  );
  ctx.save();
  ctx.globalAlpha = 0.75;
  inkLine(
    ctx,
    [
      [150, 380],
      [420, 372],
    ],
    81,
    5,
    "#e8efe8",
  );
  inkLine(
    ctx,
    [
      [150, 450],
      [600, 446],
    ],
    82,
    5,
    "#e8efe8",
  );
  inkLine(
    ctx,
    [
      [150, 520],
      [330, 516],
    ],
    83,
    5,
    "#e8efe8",
  );
  poly(
    ctx,
    [
      [660, 650],
      [940, 650],
      [940, 480],
    ],
    86,
    1,
  );
  paint(ctx, null, "#e8efe8", 4);
  poly(
    ctx,
    [
      [790, 562],
      [836, 534],
      [856, 570],
      [810, 598],
    ],
    87,
    0.8,
  );
  paint(ctx, null, "#e8efe8", 4);
  text(ctx, ON_BOARD, 790, 420, {
    size: fit(ctx, ON_BOARD, 46, 280, FONT.en),
    font: FONT.en,
    fill: "#e8efe8",
  });
  ctx.restore();
  rbox(ctx, 120, 722, 840, 20, 4, 88, 1);
  paint(ctx, "#8a6a44", INK, 4);
  for (const [x, col] of [
    [300, "#ffffff"],
    [334, "#ffd84a"],
    [368, "#ff9cc3"],
  ]) {
    rbox(ctx, x, 710, 24, 12, 3, 89 + x, 0.4);
    paint(ctx, col, INK, 2);
  }
  rbox(ctx, 760, 702, 92, 24, 4, 92, 0.6);
  paint(ctx, "#4b5b7a", INK, 3);
  // 地面
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-40, 1080],
          [W + 40, 1070],
          [W + 40, H + 40],
          [-40, H + 40],
        ],
        84,
        2,
      ),
    "#b99a6c",
    () => {
      for (let i = -6; i <= 6; i++)
        inkLine(
          ctx,
          [
            [540 + i * 70, 1080],
            [540 + i * 300, H + 40],
          ],
          93 + i,
          2.4,
          "#a5865a",
        );
    },
    INK,
    6,
  );
  // 上午的太阳从左边窗户进来：一道宽而软的光斜穿教室，地上是窗格，右边在暗处
  lightShaft(
    ctx,
    [
      [-80, 100],
      [230, 100],
      [480, 1090],
      [-80, 1090],
    ],
    60,
    100,
    330,
    1400,
    "255,236,190",
    0.2,
    26,
    "shaft",
  );
  paneLight(
    ctx,
    [
      [-60, 1092],
      [250, 1092],
      [470, 1520],
      [-60, 1520],
    ],
    "255,232,180",
    0.22,
    6,
    "panes",
  );
  shadeAround(
    ctx,
    "58,38,24",
    0.22,
    [
      [40, 520, 720],
      [120, 1300, 560],
    ],
    "shade",
  );
  dust(ctx, abs, 0, 160, 420, 900, 400, 14);
}

/** 一张课桌，桌上摊着课本和铅笔。x 是桌子中线，y 是桌面上沿，w 是桌面宽。 */
export function schoolDesk(ctx, x, y, w) {
  shaded(
    ctx,
    () => rbox(ctx, x - w / 2, y, w, 70, 6, 85, 1.5),
    "#d79a55",
    () => {
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.fillRect(x - w / 2, y, w, 12);
      ctx.save();
      ctx.globalAlpha = 0.35;
      for (let i = 0; i < 5; i++)
        inkLine(
          ctx,
          [
            [x - w / 2 + 20, y + 22 + i * 9],
            [x, y + 20 + i * 9 + jit(i, 2)],
            [x + w / 2 - 20, y + 24 + i * 9],
          ],
          140 + i,
          2,
          "#a8743c",
        );
      ctx.restore();
    },
    INK,
    6,
  );
  shaded(
    ctx,
    () => rbox(ctx, x - w / 2 + 20, y + 70, w - 40, 260, 4, 86, 1.5),
    "#9c6b3a",
    () => {
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      ctx.fillRect(x - w / 2 + 20, y + 70, w - 40, 30);
    },
    INK,
    6,
  );
  // 摊开的课本和一支铅笔
  ctx.save();
  ctx.translate(x - w * 0.22, y + 18);
  ctx.rotate(-0.04);
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [0, -14],
        [side * 92, -20],
        [side * 96, 26],
        [0, 30],
      ],
      145 + side,
      0.6,
    );
    paint(ctx, "#fbf7ee", INK, 3.5);
    for (let k = 0; k < 3; k++)
      inkLine(
        ctx,
        [
          [side * 14, -4 + k * 10],
          [side * 80, -8 + k * 10],
        ],
        147 + side * 3 + k,
        1.6,
        "rgba(0,0,0,0.3)",
      );
  }
  ctx.restore();
  ctx.save();
  ctx.translate(x + w * 0.24, y + 34);
  ctx.rotate(0.3);
  rbox(ctx, -60, -6, 120, 12, 3, 150, 0.4);
  paint(ctx, "#ffd84a", INK, 3);
  ctx.restore();
}
