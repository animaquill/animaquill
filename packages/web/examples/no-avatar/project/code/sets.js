// 几个场景都能用的两样布景：隔着窗格落下来的光和木头桌面。要改窗光的样子或桌子时来这里。
import { blurred, H, hash, inkLine, jit, poly, shaded, W } from "./draw.js";
import { INK } from "./look.js";

/**
 * 透过窗格落在地板或桌上的月光、阳光。q 是光斑的四个角（左上、右上、右下、左下），按窗棂分成 2×2 四块；
 * rgb 写成 "r,g,b"，a 是浓度，soft 是边缘虚多少；按发光叠加。
 */
export function paneLight(ctx, q, rgb, a, soft = 5, key = "panes") {
  if (a <= 0.005) return;
  blurred(
    ctx,
    soft,
    (c) => {
      const at = (u, v) => [
        (1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]),
        (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1]),
      ];
      c.fillStyle = `rgba(${rgb},${a.toFixed(3)})`;
      for (const [u0, u1] of [
        [0, 0.47],
        [0.53, 1],
      ])
        for (const [v0, v1] of [
          [0, 0.46],
          [0.54, 1],
        ]) {
          const p = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
          c.beginPath();
          p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
          c.closePath();
          c.fill();
        }
    },
    key,
    1,
    "lighter",
  );
}

// ---------------------------------------------------------------- 桌面
/** 铺到画面底部的木桌面，y 是桌子后沿的高度。o.wood 换木头颜色；o.detailed 再加一层明暗和细木纹。 */
export function desk(ctx, y, o = {}) {
  // 桌板的缝、木纹，前沿一道暖色高光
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
    o.wood ?? "#4a3322",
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
  if (o.detailed) {
    const light = ctx.createLinearGradient(0, y, W, H);
    light.addColorStop(0, "rgba(246,190,111,.16)");
    light.addColorStop(0.55, "rgba(40,56,67,.025)");
    light.addColorStop(1, "rgba(21,38,52,.24)");
    ctx.save();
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
    );
    ctx.clip();
    ctx.fillStyle = light;
    ctx.fillRect(-40, y - 10, W + 80, H - y + 60);
    for (let i = 0; i < 65; i++) {
      const gx = hash(i * 7.7) * W,
        gy = y + 18 + hash(i * 3.1) * (H - y),
        len = 30 + hash(i * 1.7) * 240;
      inkLine(
        ctx,
        [
          [gx, gy],
          [gx + len * 0.42, gy - 3],
          [gx + len, gy + 1],
        ],
        61000 + i,
        0.8,
        i % 3 ? "rgba(20,32,34,.11)" : "rgba(216,181,130,.13)",
        0.15,
      );
    }
    ctx.restore();
  }
  return;
}
