// 手机的主屏幕、打开一个软件的动画、关机和开机的画面。
// 换软件的名字改 HOME_GRID 里的中文；换图标改英文，能用的都在 ICON_BG 里；换位置就换行的先后，一排四个。
import { fit, rr, text } from "./draw.js";
import { FONT } from "./look.js";
import { clamp } from "./math.js";
import { SH, statusBar, SW } from "./phone.js";
import { bubbleWithDots, globe, handset, landscape } from "./symbols.js";

/** 主屏幕上的软件，从左到右、从上到下：图标是哪一个、下面写什么。CHAT_AT 指着第三排第二个「聊天」。 */
const HOME_GRID = [
  ["calendar", "日历"],
  ["photos", "照片"],
  ["camera", "相机"],
  ["weather", "天气"],
  ["clock", "时钟"],
  ["notes", "备忘录"],
  ["music", "音乐"],
  ["mail", "邮件"],
  ["settings", "设置"],
  ["chat", "聊天"],
  ["browser", "浏览器"],
  ["sms", "信息"],
];

/** 最下面一栏的四个图标，没有名字 */
const DOCK = ["phone", "sms", "browser", "music"];

/** 日历图标上的星期和几号，和早上锁屏的日期是同一天 */
const TODAY = { weekday: "周二", day: "7" };

/** 关机画面上的字 */
const POWER_OFF = {
  slide: "滑动来关机", // 滑块右边
  cancel: "取消", // 下面的圆按钮，删空了就没有按钮
};

/** 每种图标的底色。图标的样子画在 appIcon 里。 */
const ICON_BG = {
  chat: "#1fb45f",
  camera: "#8e8e93",
  photos: "#ffffff",
  music: "#fa2d55",
  settings: "#8e8e93",
  calendar: "#ffffff",
  notes: "#fffbe6",
  clock: "#111111",
  weather: "#3a8ee6",
  phone: "#34c759",
  sms: "#34c759",
  browser: "#ffffff",
  mail: "#2f7cf6",
};

/** 图标的宽和高 */
const ICON = 104;

/** 图标的中心隔多远：左右、上下 */
const GRID_X = 140;

const GRID_Y = 160;

/** 「聊天」在主屏幕上的位置（屏幕坐标）：打开时从这里放大，关掉时缩回这里。 */
export const CHAT_AT = [230, 560];

/** 关机的画面，盖在压暗的屏幕上。slide 是滑块滑过去多少，0 到 1。 */
export function powerOffScreen(ctx, slide) {
  ctx.fillStyle = "rgba(10,10,14,0.78)";
  ctx.fillRect(0, 0, SW, SH);
  const k = clamp(slide);
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  rr(ctx, 60, 200, SW - 120, 110, 55);
  ctx.fill();
  text(ctx, POWER_OFF.slide, SW / 2 + 30, 256, {
    size: fit(ctx, POWER_OFF.slide, 32, 330, FONT.ui),
    font: FONT.ui,
    fill: `rgba(255,255,255,${0.85 * (1 - k)})`,
  });
  const kx = 115 + k * (SW - 230);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(kx, 255, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#e8343c";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(kx, 258, 18, -Math.PI * 0.35, Math.PI * 1.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(kx, 232);
  ctx.lineTo(kx, 256);
  ctx.stroke();
  if (!POWER_OFF.cancel) return;
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.beginPath();
  ctx.arc(SW / 2, SH - 220, 50, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, POWER_OFF.cancel, SW / 2, SH - 220, {
    size: fit(ctx, POWER_OFF.cancel, 28, 84, FONT.ui),
    font: FONT.ui,
    fill: "#fff",
  });
}

/** 开机：黑屏上一个白圈，k 是亮起来多少，0 到 1。 */
export function bootScreen(ctx, k) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, SW, SH);
  ctx.save();
  ctx.globalAlpha = clamp(k);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(SW / 2, SH / 2 - 40, 60, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** 一个软件图标，中心在 0, 0。kind 是 ICON_BG 里的一种。 */
function appIcon(ctx, kind) {
  const h = ICON / 2;
  rr(ctx, -h, -h, ICON, ICON, 26);
  ctx.fillStyle = ICON_BG[kind];
  ctx.fill();
  const dot = (x, y, r, col) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  ctx.save();
  if (kind === "chat") {
    bubbleWithDots(ctx, 0, 2, 66, "#fff", ICON_BG.chat);
  } else if (kind === "camera") {
    rr(ctx, -34, -20, 68, 46, 10);
    ctx.fillStyle = "#2b2b2e";
    ctx.fill();
    dot(0, 3, 15, "#d9d9de");
    dot(0, 3, 9, "#2b2b2e");
  } else if (kind === "photos") {
    landscape(ctx, 0, 0, 78);
  } else if (kind === "music" || kind === "clock" || kind === "weather") {
    if (kind === "music")
      text(ctx, "♪", 0, 2, { size: 60, font: FONT.ui, weight: 700, fill: "#fff" });
    else if (kind === "clock") {
      dot(0, 0, 38, "#fff");
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -26);
      ctx.moveTo(0, 0);
      ctx.lineTo(18, 8);
      ctx.stroke();
    } else {
      dot(-12, -10, 16, "#ffd60a");
      dot(4, 12, 16, "#fff");
      dot(20, 8, 13, "#fff");
      dot(-10, 14, 12, "#fff");
    }
  } else if (kind === "settings") {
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
  } else if (kind === "calendar") {
    text(ctx, TODAY.weekday, 0, -26, { size: 20, font: FONT.ui, weight: 700, fill: "#ff3b30" });
    text(ctx, TODAY.day, 0, 12, { size: 54, font: FONT.ui, fill: "#111" });
  } else if (kind === "notes") {
    ctx.fillStyle = "#ffd60a";
    ctx.fillRect(-h, -h, ICON, 26);
    ctx.strokeStyle = "#ddd2a8";
    ctx.lineWidth = 3;
    for (const y of [0, 16, 32]) {
      ctx.beginPath();
      ctx.moveTo(-34, y);
      ctx.lineTo(34, y);
      ctx.stroke();
    }
  } else if (kind === "phone") {
    handset(ctx, 0, 0, 58, "#fff");
  } else if (kind === "sms") {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.ellipse(0, -2, 32, 25, 0, 0, Math.PI * 2);
    ctx.moveTo(-20, 14);
    ctx.lineTo(-26, 30);
    ctx.lineTo(-6, 20);
    ctx.fill();
  } else if (kind === "browser") {
    globe(ctx, 0, 0, 76, "#2f7cf6");
  } else if (kind === "mail") {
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
  }
  ctx.restore();
}

