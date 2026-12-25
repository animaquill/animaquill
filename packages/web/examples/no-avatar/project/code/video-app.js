// 短视频软件的界面（深色）：动态和评论、弹下来的提醒、那个号的主页、关注列表、消息列表、拉黑、手写键盘，还有拿着它的手机。
// 界面都按 600 × 1280 画，左上角是 0, 0。通用的字在 app-words.js，评论在 story.js。
import { ACCENT, PROFILE_STATS, WORDS } from "./app-words.js";
import { fit, measure, ROW, rr, text } from "./draw.js";
import { drawPhone, halo, overScreen, touchDots } from "./lens.js";
import { FONT, penFont } from "./look.js";
import { clamp } from "./math.js";
import { phoneBox, SH, statusBar, SW } from "./phone.js";
import { PHOTOS } from "./photos.js";
import {
  bubbleIcon,
  grayAvatar,
  guideBox,
  heartIcon,
  herAvatar,
  inPlace,
  outOfScreen,
  roseLines,
  say,
} from "./screen-parts.js";
import { socialButton, socialHomeBar, socialIcon } from "./social.js";
import { carried } from "./stage.js";
import {
  FIRST_ACCOUNT,
  FIRST_ACCOUNT_BIO,
  FIRST_ACCOUNT_ID,
  HER_BIO,
  HER_NAME,
  HER_TIME,
  HISTORY,
  WEEKEND_POST,
} from "./story.js";
import { backspace } from "./symbols.js";

/** 界面的底色 */
const DARK = "#14151d";

/** 小字和图标的灰 */
const GREY = "#8b8c94";

/** 分隔线 */
const LINE = "rgba(255,255,255,0.08)";

/** 左上角的返回 */
export const BACK_AT = [40, 120];

/**
 * 她的手机：屏幕照出来的光、手机、点在上面的圆点，都放进 phone（actor）里一起动。place 是 lens.js 里手机的位置。
 * screen(p, hold) 画屏幕里的；里面能单独拖的东西用 hold(actor) 包一下，拖开以后画在手机外面，不会被屏幕的边切掉。
 * light 是屏幕有多亮，buzz 是震得多厉害，touches(p) 返回手指点着的圆点。
 */
export function herPhone(ctx, abs, place, phone, screen, { light = 1, buzz = 0, touches } = {}) {
  const loose = outOfScreen();
  const hold = (thing) => (thing.moved ? loose.hold(thing) : thing);
  phone(ctx, ...phoneBox(place), (k) => {
    halo(k, place, light);
    drawPhone(k, abs, place, (p) => screen(p, hold), { buzz });
    loose.draw(k);
    loose.draw(k); // 黄框在提醒里面，提醒画出来以后才轮到它
    if (touches) overScreen(k, place, (p) => touchDots(p, touches(p)));
  });
}

/** 提醒人看这里的黄框，框住 [x, y, 宽, 高]。mark 怎么写见 guideBox，看不见时什么都不画；box 是能拖的黄框。 */
export function yellowBox(c, [x, y, w, h], mark, box = inPlace) {
  const ringing = mark.ring > 0 && mark.ring < 1;
  if (!(mark.a > 0) && !ringing) return;
  const gap = mark.gap ?? 10;
  box(c, [x + w / 2, y + h / 2], [w + 2 * gap, h + 2 * gap], (k) => guideBox(k, x, y, w, h, mark));
}

/** 黄框跟着心跳鼓一下：at 那一刻最厉害，0.3 秒里退到 0 */
export const thump = (abs, at) => (abs < at || abs > at + 0.3 ? 0 : 1 - (abs - at) / 0.3);

