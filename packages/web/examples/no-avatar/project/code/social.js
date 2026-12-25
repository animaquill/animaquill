// 短视频软件的小零件：一套线条图标、按钮、屏幕最下面那条横线。
import { fit, measure, rr, text } from "./draw.js";
import { FONT } from "./look.js";

/**
 * 一个线条图标，画出来的，不靠字体。x, y 是中心，size 是边长。kind 是哪一个：back 返回、chevron 往右的小尖角、more 三个点、
 * plus 加号、check 对勾、search 放大镜、lock 锁、image 图片、share 分享、bookmark 收藏、smile 笑脸、filter 筛选、
 * music 音符、shield 盾牌。
 */
export function socialIcon(c, kind, x, y, size = 28, color = "#b1b2bc") {
  c.save();
  c.translate(x, y);
  c.scale(size / 32, size / 32);
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = 2.2;
  c.lineCap = "round";
  c.lineJoin = "round";
  const line = (pts) => {
    c.beginPath();
    pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
    c.stroke();
  };
  const circle = (px, py, r, fill = false) => {
    c.beginPath();
    c.arc(px, py, r, 0, Math.PI * 2);
    if (fill) c.fill();
    else c.stroke();
  };
  switch (kind) {
    case "back":
      line([
        [5, -12],
        [-7, 0],
        [5, 12],
      ]);
      break;
    case "chevron":
      line([
        [-4, -9],
        [5, 0],
        [-4, 9],
      ]);
      break;
    case "more":
      [-10, 0, 10].forEach((px) => circle(px, 0, 1.8, true));
      break;
    case "plus":
      line([
        [-10, 0],
        [10, 0],
      ]);
      line([
        [0, -10],
        [0, 10],
      ]);
      break;
    case "check":
      line([
        [-10, 0],
        [-3, 7],
        [11, -8],
      ]);
      break;
    case "search":
      circle(-3, -3, 9);
      line([
        [4, 4],
        [12, 12],
      ]);
      break;
    case "lock":
      rr(c, -10, -1, 20, 16, 3);
      c.stroke();
      c.beginPath();
      c.arc(0, -2, 7, Math.PI, Math.PI * 2);
      c.stroke();
      line([
        [0, 5],
        [0, 9],
      ]);
      break;
    case "image":
      rr(c, -14, -12, 28, 24, 4);
      c.stroke();
      circle(-6, -4, 2.2);
      line([
        [-12, 8],
        [-3, -1],
        [3, 5],
        [7, 1],
        [13, 8],
      ]);
      break;
    case "share":
      line([
        [-12, 10],
        [-12, 3],
      ]);
      c.beginPath();
      c.moveTo(-12, 3);
      c.quadraticCurveTo(-9, -7, 6, -7);
      c.stroke();
      line([
        [2, -12],
        [12, -5],
        [2, 2],
      ]);
      line([
        [12, 5],
        [12, 12],
        [-12, 12],
      ]);
      break;
    case "bookmark":
      line([
        [-9, -13],
        [9, -13],
        [9, 13],
        [0, 7],
        [-9, 13],
        [-9, -13],
      ]);
      break;
    case "smile":
      circle(0, 0, 13);
      circle(-4, -3, 1.2, true);
      circle(4, -3, 1.2, true);
      c.beginPath();
      c.arc(0, 0, 7, 0.25, Math.PI - 0.25);
      c.stroke();
      break;
    case "filter":
      line([
        [-12, -7],
        [12, -7],
      ]);
      line([
        [-9, 1],
        [9, 1],
      ]);
      line([
        [-5, 9],
        [5, 9],
      ]);
      break;
    case "music":
      line([
        [-5, 8],
        [-5, -10],
        [10, -13],
        [10, 5],
      ]);
      line([
        [-4, -5],
        [9, -8],
      ]);
      c.beginPath();
      c.ellipse(-9, 9, 5, 3.5, -0.3, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.ellipse(6, 6, 5, 3.5, -0.3, 0, Math.PI * 2);
      c.fill();
      break;
    case "shield":
      c.beginPath();
      c.moveTo(0, -14);
      c.lineTo(12, -9);
      c.lineTo(11, 3);
      c.quadraticCurveTo(8, 12, 0, 16);
      c.quadraticCurveTo(-8, 12, -11, 3);
      c.lineTo(-12, -9);
      c.closePath();
      c.stroke();
      line([
        [-5, 0],
        [-1, 5],
        [6, -4],
      ]);
      break;
  }
  c.restore();
}

/**
 * 圆角按钮，x, y 是左上角。字放不下就缩小，没有字就不画。look 里 fill 是底色，color 是字的颜色，size 是字号，radius 是圆角，
 * icon 是字前面的图标，都可以不写。
 */
export function socialButton(c, x, y, w, h, label, look = {}) {
  if (!label) return;
  c.save();
  c.fillStyle = look.fill ?? "#292a34";
  rr(c, x, y, w, h, look.radius ?? 12);
  c.fill();
  const size = look.size ?? 26;
  const available = w - 24 - (look.icon ? 30 : 0);
  const fitted = fit(c, label, size, available, FONT.ui, 500);
  const wide = measure(c, label, fitted, FONT.ui, 500);
  const total = wide + (look.icon ? 34 : 0);
  if (look.icon)
    socialIcon(c, look.icon, x + (w - total) / 2 + 12, y + h / 2, 23, look.color ?? "#eeeef3");
  text(c, label, x + w / 2 + (look.icon ? 17 : 0), y + h / 2, {
    size: fitted,
    font: FONT.ui,
    weight: 500,
    fill: look.color ?? "#eeeef3",
  });
  c.restore();
}

/** 屏幕最下面那条横线，盖在界面上面。background 是它下面垫的底色，列表从下面划过时要垫。 */
export function socialHomeBar(c, background) {
  c.save();
  if (background) {
    c.fillStyle = background;
    c.fillRect(0, 1226, 600, 54);
  }
  c.fillStyle = "rgba(255,255,255,0.75)";
  rr(c, 206, 1252, 188, 6, 3);
  c.fill();
  c.restore();
}
