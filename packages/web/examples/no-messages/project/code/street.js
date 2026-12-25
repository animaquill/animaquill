// 晚上的街：他回家走过的路，和低头看手机时背后虚掉的街灯。
import {
  bokehDisc,
  fillBg,
  glow,
  H,
  hash,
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

/** 夜空：慢慢闪的星星和一轮月亮，几乎不跟着走 */
function nightSky(ctx, abs, scroll) {
  fillBg(
    ctx,
    vgrad(ctx, 0, H, [
      [0, "#0b1030"],
      [0.5, "#1d2350"],
      [1, "#0b0d1c"],
    ]),
  );
  for (let i = 0; i < 26; i++) {
    const x = ((((hash(i * 1.7) * 1400 - scroll * 0.05) % 1400) + 1400) % 1400) - 160,
      y = 80 + hash(i * 2.9) * 520;
    ctx.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(idle(abs) * 1.1 + i));
    ctx.fillStyle = "#fff";
    ctx.fillRect(x, y, 3, 3);
  }
  ctx.globalAlpha = 1;
  const mx = 820 - scroll * 0.03;
  glow(ctx, mx, 300, 230, "rgba(255,244,200,0.3)");
  oval(ctx, mx, 300, 52, 52, 129, 1.2);
  paint(ctx, "#fff2c4", null);
}

/** 最远的一排楼，零星几扇窗亮着 */
function farSkyline(ctx, scroll) {
  const far = 1600;
  for (let i = -1; i < 7; i++) {
    const left = ((((i * 260 - scroll * 0.25) % far) + far) % far) - 260;
    const high = 420 + hash(i * 3 + 7) * 380;
    poly(
      ctx,
      [
        [left, 1150],
        [left, 1150 - high],
        [left + 220, 1150 - high],
        [left + 220, 1150],
      ],
      118 + i,
      1,
    );
    paint(ctx, "#151935", null);
    for (let k = 0; k < 6; k++)
      if (hash(i * 17 + k) > 0.55) {
        ctx.fillStyle = "rgba(255,214,140,0.45)";
        ctx.fillRect(left + 20 + (k % 3) * 64, 1150 - high + 40 + Math.floor(k / 3) * 90, 18, 22);
      }
  }
}

/** 近一点的居民楼：有的窗黑着，有的窗亮着、拉着窗帘，有的窗里有人在动 */
function flats(ctx, abs, scroll) {
  const span = 1400;
  for (let i = -1; i < 5; i++) {
    const left = ((((i * 380 - scroll * 0.6) % span) + span) % span) - 300;
    const high = 700 + hash(i + 40) * 300;
    shaded(
      ctx,
      () => rbox(ctx, left, 1150 - high, 330, high + 20, 4, 130 + i, 2),
      "#1a1d3b",
      () => {
        ctx.fillStyle = "rgba(255,255,255,0.04)";
        ctx.fillRect(left, 1150 - high, 40, high + 20);
      },
      INK,
      6,
    );
    rbox(ctx, left - 8, 1150 - high - 14, 346, 22, 3, 135 + i, 1);
    paint(ctx, "#232748", INK, 4);
    for (let floor = 0; floor < 5; floor++)
      for (let column = 0; column < 3; column++) {
        const x = left + 30 + column * 100,
          y = 1150 - high + 60 + floor * 130;
        const on = hash(i * 31 + floor * 7 + column) > 0.45;
        if (!on) {
          rbox(ctx, x, y, 70, 90, 3, 140 + floor * 3 + column, 1);
          paint(ctx, "#121430", INK, 3);
          continue;
        }
        glow(ctx, x + 35, y + 45, 90, "rgba(255,200,120,0.18)");
        rbox(ctx, x, y, 70, 90, 3, 140 + floor * 3 + column, 1);
        paint(ctx, "#ffd98a", INK, 4);
        inkLine(
          ctx,
          [
            [x + 35, y + 4],
            [x + 35, y + 86],
          ],
          160 + floor + column,
          2.4,
          "rgba(120,80,30,0.6)",
        );
        if (hash(i * 13 + floor + column * 5) > 0.6) {
          ctx.fillStyle = "#c48a3a";
          for (let k = 0; k < 2; k++) {
            ctx.beginPath();
            ctx.arc(
              x + 22 + k * 28,
              y + 52 + Math.sin(idle(abs) * 8 + k + floor) * 4,
              11,
              0,
              Math.PI * 2,
            );
            ctx.fill();
            ctx.fillRect(x + 12 + k * 28, y + 62, 20, 30);
          }
        } else {
          // 拉了一半的窗帘
          poly(
            ctx,
            [
              [x + 4, y + 4],
              [x + 30, y + 4],
              [x + 22, y + 86],
              [x + 4, y + 86],
            ],
            170 + floor + column,
            0.6,
          );
          paint(ctx, "rgba(220,130,90,0.55)", null);
        }
        if (hash(i * 7 + floor * 3 + column) > 0.82) {
          rbox(ctx, x + 12, y + 96, 46, 24, 3, 175 + floor + column, 0.6);
          paint(ctx, "#cfd3dc", INK, 3);
        }
      }
  }
}

/** 路灯都在哪里，从左到右 */
function lampsAt(scroll) {
  const lamps = [];
  for (let i = -1; i < 3; i++) lamps.push(((((i * 620 - scroll) % 1240) + 1240) % 1240) - 100);
  return lamps.toSorted((a, b) => a - b);
}

