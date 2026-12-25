// 手机的主屏幕，和打开一个软件的动画。
import { fit, rr, text } from "./draw.js";
import { FONT } from "./look.js";
import { clamp } from "./math.js";
import { SH, statusBar, SW } from "./phone.js";
import { TODAY } from "./story.js";
import { bubbleWithDots, globe, handset, landscape } from "./symbols.js";

/** 图标的边长 */
const ICON = 104;

/** 日历图标上的星期和日子 */
const CALENDAR = [`周${TODAY.weekday}`, String(TODAY.day)];

/** 图标里的一个圆点 */
function dot(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * 手机上的软件。换名字改 name，换底色改 color，换图案改 draw（图标的中心是 0, 0，边长 ICON）。
 * 加一个软件：在这里写一条，再把它的键放进下面的 GRID 或 DOCK。
 */
const APPS = {
  calendar: {
    name: "日历",
    color: "#ffffff",
    draw(ctx) {
      text(ctx, CALENDAR[0], 0, -26, { size: 20, font: FONT.ui, weight: 700, fill: "#ff3b30" });
      text(ctx, CALENDAR[1], 0, 12, { size: 50, font: FONT.ui, fill: "#111" });
    },
  },
  photos: {
    name: "照片",
    color: "#ffffff",
    draw(ctx) {
      landscape(ctx, 0, 0, 78);
    },
  },
  camera: {
    name: "相机",
    color: "#8e8e93",
    draw(ctx) {
      rr(ctx, -34, -20, 68, 46, 10);
      ctx.fillStyle = "#2b2b2e";
      ctx.fill();
      dot(ctx, 0, 3, 15, "#d9d9de");
      dot(ctx, 0, 3, 9, "#2b2b2e");
    },
  },
  weather: {
    name: "天气",
    color: "#3a8ee6",
    draw(ctx) {
      dot(ctx, -12, -10, 16, "#ffd60a");
      dot(ctx, 4, 12, 16, "#fff");
      dot(ctx, 20, 8, 13, "#fff");
      dot(ctx, -10, 14, 12, "#fff");
    },
  },
  clock: {
    name: "时钟",
    color: "#111111",
    draw(ctx) {
      dot(ctx, 0, 0, 38, "#fff");
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -26);
      ctx.moveTo(0, 0);
      ctx.lineTo(18, 8);
      ctx.stroke();
    },
  },
  notes: {
    name: "备忘录",
    color: "#fffbe6",
    draw(ctx) {
      ctx.fillStyle = "#ffd60a";
      ctx.fillRect(-ICON / 2, -ICON / 2, ICON, 26);
      ctx.strokeStyle = "#ddd2a8";
      ctx.lineWidth = 3;
      for (const y of [0, 16, 32]) {
        ctx.beginPath();
        ctx.moveTo(-34, y);
        ctx.lineTo(34, y);
        ctx.stroke();
      }
    },
  },
  music: {
    name: "音乐",
    color: "#fa2d55",
    draw(ctx) {
      text(ctx, "♪", 0, 2, { size: 60, font: FONT.ui, weight: 700, fill: "#fff" });
    },
  },
  mail: {
    name: "邮件",
    color: "#2f7cf6",
    draw(ctx) {
      rr(ctx, -32, -22, 64, 44, 6);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.strokeStyle = "#2f7cf6";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-30, -18);
      ctx.lineTo(0, 6);
      ctx.lineTo(30, -18);
      ctx.stroke();
    },
  },
  settings: {
    name: "设置",
    color: "#8e8e93",
    draw(ctx) {
      ctx.strokeStyle = "#e5e5ea";
      ctx.lineWidth = 9;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 22, Math.sin(a) * 22);
        ctx.lineTo(Math.cos(a) * 34, Math.sin(a) * 34);
        ctx.stroke();
      }
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
    },
  },
  chat: {
    name: "聊天",
    color: "#1fb45f",
    draw(ctx) {
      bubbleWithDots(ctx, 0, 2, 66, "#fff", this.color);
    },
  },
  browser: {
    name: "浏览器",
    color: "#ffffff",
    draw(ctx) {
      globe(ctx, 0, 0, 76, "#2f7cf6");
    },
  },
  sms: {
    name: "信息",
    color: "#34c759",
    draw(ctx) {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.ellipse(0, -2, 32, 25, 0, 0, Math.PI * 2);
      ctx.moveTo(-20, 14);
      ctx.lineTo(-26, 30);
      ctx.lineTo(-6, 20);
      ctx.fill();
    },
  },
  phone: {
    name: "电话",
    color: "#34c759",
    draw(ctx) {
      handset(ctx, 0, 0, 58, "#fff");
    },
  },
};

