// 天台上的夕阳：逆光、眩光、集中线，还有两个人身后的背景。
import {
  blurred,
  bokehDisc,
  camera,
  figureMask,
  glow,
  H,
  hash,
  onFigure,
  rimLight,
  W,
} from "./draw.js";
import { roofLight, roofReverse, rooftop } from "./roof.js";

/** 逆光的人：朝镜头的一面暗一点，边上一圈金光。draw 画的就是这个人；rim 是金光多亮，shade 是暗多少，都是 0 到 1。 */
export function backlit(ctx, draw, key, rim = 0.7, shade = 0.26) {
  const m = figureMask(ctx, draw, key);
  onFigure(ctx, m, (c) => {
    c.fillStyle = `rgba(70,36,56,${shade})`;
    c.fillRect(-500, -500, W + 1000, H + 1000);
  });
  rimLight(ctx, m, 0.5, -1, 6, "rgb(255,216,150)", rim, "lighter", 6);
  rimLight(ctx, m, 1, -0.1, 5, "rgb(255,200,140)", rim * 0.8, "lighter", 6);
}

/** 太阳在 x, y，镜头里的眩光：一团光，加上连成一线的几个光斑。a 是多亮。 */
export function sunFlare(ctx, x, y, a = 1) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, x, y, 320, `rgba(255,210,150,${(0.35 * a).toFixed(3)})`);
  for (const [k, r, al] of [
    [0.35, 42, 0.1],
    [0.6, 26, 0.09],
    [0.9, 64, 0.07],
  ]) {
    bokehDisc(ctx, x + (540 - x) * k * 2, y + (900 - y) * k * 2, r, "255,220,170", al * a);
  }
  ctx.restore();
}

/** 从画面外指向 cx, cy 的集中线，停在离它 rIn 远的地方，一闪一闪。k 是深浅，0 到 1。 */
export function focusLines(ctx, cx, cy, rIn, k, abs, color = "rgba(58,32,46,0.5)") {
  if (k <= 0) return;
  const fr = Math.floor(abs * 24);
  ctx.save();
  ctx.globalAlpha = k;
  ctx.fillStyle = color;
  for (let i = 0; i < 84; i++) {
    const a = (i / 84) * Math.PI * 2 + (hash(9330 + i + fr * 13) - 0.5) * 0.05;
    const r0 = rIn * (1 + hash(9331 + i * 7 + fr) * 0.45);
    const w = 0.004 + hash(9332 + i * 5 + fr * 3) * 0.012;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a - w) * 1800, cy + Math.sin(a - w) * 1800);
    ctx.lineTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a + w) * 1800, cy + Math.sin(a + w) * 1800);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** 迎着夕阳的人：左边亮、右边淡的一层暖光，左边一道亮边。draw 画的就是这个人；k 是光有多强。 */
export function sunlit(ctx, draw, key, k = 1) {
  const m = figureMask(ctx, draw, key);
  onFigure(
    ctx,
    m,
    (c) => {
      const g = c.createLinearGradient(160, 0, 960, 0);
      g.addColorStop(0, `rgba(255,190,120,${(0.32 * k).toFixed(3)})`);
      g.addColorStop(1, `rgba(255,190,120,${(0.08 * k).toFixed(3)})`);
      c.fillStyle = g;
      c.fillRect(-500, -500, W + 1000, H + 1000);
    },
    "screen",
  );
  rimLight(ctx, m, -1, -0.3, 5, "rgb(255,222,170)", 0.45, "lighter", 6.5);
}

/** 她近景的背景：虚掉的栏杆、楼和太阳。z 是放大几倍；key 是用的那张画布的名字，同一个场景里别重名。 */
export function herBackground(ctx, abs, z = 1.8, key = "bgHer") {
  ctx.save();
  camera(ctx, 700, 860, z, 0, -160, 40);
  blurred(
    ctx,
    5,
    (c) => {
      rooftop(c);
      roofLight(c);
    },
    key,
  );
  ctx.restore();
}

/** 他近景的背景：虚掉的楼梯间。key 是用的那张画布的名字，同一个场景里别重名。 */
export function hisBackground(ctx, key = "bgHim") {
  ctx.save();
  camera(ctx, 540, 900, 1.6, 0, 0, 0);
  blurred(ctx, 6, (c) => roofReverse(c), key);
  ctx.restore();
}
