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

/** 退格键：左边带尖的框，里面一个叉。 */
export function backspace(ctx, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-50, 0);
  ctx.lineTo(-17, -29);
  ctx.lineTo(50, -29);
  ctx.lineTo(50, 29);
  ctx.lineTo(-17, 29);
  ctx.closePath();
  ctx.moveTo(-17, -29);
  ctx.lineTo(50, 29);
  ctx.moveTo(50, -29);
  ctx.lineTo(-17, 29);
  ctx.stroke();
  ctx.restore();
}

/** 说话的气泡，里面三个点。 */
export function bubbleWithDots(ctx, x, y, size, color, dots) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = color;
  rr(ctx, -48, -40, 96, 68, 30);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-26, 20);
  ctx.lineTo(-30, 46);
  ctx.lineTo(0, 24);
  ctx.fill();
  ctx.fillStyle = dots;
  for (const at of [-22, 0, 22]) {
    ctx.beginPath();
    ctx.arc(at, -6, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 一张照片：太阳和两座山。 */
export function landscape(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  rr(ctx, -46, -38, 92, 76, 12);
  ctx.fillStyle = "#8fd0f5";
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = "#ffd84a";
  ctx.beginPath();
  ctx.arc(20, -14, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#4bb37b";
  ctx.beginPath();
  ctx.moveTo(-2, 40);
  ctx.lineTo(26, 4);
  ctx.lineTo(56, 40);
  ctx.fill();
  ctx.fillStyle = "#2f8f5f";
  ctx.beginPath();
  ctx.moveTo(-56, 40);
  ctx.lineTo(-16, -12);
  ctx.lineTo(24, 40);
  ctx.fill();
  ctx.restore();
}

/** 地球仪一样的圆，浏览器用。 */
export function globe(ctx, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.strokeStyle = color;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(0, 0, 44, 0, Math.PI * 2);
  ctx.moveTo(20, 0);
  ctx.ellipse(0, 0, 20, 44, 0, 0, Math.PI * 2);
  ctx.moveTo(-44, 0);
  ctx.lineTo(44, 0);
  ctx.moveTo(-38, -22);
  ctx.lineTo(38, -22);
  ctx.moveTo(-38, 22);
  ctx.lineTo(38, 22);
  ctx.stroke();
  ctx.restore();
}