/** 主屏幕上从左到右、从上到下摆着哪些软件，一行 4 个。改顺序就是挪位置；故事里他要点开 chat，别删掉它 */
const GRID = [
  "calendar",
  "photos",
  "camera",
  "weather",
  "clock",
  "notes",
  "music",
  "mail",
  "settings",
  "chat",
  "browser",
  "sms",
];

/** 屏幕最下面一排的 4 个软件 */
const DOCK = ["phone", "sms", "browser", "music"];

/** GRID 里第 i 个图标的中心在屏幕的哪里 */
const iconAt = (i) => [90 + (i % 4) * 140, 240 + Math.floor(i / 4) * 160];

/** 「聊天」在屏幕上的位置：打开时从这里放大，关掉时缩回这里 */
export const CHAT_AT = iconAt(GRID.indexOf("chat"));

/** 一个软件的图标，中心在 0, 0 */
function appIcon(ctx, app) {
  rr(ctx, -ICON / 2, -ICON / 2, ICON, ICON, 26);
  ctx.fillStyle = app.color;
  ctx.fill();
  ctx.save();
  app.draw(ctx);
  ctx.restore();
}

/** 自带的壁纸：紫红的天，星星一闪一闪 */
function starryWallpaper(ctx, abs) {
  const g = ctx.createLinearGradient(0, 0, 0, SH);
  g.addColorStop(0, "#2a2350");
  g.addColorStop(0.55, "#6a4a86");
  g.addColorStop(1, "#d98fb0");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SW, SH);
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.4 * Math.abs(Math.sin(abs * 1.3 + i))})`;
    ctx.fillRect(((i * 97) % 560) + 20, ((i * 173) % 520) + 90, 3, 3);
  }
}

/**
 * 手机的主屏幕。o 里：time 是左上角的时间；art 画自己的壁纸，盖在自带的上面；press 是手指按在「聊天」上按下去多少（0 到 1）。
 */
export function homeScreen(ctx, abs, o) {
  starryWallpaper(ctx, abs); // 解锁时主屏幕半透明，它从壁纸后面透出来
  o.art?.(ctx);
  GRID.forEach((key, i) => {
    const [x, y] = iconAt(i);
    const { name } = APPS[key];
    ctx.save();
    ctx.translate(x, y);
    const pressed = key === "chat" ? clamp(o.press ?? 0) : 0;
    ctx.scale(1 - 0.06 * pressed, 1 - 0.06 * pressed);
    appIcon(ctx, APPS[key]);
    if (pressed > 0) {
      rr(ctx, -ICON / 2, -ICON / 2, ICON, ICON, 26);
      ctx.fillStyle = `rgba(0,0,0,${0.3 * pressed})`;
      ctx.fill();
    }
    ctx.restore();
    const size = fit(ctx, name, 22, 132, FONT.ui);
    text(ctx, name, x, y + ICON / 2 + 26, { size, font: FONT.ui, fill: "#fff" });
  });
  // 最下面一排
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  rr(ctx, 24, SH - 176, SW - 48, 136, 44);
  ctx.fill();
  DOCK.forEach((key, i) => {
    ctx.save();
    ctx.translate(90 + i * 140, SH - 108);
    appIcon(ctx, APPS[key]);
    ctx.restore();
  });
  statusBar(ctx, { time: o.time, battery: 0.38 });
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  rr(ctx, SW / 2 - 90, SH - 22, 180, 8, 4);
  ctx.fill();
}

/** 软件的窗口从图标 at 里放大出来（k 从 0 到 1），或者缩回去（从 1 到 0）。drawApp 画它的整个界面 */
export function appWindow(ctx, k, at, drawApp) {
  if (k <= 0) return;
  if (k >= 1) {
    drawApp(ctx);
    return;
  }
  const s = 0.17 + 0.83 * k;
  ctx.save();
  ctx.globalAlpha *= clamp(k * 4);
  ctx.translate(at[0] + (SW / 2 - at[0]) * k, at[1] + (SH / 2 - at[1]) * k);
  ctx.scale(s, s * (0.47 + 0.53 * k)); // 越小越方，像图标
  ctx.translate(-SW / 2, -SH / 2);
  rr(ctx, 0, 0, SW, SH, 60 + 160 * (1 - k));
  ctx.clip();
  drawApp(ctx);
  // 缩回去时变成聊天图标的绿色
  ctx.fillStyle = `rgba(7,193,96,${0.9 * (1 - k) * (1 - k)})`;
  ctx.fillRect(0, 0, SW, SH);
  ctx.restore();
}