/**
 * 手机的主屏幕。o.time 是左上角的时间；o.press 是「聊天」被按下去多少，0 到 1；o.zoom 是整屏放大几倍，软件打开、
 * 关掉时比 1 大一点；o.art 在壁纸上、图标下面画东西，用屏幕坐标。
 */
export function homeScreen(ctx, abs, o) {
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
  ctx.save();
  const z = o.zoom ?? 1;
  ctx.translate(SW / 2, SH / 2);
  ctx.scale(z, z);
  ctx.translate(-SW / 2, -SH / 2);
  o.art?.(ctx);
  HOME_GRID.forEach(([kind, label], i) => {
    const x = 90 + (i % 4) * GRID_X,
      y = CHAT_AT[1] - 2 * GRID_Y + Math.floor(i / 4) * GRID_Y;
    ctx.save();
    ctx.translate(x, y);
    const press = kind === "chat" ? clamp(o.press ?? 0) : 0;
    ctx.scale(1 - 0.06 * press, 1 - 0.06 * press);
    appIcon(ctx, kind);
    if (press > 0) {
      rr(ctx, -ICON / 2, -ICON / 2, ICON, ICON, 26);
      ctx.fillStyle = `rgba(0,0,0,${0.3 * press})`;
      ctx.fill();
    }
    ctx.restore();
    const size = fit(ctx, label, 22, GRID_X - 12, FONT.ui);
    text(ctx, label, x, y + ICON / 2 + 26, { size, font: FONT.ui, fill: "#fff" });
  });
  // 最下面一栏
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  rr(ctx, 24, SH - 176, SW - 48, 136, 44);
  ctx.fill();
  DOCK.forEach((kind, i) => {
    ctx.save();
    ctx.translate(90 + i * GRID_X, SH - 108);
    appIcon(ctx, kind);
    ctx.restore();
  });
  ctx.restore();
  statusBar(ctx, { time: o.time, battery: 0.38 });
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  rr(ctx, SW / 2 - 90, SH - 22, 180, 8, 4);
  ctx.fill();
}

/** 软件的窗口从主屏幕的图标 at 里放大出来（k 从 0 到 1），或者缩回去（k 从 1 到 0）。drawApp 画软件的整屏。 */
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
  // 缩回去时变成图标的绿色
  ctx.fillStyle = `rgba(7,193,96,${0.9 * (1 - k) * (1 - k)})`;
  ctx.fillRect(0, 0, SW, SH);
  ctx.restore();
}
