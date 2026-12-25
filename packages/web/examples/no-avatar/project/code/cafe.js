// 咖啡馆：下着雨的窗、墙上的招牌、书架、吊灯。她和男朋友的合照就在这里拍的。
import {
  blob,
  fillBg,
  fit,
  glow,
  hash,
  inkLine,
  motes,
  oval,
  paint,
  rbox,
  text,
  vgrad,
} from "./draw.js";
import { FONT, penFont } from "./look.js";

/** 咖啡馆的名字，写在墙上的招牌上 */
const CAFE = "转角";

/** 招牌上名字下面的一行小字 */
const CAFE_SUB = "COFFEE";

/** 画咖啡馆，按 1080 × 1920 画。t 是第几秒：窗上的雨和灯下的灰尘跟着它动 */
export function cafeBack(ctx, t) {
  fillBg(
    ctx,
    vgrad(ctx, 0, 1920, [
      [0, "#172e35"],
      [0.52, "#2b4441"],
      [1, "#111f28"],
    ]),
  );
  ctx.fillStyle = "#213e40";
  ctx.fillRect(0, 90, 1080, 840);
  // 窗户，外面是下着雨的街
  rbox(ctx, 52, 168, 564, 689, 90, 7300, 0.7);
  paint(ctx, "#12252f", "#102128", 18);
  ctx.save();
  rbox(ctx, 67, 181, 534, 660, 80, 7301, 0.2);
  ctx.clip();
  ctx.fillStyle = vgrad(ctx, 180, 840, [
    [0, "#162736"],
    [0.58, "#385465"],
    [1, "#222e39"],
  ]);
  ctx.fillRect(65, 178, 540, 665);
  for (let i = 0; i < 10; i++) {
    const x = 70 + i * 60,
      h = 160 + hash(i + 20) * 250;
    ctx.fillStyle = i % 2 ? "#253644" : "#202e40";
    ctx.fillRect(x, 780 - h, 54, h);
    for (let j = 0; j < 4; j++)
      if (hash(i * 9 + j) > 0.35) {
        ctx.fillStyle = "rgba(255,204,136,.45)";
        ctx.fillRect(x + 11, 800 - h + j * 41, 8, 18);
      }
  }
  glow(ctx, 144, 495, 170, "rgba(227,178,108,.22)");
  for (let i = 0; i < 50; i++) {
    const x = 78 + hash(i + 80) * 510,
      y = 190 + ((hash(i + 6) * 610 + t * (8 + hash(i) * 14)) % 610);
    inkLine(
      ctx,
      [
        [x, y],
        [x - 3, y + 16 + hash(i + 4) * 28],
      ],
      7400 + i,
      1.4,
      "rgba(169,208,223,.22)",
      0.2,
    );
  }
  ctx.fillStyle = "rgba(217,173,101,.08)";
  ctx.fillRect(410, 181, 75, 660);
  ctx.restore();
  inkLine(
    ctx,
    [
      [332, 181],
      [332, 838],
    ],
    7330,
    12,
    "#1a3038",
    0.4,
  );
  inkLine(
    ctx,
    [
      [65, 548],
      [602, 548],
    ],
    7331,
    10,
    "#1a3038",
    0.4,
  );
  inkLine(
    ctx,
    [
      [44, 859],
      [629, 859],
    ],
    7332,
    20,
    "#bb9364",
    0.6,
  );
  // 右边的砖墙、招牌、书架
  ctx.fillStyle = "#805848";
  ctx.fillRect(685, 80, 355, 840);
  rbox(ctx, 750, 208, 209, 290, 9, 7333, 0.5);
  paint(ctx, "#d3c096", "#2b393a", 12);
  text(ctx, CAFE, 854, 301, {
    size: fit(ctx, CAFE, 59, 180, penFont(CAFE)),
    font: penFont(CAFE),
    fill: "#4f6556",
  });
  text(ctx, CAFE_SUB, 854, 374, {
    size: fit(ctx, CAFE_SUB, 24, 180, FONT.en),
    font: FONT.en,
    fill: "#765641",
  });
  inkLine(
    ctx,
    [
      [731, 579],
      [998, 579],
    ],
    7334,
    15,
    "#352f2c",
  );
  for (let i = 0; i < 5; i++) {
    rbox(ctx, 749 + i * 40, 520 - (i % 2) * 23, 28, 55 + (i % 2) * 23, 7, 7350 + i, 0.4);
    paint(ctx, ["#537970", "#c1a887", "#c78565", "#9c9990", "#716844"][i], "#303a34", 2);
  }
  // 墙裙和地板
  ctx.fillStyle = "#24453f";
  ctx.fillRect(0, 916, 1080, 1004);
  inkLine(
    ctx,
    [
      [0, 918],
      [1080, 918],
    ],
    7335,
    17,
    "#aa7953",
  );
  for (let i = 0; i < 9; i++)
    inkLine(
      ctx,
      [
        [i * 150 - 80, 930],
        [i * 150 - 140, 1300],
      ],
      7360 + i,
      4,
      "#193a38",
      0.4,
    );
  ctx.fillStyle = vgrad(ctx, 1250, 1920, [
    [0, "#34483e"],
    [1, "#15212a"],
  ]);
  ctx.fillRect(0, 1250, 1080, 670);
  for (let i = -4; i < 8; i++)
    inkLine(
      ctx,
      [
        [540 + i * 96, 1250],
        [540 + i * 300, 1960],
      ],
      7370 + i,
      2,
      "rgba(187,149,100,.16)",
      0.2,
    );
  for (let i = 0; i < 6; i++)
    inkLine(
      ctx,
      [
        [0, 1300 + i * i * 22],
        [1080, 1300 + i * i * 22],
      ],
      7380 + i,
      2,
      "rgba(187,149,100,.12)",
      0.2,
    );
  // 黄铜吊灯，屋里的光从它来
  inkLine(
    ctx,
    [
      [782, -30],
      [782, 303],
    ],
    7336,
    4,
    "#24272c",
    0.4,
  );
  blob(
    ctx,
    [
      [686, 348],
      [722, 303],
      [840, 303],
      [879, 348],
      [866, 377],
      [695, 377],
    ],
    7337,
    0.8,
  );
  paint(ctx, "#c3965b", "#3b352c", 5);
  oval(ctx, 781, 371, 91, 18, 7338, 0.4);
  paint(ctx, "#ffdfa1", null);
  glow(ctx, 780, 399, 290, "rgba(255,205,125,.23)");
  glow(ctx, 637, 807, 500, "rgba(248,179,96,.12)");
  motes(ctx, t, 742, 585, 170, 236, 17, 7730, "255,218,162", 0.45, 1.7);
}