/** 实心的圆点，角标和小红点用 */
function dot(c, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/** 动态里「互动消息」的入口，她点这里 */
export const INBOX_AT = [480, 748];

/**
 * 她的一条动态：照片、写的话，下面是评论。post 里 time 是手机上的时间，photo 画照片，caption 是写的话，ago 是多久以前，
 * likes 是几个赞，comments 是评论（没有就只写有几条）；showComments 是没有评论也打开评论区；mark 是框住第一条评论的
 * 黄框，box 是能拖的黄框；details 是把小字和图标都画上，不写就画个大概，远处看用。
 */
export function postPage(c, post) {
  const shown = (post.comments ?? []).filter((each) => each.text && (each.pop ?? 1) > 0);
  const open = post.showComments || !!post.comments?.length;
  const count = String(open ? shown.length : 6);
  const { details } = post;
  c.fillStyle = DARK;
  c.fillRect(0, 0, SW, SH);
  statusBar(c, { time: post.time, battery: 0.42 });
  if (details) socialIcon(c, "back", ...BACK_AT, 30, "#fff");
  else text(c, WORDS.back, ...BACK_AT, { size: 60, font: FONT.ui, fill: "#fff" });
  herAvatar(c, 110, 120, 30);
  say(c, HER_NAME, 156, 120, 30, { weight: 700, room: 236 });
  if (details) {
    say(c, WORDS.postTag, 408, 120, 21, { color: GREY, room: 120 });
    socialIcon(c, "more", 550, 120, 32, "#eeeef3");
  }
  // 照片，打开评论区时矮一些
  const top = 170,
    high = open ? 400 : 640;
  c.save();
  c.beginPath();
  c.rect(0, top, SW, high);
  c.clip();
  post.photo(c, 0, top, SW, high);
  c.restore();
  if (details) {
    socialButton(c, 506, top + 18, 72, 38, open ? "1 / 1" : "1 / 2", {
      fill: "rgba(0,0,0,0.45)",
      size: 19,
      radius: 19,
    });
    if (!open)
      for (const i of [0, 1]) dot(c, 290 + i * 20, top + high + 15, 3.5, i ? "#737480" : "#fff");
  }
  // 写的话、时间、几个赞和几条评论
  const line = top + high + 50;
  say(c, post.caption, 36, line, 38, { weight: 700, room: SW - 72 });
  say(c, post.ago, 36, line + 52, 26, { color: GREY, room: 300 });
  heartIcon(c, SW - 230, line + 52, 26, GREY);
  say(c, String(post.likes ?? 23), SW - 208, line + 52, 26, { color: GREY });
  bubbleIcon(c, SW - 130, line + 52, 26, GREY);
  say(c, count, SW - 108, line + 52, 26, { color: GREY });
  if (details) socialIcon(c, "share", 558, line + 52, 28, GREY);
  c.fillStyle = LINE;
  c.fillRect(0, line + 90, SW, 2);
  if (open) commentArea(c, line, shown, post);
  else if (details) {
    socialIcon(c, "music", 49, line + 145, 25, GREY);
    say(c, WEEKEND_POST.sound, 76, line + 145, 22, { color: "#b0b1bb", room: 480 });
    say(c, WORDS.allComments(count), 36, line + 217, 25, { color: "#b7b8c2", room: 490 });
    socialIcon(c, "chevron", 554, line + 217, 22, GREY);
  }
  if (details) writeBar(c);
}

/** 动态下面的评论区：一条是灰头像、名字、说的话。line 是动态写的话在的高度，shown 是已经出来的评论。 */
function commentArea(c, line, shown, post) {
  const { details } = post;
  say(c, `${WORDS.comments} ${shown.length}`, 36, line + 128, 26, {
    color: "#c9cad1",
    weight: 700,
  });
  if (details) {
    say(c, WORDS.inbox, 538, line + 128, 22, { color: "#b1b3c0", align: "right", room: 240 });
    socialIcon(c, "chevron", 561, line + 128, 20, GREY);
    if (shown.length) dot(c, 426, line + 127, 4.5, ACCENT);
  }
  let y = line + 180;
  if (!shown.length)
    say(c, WORDS.noComments, SW / 2, y + 40, 26, { color: GREY, align: "center", room: SW - 72 });
  shown.forEach((each, i) => {
    // 新来的一条从左边滑出来
    const slid = 1 - Math.pow(1 - clamp(each.pop ?? 1), 3);
    c.save();
    c.globalAlpha *= slid;
    c.translate(-36 * (1 - slid), 0);
    if (i === 0 && post.mark) yellowBox(c, [24, y - 26, SW - 48, 132], post.mark, post.box);
    grayAvatar(c, 58, y + 34, 30);
    say(c, each.name, 104, y, 24, { color: GREY, room: 400 });
    say(c, each.text, 104, y + 46, 36, { weight: 700, rose: true, room: 410 });
    say(c, each.ago, 104, y + 92, 22, { color: GREY, room: 80 });
    if (details) {
      say(c, WORDS.reply, 194, y + 92, 22, { color: "#adaeb8" });
      heartIcon(c, 551, y + 34, 23, "#72737e");
      say(c, WORDS.like, 551, y + 64, 17, { color: "#72737e", align: "center" });
    }
    c.restore();
    y += 140;
  });
}

/** 动态最下面写评论的一行 */
function writeBar(c) {
  c.fillStyle = "#1b1c25";
  c.fillRect(0, 1160, SW, 120);
  c.fillStyle = LINE;
  c.fillRect(0, 1160, SW, 1);
  socialButton(c, 24, 1178, 414, 56, WORDS.commentHint, {
    color: "#8f909c",
    size: 24,
    radius: 28,
    fill: "#2a2b35",
  });
  socialIcon(c, "smile", 405, 1206, 28, "#aaabb5");
  socialIcon(c, "bookmark", 477, 1206, 27, "#bbbcc6");
  socialIcon(c, "share", 547, 1206, 28, "#bbbcc6");
  socialHomeBar(c);
}

/** 弹下来的提醒停在屏幕的这里：x、y、宽、高 */
export const BANNER = [18, 84, SW - 36, 172];

/**
 * 从屏幕上边弹下来的提醒：谁评论了你、说了什么。shown 从 0 到 1 是弹下来多少；note 里 name 是谁，body 是说的话，rose 是
 * 后面跟一朵玫瑰，details 是带上时间和描边，room 是话最多写这么宽，写不下就折行，提醒跟着变高；note.body 删空了就不弹。
 * banner 是能拖的提醒；跟着提醒走的东西（角标、黄框）写在 over 里，坐标也是屏幕的。
 */
export function commentBanner(c, shown, note, banner = inPlace, over) {
  if (shown <= 0 || !note.body) return;
  const [x, stop, w, low] = BANNER;
  const { size, rows, more } = note.room
    ? roseLines(c, note.body, 44, note.room)
    : { size: 44, rows: [note.body], more: 0 };
  const h = low + more;
  const y = -h + (stop + h) * (1 - Math.pow(1 - clamp(shown), 3));
  banner(c, [x + w / 2, y + h / 2], [w, h], (k) => {
    k.save();
    k.shadowColor = "rgba(0,0,0,0.5)";
    k.shadowBlur = 24;
    k.shadowOffsetY = note.details ? 8 : 0;
    k.fillStyle = "rgba(44,45,54,0.97)";
    rr(k, x, y, w, h, 30);
    k.fill();
    k.shadowColor = "transparent";
    k.shadowOffsetY = 0;
    if (note.details) {
      k.strokeStyle = "rgba(255,255,255,0.1)";
      k.lineWidth = 1;
      k.stroke();
    }
    grayAvatar(k, 82, y + h / 2, 40);
    const from = `${note.name} ${WORDS.commentedYou}`;
    say(k, from, 140, y + 50, note.details ? 24 : 27, { color: "#c9cad1", room: 360 });
    if (note.details) say(k, WORDS.now, 554, y + 25, 17, { color: "#93949f", align: "right" });
    rows.forEach((row, i) => {
      const rose = note.rose && i === rows.length - 1;
      say(k, row, 140, y + 112 + i * ROW * size, size, { weight: 700, rose, room: 424 });
    });
    k.restore();
    over?.(k);
  });
}

/** 主页右上角的三个点，点开是菜单 */
export const MENU_AT = [SW - 64, 116];

/** 主页上「1 关注」的中间，镜头推到这里，她也点这里 */
export const FOLLOWS_AT = [294, 452];

/**
 * 那个号的主页：灰头像，没有作品，没有粉丝，只关注了一个人。mark 是框住「1 关注」的黄框，box 是能拖的黄框；
 * menu 从 0 到 1 是按下右上角的三个点；blocked 从 0 到 1 是两个按钮翻成「已拉黑」，words 里 blocked 是翻过来以后按钮上的字，
 * blockedHint 是按钮下面的小字。
 */
export function accountPage(c, { mark, box, menu = 0, blocked = 0, words = {} } = {}) {
  c.fillStyle = DARK;
  c.fillRect(0, 0, SW, SH);
  const sky = c.createLinearGradient(0, 0, 0, 408);
  sky.addColorStop(0, "#3b3c49");
  sky.addColorStop(1, DARK);
  c.fillStyle = sky;
  c.fillRect(0, 0, SW, 408);
  statusBar(c, { time: HER_TIME, battery: 0.41 });
  socialIcon(c, "back", ...BACK_AT, 30, "#fff");
  socialIcon(c, "more", ...MENU_AT, 34, "#fff");
  if (menu > 0) dot(c, ...MENU_AT, 40, `rgba(255,255,255,${(0.18 * menu).toFixed(3)})`);
  grayAvatar(c, 116, 283, 78);
  c.strokeStyle = "rgba(255,255,255,0.15)";
  c.lineWidth = 3;
  c.beginPath();
  c.arc(116, 283, 81, 0, Math.PI * 2);
  c.stroke();
  say(c, FIRST_ACCOUNT, 220, 246, 36, { weight: 700, room: 350 });
  say(c, WORDS.accountId + FIRST_ACCOUNT_ID, 220, 300, 22, { color: "#b0b1bd", room: 350 });
  say(c, FIRST_ACCOUNT_BIO, 40, 390, 24, { color: GREY, room: SW - 80 });
  PROFILE_STATS.forEach(([number, label], i) => {
    const x = 70 + i * 170;
    const wide = say(c, number, x, 450, 44, { weight: 700, room: 80 });
    say(c, label, x + wide + 10, 454, 28, { color: GREY, room: 150 - wide });
  });
  if (mark) yellowBox(c, [228, 420, 132, 64], mark, box);
  followButtons(c, words, clamp(blocked));
  // 作品、喜欢两栏，下面是空的
  c.fillStyle = LINE;
  c.fillRect(0, 648, SW, 1);
  say(c, `${WORDS.works} 0`, 145, 691, 28, { weight: 700, align: "center", room: 260 });
  say(c, WORDS.likes, 435, 691, 27, { color: "#747582", align: "center", room: 70 });
  socialIcon(c, "lock", 483, 691, 19, "#747582");
  c.fillStyle = "#eeeef3";
  rr(c, 111, 727, 68, 4, 2);
  c.fill();
  c.fillStyle = LINE;
  c.fillRect(0, 746, SW, 1);
  dot(c, 300, 838, 50, "#1c1d28");
  socialIcon(c, "image", 300, 838, 56, "#5d5e6b");
  const empty = { color: "#b3b4bf", weight: 700, align: "center", room: SW - 80 };
  say(c, WORDS.noWorks, SW / 2, 927, 30, empty);
  say(c, WORDS.noWorksHint, SW / 2, 975, 23, { ...empty, color: "#6e6f7d", weight: 400 });
  socialHomeBar(c);
}

/** 主页上的「关注」「私信」两个按钮。blocked 从 0 到 1，它们上下合上，再翻开就是「已拉黑」。 */
function followButtons(c, words, blocked) {
  const fold = (open, draw) => {
    c.save();
    c.translate(0, 547);
    c.scale(1, Math.max(0.001, open));
    c.translate(0, -547);
    draw();
    c.restore();
  };
  if (blocked < 0.5) {
    fold(1 - Math.pow(blocked * 2, 2), () => {
      socialButton(c, 36, 512, 340, 70, WORDS.follow, { fill: ACCENT, icon: "plus", size: 29 });
      socialButton(c, 392, 512, 172, 70, WORDS.message, { size: 27 });
    });
    return;
  }
  const open = 1 - Math.pow(1 - (blocked - 0.5) * 2, 2);
  const look = { icon: "shield", fill: "#292a34", color: "#b7b8c3", size: 29 };
  fold(open, () => socialButton(c, 36, 512, 528, 70, words.blocked, look));
  c.save();
  c.globalAlpha *= open;
  say(c, words.blockedHint, SW / 2, 616, 21, { color: GREY, align: "center", room: 528 });
  c.restore();
}

/** 他的关注列表，里面只有一个人：她。mark 是框住这一行的黄框，box 是能拖的黄框。 */
export function followingPage(c, { mark, box } = {}) {
  c.fillStyle = DARK;
  c.fillRect(0, 0, SW, SH);
  statusBar(c, { time: HER_TIME, battery: 0.41 });
  socialIcon(c, "back", ...BACK_AT, 30, "#fff");
  const title = WORDS.following(PROFILE_STATS[1][0]);
  say(c, title, SW / 2, 120, 34, { weight: 700, align: "center", room: 440 });
  socialIcon(c, "search", 552, 120, 28, GREY);
  c.fillStyle = LINE;
  c.fillRect(0, 174, SW, 1);
  herAvatar(c, 90, 260, 50);
  const wide = say(c, HER_NAME, 166, 240, 36, { weight: 700, room: 290 });
  socialButton(c, 166 + wide + 14, 223, 50, 34, WORDS.me, { fill: ACCENT, size: 22, radius: 7 });
  say(c, HER_BIO, 166, 288, 26, { color: GREY, room: 360 });
  socialIcon(c, "chevron", 550, 260, 23, "#777885");
  if (mark) yellowBox(c, [30, 196, SW - 60, 130], mark, box);
  c.fillStyle = LINE;
  c.fillRect(166, 336, 398, 1);
  say(c, WORDS.allShown, SW / 2, 398, 22, { color: "#6e6f7d", align: "center", room: 500 });
  socialHomeBar(c);
}

/** 三年的评论，去掉字删空了的 */
const ROWS = HISTORY.filter((row) => row.text);

/** 一条评论占这么高 */
const ROW_HEIGHT = 150;

/** 第一条评论的上边在屏幕的这里 */
const FIRST_ROW = 200;

/** 标题下面，消息列表从屏幕的这里露出来 */
const LIST_TOP = 176;

/** 消息列表露出来这么高 */
const LIST_HEIGHT = 1050;

/** 往下划，停在第几条：写了 stop 的那条，没写就是最后一条；一条都没有时是 -1 */
const STOP_ROW = ((marked) => (marked < 0 ? ROWS.length - 1 : marked))(
  ROWS.findIndex((row) => row.stop),
);

/** 停下来时，列表往上划了多远：停住的那条落在屏幕的 500；前面不够长，就不用划那么远 */
export const STOP_SCROLL = Math.max(0, STOP_ROW * ROW_HEIGHT + FIRST_ROW - 500);

/** 停住的那条，中间在屏幕的多高，镜头对着它推近 */
export const STOP_AT = FIRST_ROW + Math.max(0, STOP_ROW) * ROW_HEIGHT - STOP_SCROLL + 56;

/** 消息列表里的一条评论，y 是它的上边：灰头像、说的话、哪一天，右边是评论的那张照片 */
function historyRow(c, row, y) {
  if (row.fresh) {
    c.fillStyle = "rgba(254,44,85,0.045)";
    c.fillRect(0, y - 14, SW, ROW_HEIGHT);
    dot(c, 17, y + 43, 4, ACCENT);
  }
  grayAvatar(c, 64, y + 46, 36);
  say(c, FIRST_ACCOUNT, 122, y + 15, 25, { color: "#a9aab5", room: 350 });
  say(c, row.text, 122, y + 66, 36, { weight: 700, rose: true, room: 350 });
  say(c, row.date, 122, y + 111, 23, { color: GREY, room: 260 });
  say(c, WORDS.reply, 454, y + 111, 21, { color: "#8b8c99", align: "right" });
  // 照片按原来的 600 × 800 画好再缩小，线和雪花才一起变细
  c.save();
  rr(c, 492, y + 7, 76, 104, 9);
  c.clip();
  c.translate(492, y + 7);
  c.scale(76 / 600, 104 / 800);
  (PHOTOS[row.photo] ?? PHOTOS.snow)(c, 0, 0, 600, 800);
  c.restore();
  c.strokeStyle = "rgba(255,255,255,0.1)";
  c.lineWidth = 1;
  rr(c, 492, y + 7, 76, 104, 9);
  c.stroke();
  c.fillStyle = LINE;
  c.fillRect(122, y + 134, 446, 1);
}

/**
 * 她的消息列表：三年里的评论，全是同一个灰头像。words 里 note 是标题下面的小字，end 是划到底的那句；scroll 是往上划了多远；
 * mark 是框住停下那一条的黄框，box 是能拖的黄框。
 */
export function inboxPage(c, words, { scroll, mark, box }) {
  c.fillStyle = DARK;
  c.fillRect(0, 0, SW, SH);
  c.save();
  c.beginPath();
  c.rect(0, LIST_TOP, SW, LIST_HEIGHT);
  c.clip();
  ROWS.forEach((row, i) => {
    const y = FIRST_ROW + i * ROW_HEIGHT - scroll;
    if (y < 45 || y > SH + 40) return;
    c.save();
    historyRow(c, row, y);
    c.restore();
  });
  const marked = FIRST_ROW + STOP_ROW * ROW_HEIGHT - scroll;
  if (STOP_ROW >= 0) yellowBox(c, [20, marked - 6, SW - 150, ROW_HEIGHT - 24], mark, box);
  // 右边的滚动条，一屏放得下就没有
  const total = ROWS.length * ROW_HEIGHT + 60;
  if (total > LIST_HEIGHT) {
    const barHeight = Math.max(60, (LIST_HEIGHT * LIST_HEIGHT) / total);
    const barTop =
      LIST_TOP + (scroll / Math.max(1, total - LIST_HEIGHT)) * (LIST_HEIGHT - barHeight);
    c.fillStyle = "rgba(255,255,255,0.28)";
    rr(c, SW - 12, barTop, 4, barHeight, 2);
    c.fill();
  }
  const end = FIRST_ROW + ROWS.length * ROW_HEIGHT - scroll + 18;
  say(c, words.end, SW / 2, end, 21, { color: "#686a77", align: "center", room: 500 });
  c.restore();
  // 标题盖在划过的列表上面
  c.fillStyle = DARK;
  c.fillRect(0, 0, SW, LIST_TOP);
  statusBar(c, { time: HER_TIME, battery: 0.41 });
  socialIcon(c, "back", 37, 120, 28, "#eeeef3");
  say(c, WORDS.inbox, 298, 113, 32, { weight: 700, align: "center", room: 420 });
  say(c, words.note, 298, 154, 18, { color: "#858794", align: "center", room: 420 });
  socialIcon(c, "filter", 552, 120, 27, "#b9bac4");
  c.fillStyle = LINE;
  c.fillRect(0, LIST_TOP - 1, SW, 1);
  socialHomeBar(c, DARK);
}

/** 菜单全部弹上来时占屏幕的这里：x、y、宽、高 */
const MENU = [0, 600, SW, 680];

/** 菜单里「拉黑」那一行，她点这里 */
export const BLOCK_AT = [300, 746];

/** 确认框的中间 */
const DIALOG_AT = [SW / 2, 620];

/** 确认框的宽和高 */
const DIALOG_SIZE = [500, 312];

/** 确认框里的「拉黑」，她点这里 */
export const CONFIRM_AT = [420, 720];

/** 菜单拖开以后，点在它上面 point 的手指跟到哪里。c 和 point 都是屏幕的坐标。 */
export const onMenu = (c, menu, point) =>
  carried(c, menu, [MENU[0] + MENU[2] / 2, MENU[1] + MENU[3] / 2], point);

/** 确认框拖开以后，点在它上面 point 的手指跟到哪里，写法同上。 */
export const onDialog = (c, dialog, point) => carried(c, dialog, DIALOG_AT, point);

/**
 * 拉黑他：菜单弹上来，点「拉黑」，再确认一次，最后提示「已拉黑」。words 是上面的字；step 里 sheet、confirm、done 从 0 到 1 是
 * 菜单弹上来多少、确认框出来多少、提示走到哪了，hot 是「拉黑」那一行按下去多少；things 是能拖的菜单、确认框和提示。
 */
export function blockPage(c, words, step, { menu, dialog, tip }) {
  if (step.sheet > 0) {
    c.fillStyle = `rgba(0,0,0,${(0.5 * clamp(step.sheet)).toFixed(3)})`;
    c.fillRect(0, 0, SW, SH);
    const y = SH - MENU[3] * (1 - Math.pow(1 - clamp(step.sheet), 3));
    menu(c, [SW / 2, y + MENU[3] / 2], [MENU[2], MENU[3]], (k) => blockMenu(k, words, y, step.hot));
    socialHomeBar(c);
  }
  const asked = words.ask || words.askNote || words.cancel || words.block;
  if (asked && step.confirm > 0 && step.done <= 0) {
    const shown = clamp(step.confirm);
    c.save();
    c.globalAlpha *= shown;
    c.fillStyle = "rgba(0,0,0,0.5)";
    c.fillRect(0, 0, SW, SH);
    c.restore();
    dialog(c, DIALOG_AT, DIALOG_SIZE, (k) => confirmDialog(k, words, shown));
  }
  if (step.done > 0 && words.blocked) blockedTip(c, words.blocked, clamp(step.done), tip);
}

/** 从下面弹上来的菜单，y 是它的上边。拉黑、举报各一行，最下面是取消；字删空的那一行不画。hot 是「拉黑」按下去多少。 */
function blockMenu(c, words, y, hot) {
  c.save();
  c.fillStyle = "#24252d";
  rr(c, 0, y, SW, MENU[3] + 2, 32); // 多两个单位，屏幕最下面不露缝
  c.fill();
  c.fillStyle = "#555660";
  rr(c, 270, y + 15, 60, 5, 3);
  c.fill();
  say(c, FIRST_ACCOUNT, SW / 2, y + 60, 25, { color: GREY, align: "center", room: 500 });
  const rows = [
    ["shield", words.block, words.blockNote, ACCENT, hot],
    ["filter", words.report, words.reportNote, "#e4e4eb", 0],
  ];
  rows
    .filter(([, label]) => label)
    .forEach(([icon, label, note, color, pressed], i) => {
      const middle = y + 146 + i * 116;
      if (pressed > 0) {
        c.fillStyle = `rgba(254,44,85,${(0.18 * pressed).toFixed(3)})`;
        c.fillRect(24, middle - 40, SW - 48, 108);
      }
      socialIcon(c, icon, 67, middle + 8, 32, color);
      say(c, label, 110, middle, 36, { color, weight: 700, room: 400 });
      say(c, note, 110, middle + 43, 22, { color: GREY, room: 400 });
      socialIcon(c, "chevron", 546, middle + 10, 22, GREY);
      c.fillStyle = LINE;
      c.fillRect(32, middle + 73, SW - 64, 1);
    });
  if (words.cancel) {
    c.fillStyle = "#1b1c24";
    c.fillRect(0, y + 532, SW, 12);
    say(c, words.cancel, SW / 2, y + 585, 34, { weight: 700, align: "center", room: 500 });
  }
  c.restore();
}

/** 屏幕中间的确认框，shown 从 0 到 1 是出来多少。取消和拉黑只留了一个时，它占满一整行。 */
function confirmDialog(c, words, shown) {
  const [w, h] = DIALOG_SIZE;
  c.save();
  c.globalAlpha *= shown;
  c.translate(...DIALOG_AT);
  c.scale(0.9 + 0.1 * shown, 0.9 + 0.1 * shown);
  c.fillStyle = "#2c2d36";
  rr(c, -w / 2, -h / 2, w, h, 24);
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.09)";
  c.lineWidth = 1;
  c.stroke();
  say(c, words.ask, 0, -78, 35, { weight: 700, align: "center", room: w - 60 });
  say(c, words.askNote, 0, -18, 25, { color: "#a6a7b2", align: "center", room: w - 60 });
  const both = words.cancel && words.block;
  c.fillStyle = LINE;
  if (words.cancel || words.block) c.fillRect(-w / 2, 50, w, 1);
  if (both) c.fillRect(0, 50, 1, 106);
  const middle = both ? 120 : 0,
    room = both ? 210 : w - 60;
  say(c, words.cancel, -middle, 100, 32, { color: "#ddd", align: "center", room });
  say(c, words.block, middle, 100, 32, { color: ACCENT, weight: 700, align: "center", room });
  c.restore();
}

