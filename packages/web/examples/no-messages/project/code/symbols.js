// 界面上的小符号，都是画出来的：写成字的话，电脑里有什么字体就是什么样子。x、y 是中心，size 是大约的宽。
import { rr } from "./draw.js";

/** 电话听筒，斜着放。 */
export function handset(ctx, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI * 0.75);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-54, 12);
  ctx.bezierCurveTo(-54, -34, 54, -34, 54, 12);
  ctx.quadraticCurveTo(54, 20, 46, 20);
  ctx.lineTo(30, 20);
  ctx.quadraticCurveTo(22, 20, 21, 12);
  ctx.lineTo(20, 3);
  ctx.bezierCurveTo(12, -4, -12, -4, -20, 3);
  ctx.lineTo(-21, 12);
  ctx.quadraticCurveTo(-22, 20, -30, 20);
  ctx.lineTo(-46, 20);
  ctx.quadraticCurveTo(-54, 20, -54, 12);
  ctx.fill();
  ctx.restore();
}

/** 蓝牙。 */
export function bluetooth(ctx, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.strokeStyle = color;
  ctx.lineWidth = 9;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-24, -24);
  ctx.lineTo(24, 24);
  ctx.lineTo(0, 48);
  ctx.lineTo(0, -48);
  ctx.lineTo(24, -24);
  ctx.lineTo(-24, 24);
  ctx.stroke();
  ctx.restore();
}

/** 播放器的三个键：上一首、暂停、下一首。size 是一个键的高，gap 是两个键中心隔多远。 */
export function playerKeys(ctx, x, y, size, gap, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  const h = size / 2;
  // 两个三角，中间留一条缝
  const wide = size * 0.88;
  const between = size * 0.22;
  for (const side of [-1, 1])
    for (const each of [0, 1]) {
      const from = side * (gap - wide - between / 2 + each * (wide + between));
      ctx.beginPath();
      ctx.moveTo(from, -h);
      ctx.lineTo(from + side * wide, 0);
      ctx.lineTo(from, h);
      ctx.fill();
    }
  for (const at of [-0.42, 0.08]) {
    rr(ctx, at * size, -h, size * 0.34, size, size * 0.05);
    ctx.fill();
  }
  ctx.restore();
}
