// 晚上他家楼下的单元门，派对就在这里。
import {
  curve,
  fillBg,
  glow,
  H,
  inkLine,
  oval,
  paint,
  poly,
  rbox,
  shaded,
  vgrad,
  W,
} from "./draw.js";
import { INK } from "./look.js";
import { idle } from "./timing.js";

/** 彩灯的几种颜色 */
const BULBS = ["#ffd84a", "#ff7fb0", "#7ee0ff", "#b6ff8a"];

/** 挂在门上头的一串彩灯：一根垂下来的电线，灯泡轮流一明一暗 */
function fairyLights(ctx, abs) {
  const wire = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14;
    wire.push([-60 + u * (W + 120), 250 + Math.sin(u * Math.PI) * 90]);
  }
  curve(ctx, wire, 820, 1);
  paint(ctx, null, "#111", 2.5);
  for (let i = 1; i < 14; i++) {
    const [bx, by] = wire[i];
    const color = BULBS[i % 4];
    glow(ctx, bx, by + 12, 46, color, 0.5 + 0.5 * Math.sin(idle(abs) * 3 + i));
    oval(ctx, bx, by + 12, 9, 12, 821 + i, 0.4);
    paint(ctx, color, INK, 2.5);
  }
}

/**
 * 单元门和门前的地：贴砖的外墙、几扇窗、亮着暖光的门、门边的壁灯和门铃、门上的一串彩灯。
 * lights 是场景里能拖的彩灯（actor），不给也照样画。画的时候虚一点，站在前面的人才清楚。
 */
export function buildingEntrance(ctx, abs, lights) {
  fillBg(
    ctx,
    vgrad(ctx, 0, H, [
      [0, "#171c3c"],
      [1, "#0d1024"],
    ]),
  );
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-120, -200],
          [W + 120, -200],
          [W + 120, 1300],
          [-120, 1300],
        ],
        801,
        1,
      ),
    "#2a2f52",
    () => {
      ctx.strokeStyle = "rgba(0,0,0,0.22)";
      ctx.lineWidth = 2;
      let row = 0;
      for (let y = -180; y < 1300; y += 46, row++) {
        ctx.beginPath();
        ctx.moveTo(-120, y);
        ctx.lineTo(W + 120, y);
        ctx.stroke();
        for (let x = (row % 2) * 60 - 120; x < W + 120; x += 120) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + 46);
          ctx.stroke();
        }
      }
      // 楼上的四扇窗，两扇亮着
      for (const [x, y, lit] of [
        [60, 60, 1],
        [860, 40, 0],
        [80, -180, 0],
        [880, -200, 1],
      ]) {
        if (lit) glow(ctx, x + 70, y + 80, 160, "rgba(255,200,120,0.3)");
        rbox(ctx, x, y, 140, 170, 4, 802 + x + y, 1);
        paint(ctx, lit ? "#ffd98a" : "#151933", INK, 4);
        inkLine(
          ctx,
          [
            [x + 70, y + 4],
            [x + 70, y + 166],
          ],
          806 + x,
          3,
          "rgba(80,60,40,0.5)",
        );
      }
    },
    INK,
    6,
  );
  // 楼门，里面亮着暖光
  glow(ctx, 540, 780, 700, "rgba(255,200,120,0.5)");
  shaded(
    ctx,
    () => rbox(ctx, 350, 430, 380, 660, 14, 810, 1.5),
    "#ffe2a8",
    () => {
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(350, 430, 380, 120);
      ctx.fillStyle = "rgba(200,140,60,0.25)";
      ctx.fillRect(350, 900, 380, 200);
      inkLine(
        ctx,
        [
          [540, 430],
          [540, 1090],
        ],
        811,
        5,
        "rgba(120,80,30,0.7)",
      );
    },
    INK,
    8,
  );
  // 门上的雨檐、右边的壁灯、左边的门铃
  rbox(ctx, 300, 380, 480, 46, 8, 812, 1);
  paint(ctx, "#3a3f62", INK, 5);
  glow(ctx, 830, 560, 160, "rgba(255,220,150,0.6)");
  rbox(ctx, 808, 530, 44, 60, 10, 813, 0.8);
  paint(ctx, "#ffe6a8", INK, 4);
  rbox(ctx, 270, 620, 50, 110, 6, 814, 0.6);
  paint(ctx, "#8a8fa8", INK, 3.5);
  for (let k = 0; k < 4; k++) {
    oval(ctx, 295, 645 + k * 22, 6, 6, 815 + k, 0.3);
    paint(ctx, "#d9dde8", null);
  }
  // 平时灯在地面后面画；拖到地上了，就画在地面前面
  const hang = () =>
    lights
      ? lights(ctx, [540, 295], [1200, 150], (c) => fairyLights(c, abs))
      : fairyLights(ctx, abs);
  const lowered = lights?.moved();
  if (!lowered) hang();
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-120, 1300],
          [W + 120, 1290],
          [W + 120, H + 120],
          [-120, H + 120],
        ],
        840,
        1.5,
      ),
    "#34385a",
    () => {
      for (let x = -120; x < W + 120; x += 130)
        inkLine(
          ctx,
          [
            [x, 1300],
            [x - 50, H + 100],
          ],
          841 + x,
          2,
          "rgba(0,0,0,0.3)",
        );
      inkLine(
        ctx,
        [
          [-120, 1460],
          [W + 120, 1452],
        ],
        850,
        2,
        "rgba(0,0,0,0.3)",
      );
    },
    INK,
    5,
  );
  if (lowered) hang();
}