/** 路灯、灯照下来的一片光，灯杆之间垂着的电线 */
function streetLamps(ctx, lamps) {
  for (let k = 0; k < lamps.length - 1; k++) {
    const a = lamps[k],
      b = lamps[k + 1];
    if (b - a > 700) continue;
    inkLine(
      ctx,
      [
        [a, 790],
        [(a + b) / 2, 860],
        [b, 790],
      ],
      180 + k,
      2.4,
      "#05060f",
    );
    inkLine(
      ctx,
      [
        [a, 815],
        [(a + b) / 2, 890],
        [b, 815],
      ],
      184 + k,
      2,
      "#05060f",
    );
  }
  for (const [i, lx] of lamps.entries()) {
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = "#ffd98a";
    ctx.beginPath();
    ctx.moveTo(lx + 50, 760);
    ctx.lineTo(lx - 120, 1460);
    ctx.lineTo(lx + 260, 1460);
    ctx.lineTo(lx + 90, 760);
    ctx.fill();
    ctx.restore();
    inkLine(
      ctx,
      [
        [lx, 1460],
        [lx, 760],
        [lx + 60, 740],
      ],
      150 + i,
      10,
      "#2a2d44",
    );
    glow(ctx, lx + 70, 760, 300, "rgba(255,210,130,0.35)");
    oval(ctx, lx + 70, 754, 30, 16, 151 + i, 1);
    paint(ctx, "#ffe6a8", INK, 4);
  }
}

/** 人行道的砖缝，路灯落在上面的一摊摊光 */
function pavement(ctx, lamps, scroll) {
  shaded(
    ctx,
    () =>
      poly(
        ctx,
        [
          [-60, 1150],
          [W + 60, 1140],
          [W + 60, 1330],
          [-60, 1336],
        ],
        160,
        2,
      ),
    "#2b2c44",
    () => {
      const off = ((-scroll % 120) + 120) % 120;
      for (let x = -120 + off; x < W + 120; x += 120)
        inkLine(
          ctx,
          [
            [x, 1150],
            [x - 40, 1330],
          ],
          190 + Math.round(x),
          2,
          "rgba(0,0,0,0.35)",
        );
      inkLine(
        ctx,
        [
          [-60, 1236],
          [W + 60, 1230],
        ],
        197,
        2,
        "rgba(0,0,0,0.3)",
      );
    },
    INK,
    5,
  );
  for (const lx of lamps) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = "rgba(255,210,130,0.14)";
    ctx.beginPath();
    ctx.ellipse(lx + 70, 1250, 210, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** 路沿和马路，路上一段段的白线 */
function road(ctx, scroll) {
  poly(
    ctx,
    [
      [-60, 1330],
      [W + 60, 1326],
      [W + 60, 1356],
      [-60, 1360],
    ],
    198,
    1.5,
  );
  paint(ctx, "#4a4b66", INK, 5);
  poly(
    ctx,
    [
      [-60, 1356],
      [W + 60, 1352],
      [W + 60, H + 60],
      [-60, H + 60],
    ],
    199,
    2,
  );
  paint(ctx, "#1c1d30", INK, 6);
  for (let i = -1; i < 6; i++) {
    const dx = ((((i * 260 - scroll) % 1560) + 1560) % 1560) - 260;
    rbox(ctx, dx, 1560, 140, 18, 6, 161 + i, 1);
    paint(ctx, "#4a4b66", null);
  }
}

/** 晚上的街。scroll 是他走了多远：远的楼移得慢，近的路灯移得快。 */
export function street(ctx, abs, scroll) {
  const lamps = lampsAt(scroll);
  nightSky(ctx, abs, scroll);
  farSkyline(ctx, scroll);
  flats(ctx, abs, scroll);
  streetLamps(ctx, lamps);
  pavement(ctx, lamps, scroll);
  road(ctx, scroll);
}

/**
 * 他停下来看手机时，背后虚掉的街：右上方头顶的一盏路灯，左边越来越远的几盏，右下方店铺橱窗的冷光。
 * drift 是跟着镜头横移多少。颜色已经是夜里的冷色，画在 grade 外面。
 */
export function streetBokeh(ctx, abs, drift = 0) {
  fillBg(
    ctx,
    vgrad(ctx, 0, H, [
      [0, "#0c1028"],
      [0.55, "#0d1023"],
      [1, "#06070e"],
    ]),
  );
  const dx = drift * 0.6;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, 880 + dx, 150, 760, "rgba(200,210,240,0.15)");
  bokehDisc(ctx, 890 + dx, 170, 240, "236,236,232", 0.3);
  const lamps = [
    [150, 380, 130, 0.24],
    [320, 560, 84, 0.2],
    [440, 660, 58, 0.17],
    [520, 720, 40, 0.14],
    [70, 1060, 150, 0.12],
  ];
  for (const [x, y, r, a] of lamps)
    bokehDisc(ctx, x + dx + Math.sin(idle(abs) * 0.4 + x) * 6, y, r, "232,232,228", a);
  glow(ctx, 1000 + dx, 1520, 560, "rgba(140,170,255,0.13)");
  for (let i = 0; i < 6; i++) {
    const x = 720 + hash(i * 2.9) * 380 + dx,
      y = 1250 + hash(i * 6.1) * 520;
    bokehDisc(
      ctx,
      x,
      y,
      30 + hash(i * 3.7) * 50,
      i % 2 ? "150,175,255" : "220,230,255",
      0.07 + 0.06 * hash(i * 8.3),
    );
  }
  ctx.restore();
}