/** 拉黑以后弹出来的一小条提示，出来、停一下、淡掉；底跟着字变宽 */
function blockedTip(c, words, k, tip) {
  const size = fit(c, words, 32, 380, FONT.ui, 700);
  const wide = measure(c, words, size, FONT.ui, 700);
  const w = wide + 164;
  tip(c, [SW / 2, 636], [w, 80], (t) => {
    t.save();
    t.globalAlpha *= Math.min(1, k * 3) * (1 - clamp((k - 0.8) / 0.2));
    t.fillStyle = "rgba(61,63,74,0.97)";
    rr(t, SW / 2 - w / 2, 596, w, 80, 18);
    t.fill();
    socialIcon(t, "check", 326 - wide / 2 - 53, 636, 29, "#a2e7c1");
    say(t, words, 326, 636, size, { weight: 700, align: "center" });
    t.restore();
  });
}

/** 手写键盘上写字的方块：中心和边长。top 是输入框那一行从屏幕的多高开始 */
function padLayout(top) {
  return { glyph: { x: 300, y: top + 346, size: 250 } };
}

/** 一个字写到 k（0 到 1）时，指尖在屏幕的哪里：像写笔画那样来回扫着，从左上走到右下。top 同上 */
export function writingFinger(k, top) {
  const { x, y, size } = padLayout(top).glyph;
  const front = 2 * clamp(k); // 写到的地方是一条斜线，线上每一点到左边和到上边的距离加起来是 front
  const swing = 0.5 + 0.48 * Math.sin(k * Math.PI * 9);
  const least = Math.max(0, front - 1),
    most = Math.min(1, front);
  const across = least + (most - least) * swing;
  return [x - size / 2 + across * size, y - size / 2 + (front - across) * size];
}

/** 键盘最下面一排：字、左边、宽。最后一个没有字，画退格 */
const BOTTOM_KEYS = [
  [WORDS.numbers, 16, 108],
  [WORDS.comma, 132, 108],
  [WORDS.space, 248, 212],
  ["", 468, 116],
];

/**
 * 写评论的一行和下面的手写键盘。pad 里 draft 是已经写进去的话，hint 是还没写时的提示，caret 是光标亮着；cands 是上面一排
 * 候选字；inks 是正在写的字，一条是 { ch: 哪个字, k: 写到多少, alpha: 多浓 }，连着写时一个盖着一个；
 * top 是输入框那一行从屏幕的多高开始。
 */
export function writingPage(c, pad) {
  const y = pad.top;
  c.fillStyle = "#24252d";
  c.fillRect(0, y, SW, 120);
  c.fillStyle = "#33343d";
  rr(c, 24, y + 18, SW - 150, 84, 42);
  c.fill();
  const size = 56;
  const wide = pad.draft ? say(c, pad.draft, 56, y + 60, size, { room: 392 }) : 0;
  if (!pad.draft) say(c, pad.hint, 56, y + 60, 40, { color: GREY, room: 392 });
  if (pad.caret) {
    c.fillStyle = ACCENT;
    c.fillRect(56 + wide + 4, y + 60 - size * 0.6, 4, size * 1.2);
  }
  c.fillStyle = pad.draft ? ACCENT : "#55565f";
  rr(c, SW - 110, y + 26, 90, 68, 34);
  c.fill();
  say(c, WORDS.send, SW - 65, y + 60, 26, { weight: 700, align: "center", room: 76 });
  // 键盘：候选字、写字的板、最下面一排
  const keys = y + 120;
  c.fillStyle = "#1f2026";
  c.fillRect(0, keys, SW, SH - keys);
  (pad.cands ?? []).forEach((each, i) =>
    say(c, each, 60 + i * 108, keys + 34, 38, {
      color: i === 0 ? ACCENT : "#c9cad2",
      weight: i === 0 ? 700 : 400,
      align: "center",
    }),
  );
  writingPad(c, keys, padLayout(y).glyph, pad.inks ?? []);
  const row = keys + 380;
  for (const [label, x, w] of BOTTOM_KEYS) {
    c.fillStyle = label ? "#3a3b42" : "#55565f";
    rr(c, x, row, w, 74, 12);
    c.fill();
    if (label) text(c, label, x + w / 2, row + 37, { size: 30, font: FONT.ui, fill: "#eee" });
    else backspace(c, x + w / 2, row + 37, 31, "#eee");
  }
}

/** 写字的板：中间淡淡的十字格，和写在上面的字。keys 是键盘从多高开始，字的中心在 x, y，边长 size */
function writingPad(c, keys, { x, y, size }, inks) {
  c.fillStyle = "#2b2c34";
  rr(c, 16, keys + 72, SW - 32, 306, 18);
  c.fill();
  c.save();
  c.strokeStyle = "rgba(255,255,255,0.07)";
  c.lineWidth = 2;
  c.setLineDash([10, 10]);
  c.beginPath();
  c.moveTo(x - size * 0.62, y);
  c.lineTo(x + size * 0.62, y);
  c.moveTo(x, y - size * 0.55);
  c.lineTo(x, y + size * 0.55);
  c.stroke();
  c.restore();
  say(c, WORDS.pad, SW - 36, keys + 352, 24, { color: "#4a4b54", align: "right" });
  const font = penFont(inks.map(({ ch }) => ch).join(""));
  for (const ink of inks) {
    if (ink.k <= 0 || ink.alpha <= 0.01) continue;
    // 从左上往右下一点点露出来，像手写的
    const front = 2 * clamp(ink.k);
    const left = x - size / 2 - 20,
      top = y - size / 2 - 20,
      side = size + 40;
    c.save();
    c.globalAlpha *= clamp(ink.alpha);
    c.beginPath();
    if (front <= 1) {
      c.moveTo(left, top);
      c.lineTo(left + front * side, top);
      c.lineTo(left, top + front * side);
    } else {
      c.moveTo(left, top);
      c.lineTo(left + side, top);
      c.lineTo(left + side, top + (front - 1) * side);
      c.lineTo(left + (front - 1) * side, top + side);
      c.lineTo(left, top + side);
    }
    c.closePath();
    c.clip();
    text(c, ink.ch, x, y + 8, { size: size * 1.1, font, fill: "#f1f1f4" });
    c.restore();
  }
}
