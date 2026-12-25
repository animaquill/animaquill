// 聊天软件的界面（浅色）：联系人的名片、朋友圈、谁能看朋友圈的开关、聊天、顶上落下来的消息。
import { fitLines, measure, ROW, rr, text } from "./draw.js";
import { FONT } from "./look.js";
import { clamp } from "./math.js";
import { WORDS_ROOM } from "./message.js";
import { SH, statusBar, SW } from "./phone.js";
import { partyPhoto } from "./photos.js";
import {
  bubbleIcon,
  dadAvatar,
  guideBox,
  heartIcon,
  herAvatar,
  herPortrait,
  inPlace,
  keyboard,
  pulseBox,
  roseLines,
  say,
} from "./screen-parts.js";
import { socialIcon } from "./social.js";
import { HER_NAME, SHE_CALLS_DAD, WEAR_MORE } from "./story.js";

/** 界面上的字，改一处，每个镜头里都改。每个人说的话不在这里，在场景的参数里。 */
const WORDS = {
  nickname: "昵称：", // 名片上，她自己取的名字前面
  account: "账号：", // 名片上，账号前面
  region: "地区：", // 名片上，地区前面
  remark: "备注和标签", // 名片下面的几行
  permission: "朋友权限",
  moments: "朋友圈", // 名片上的一行，也是她那条朋友圈页面的标题
  more: "更多信息",
  message: "发消息", // 名片最下面的两个按钮
  call: "音视频通话",
  who: "朋友圈和状态", // 开关那一页的标题
  hideMine: "不让他（她）看", // 三年前她打开、现在又关上的那个开关
  hideTheirs: "不看他（她）",
  send: "发送", // 聊天里的按钮
  now: "现在", // 刚落下来的消息，右上角的时间
};

/** 软件的底色 */
const PAPER = "#ededed";

/** 能点的字、朋友圈里的名字，都是这种蓝 */
const LINK = "#576b95";

/** 开关、发送按钮的绿 */
const GREEN = "#07c160";

/** 爸爸的手机字调得大，他手机上的字都乘这个数 */
const BIG = 1.3;

/** 左上角的返回 */
const backArrow = (c, color) => text(c, "‹", 40, 120, { size: 60, font: FONT.ui, fill: color });

/** 名片上「朋友圈」那一行的中间，他的手指点在这里 */
export const MOMENTS_ROW = [300, 733];

/**
 * 爸爸手机上，她的名片：头像、他给她写的备注、昵称、账号、地区，下面是朋友圈、发消息这几行。
 * card.time 是手机上的时间，name 是备注，account、region 是账号和地区；mark 是框住「朋友圈」的黄框，见 guideBox。
 */
export function contactPage(c, card) {
  c.fillStyle = PAPER;
  c.fillRect(0, 0, SW, SH);
  c.fillStyle = "#fff";
  c.fillRect(0, 0, SW, 420);
  statusBar(c, { time: card.time, battery: 0.4, dark: true });
  socialIcon(c, "back", 44, 122, 34, "#111");
  socialIcon(c, "more", SW - 48, 122, 34, "#111");
  c.save();
  rr(c, 52, 206, 136, 136, 18);
  c.clip();
  c.fillStyle = "#e6e2da";
  c.fillRect(52, 206, 136, 136);
  herPortrait(c, 120, 274, 161);
  c.restore();
  c.strokeStyle = "rgba(0,0,0,0.08)";
  c.lineWidth = 2;
  rr(c, 52, 206, 136, 136, 18);
  c.stroke();
  const room = SW - 220 - 24;
  say(c, card.name, 220, 232, 44 * BIG, { color: "#111", weight: 700, room });
  [
    [WORDS.nickname, HER_NAME],
    [WORDS.account, card.account],
    [WORDS.region, card.region],
  ]
    .filter(([, words]) => words)
    .forEach(([label, words], i) =>
      say(c, label + words, 220, 296 + 40 * i, 22 * BIG, { color: "#888", room }),
    );
  // 一行白底的字，右边一个箭头，下面一道细线
  const row = (y, h, label, line = true) => {
    c.fillStyle = "#fff";
    c.fillRect(0, y, SW, h);
    say(c, label, 40, y + h / 2, 30 * BIG, { color: "#111" });
    socialIcon(c, "chevron", SW - 40, y + h / 2, 30, "#b2b2b2");
    if (line) {
      c.fillStyle = "#e5e5e5";
      c.fillRect(40, y + h - 1.5, SW - 40, 1.5);
    }
  };
  row(436, 100, WORDS.remark);
  row(536, 101, WORDS.permission, false);
  row(653, 160, WORDS.moments);
  guideBox(c, 16, 663, SW - 32, 140, card.mark);
  row(814, 100, WORDS.more, false);
  c.fillStyle = "#fff";
  c.fillRect(0, 930, SW, 216);
  c.fillStyle = "#e5e5e5";
  c.fillRect(0, 1037, SW, 1.5);
  const button = { color: LINK, weight: 700, align: "center" };
  const messageWide = say(c, WORDS.message, SW / 2 + 22, 984, 30 * BIG, button);
  bubbleIcon(c, SW / 2 - messageWide / 2 - 14, 984, 34, LINK);
  const callWide = say(c, WORDS.call, SW / 2 + 22, 1092, 30 * BIG, button);
  cameraIcon(c, SW / 2 - callWide / 2 - 34, 1092);
}

/** 「音视频通话」前面的小摄像机，x, y 是机身的中心 */
function cameraIcon(c, x, y) {
  c.strokeStyle = LINK;
  c.lineWidth = 3.5;
  c.lineJoin = "round";
  rr(c, x - 14, y - 12, 28, 24, 5);
  c.stroke();
  c.beginPath();
  c.moveTo(x + 16, y - 4);
  c.lineTo(x + 26, y - 10);
  c.lineTo(x + 26, y + 10);
  c.lineTo(x + 16, y + 4);
  c.closePath();
  c.stroke();
}

/** 空的朋友圈里，那条横线在屏幕上的高度 */
const LINE_Y = 760;

/**
 * 爸爸手机上，她的朋友圈：封面、名字、头像，下面什么都没有，只有一条横线。
 * time 是手机上的时间，name 是他给她写的备注，line 是横线画出来多少，0 到 1；
 * avatar、rule 是把头像、横线放到拖开以后的地方的函数，不写就在原地。
 */
export function blockedMoments(c, { time, name, line, avatar = inPlace, rule = inPlace }) {
  c.fillStyle = "#fff";
  c.fillRect(0, 0, SW, SH);
  const cover = c.createLinearGradient(0, 0, 0, 520);
  cover.addColorStop(0, "#a9b6c9");
  cover.addColorStop(1, "#7d8ba3");
  c.fillStyle = cover;
  c.fillRect(0, 0, SW, 520);
  statusBar(c, { time, battery: 0.4 });
  backArrow(c, "#fff");
  say(c, name, SW - 170, 500, 36 * BIG, { weight: 700, align: "right", room: SW - 210 });
  avatar(c, [SW - 90, 520], [120, 120], (k) => herAvatar(k, SW - 90, 520, 60));
  const drawn = clamp(line);
  if (drawn <= 0) return;
  rule(c, [SW / 2, LINE_Y], [420, 40], (k) => {
    k.save();
    k.strokeStyle = "#b9b9b9";
    k.lineWidth = 7;
    k.beginPath();
    k.moveTo(SW / 2 - 210 * drawn, LINE_Y);
    k.lineTo(SW / 2 - 18, LINE_Y);
    k.moveTo(SW / 2 + 18, LINE_Y);
    k.lineTo(SW / 2 + 210 * drawn, LINE_Y);
    k.stroke();
    k.fillStyle = "#b9b9b9";
    k.beginPath();
    k.arc(SW / 2, LINE_Y, 10, 0, Math.PI * 2);
    k.fill();
    k.restore();
  });
}

/** 爸爸那条评论在屏幕上的高度，点赞的人只有一行的时候 */
const COMMENT_Y = 1030;

/** 点赞的人，字的大小 */
const LIKES_SIZE = 26;

/** 点赞和评论怎么排：字都写在镜头推近时看得见的宽度里，点赞的人长了折行，下面的往下让 */
function repliesLayout(c, likes) {
  const wordsX = 150 + measure(c, `${SHE_CALLS_DAD}：`, 40, FONT.ui, 700);
  const right = Math.min(wordsX + WORDS_ROOM, SW - 60);
  const { size, rows } = fitLines(c, likes, LIKES_SIZE, [right - 184, LIKES_SIZE * 2.25], FONT.ui);
  const down = (rows.length - 1) * ROW * size;
  return {
    right, // 字写到这里为止
    likes: { size, rows },
    down, // 点赞下面的都往下让这么多
    dadY: COMMENT_Y + down, // 爸爸那条评论的高度
    wordsX, // 「多穿点」从这里写起
  };
}

/** 「多穿点」这几个字的中间在屏幕上的哪里，镜头对着它拉远。likes 是点赞的人，长了会把它往下推 */
export function dadCommentAt(c, likes) {
  const { wordsX, dadY } = repliesLayout(c, likes);
  return [wordsX + 60, dadY];
}

/**
 * 三年前她发的那条朋友圈：和室友的合照，底下是点赞、室友的评论和爸爸的「多穿点」。
 * post.time 是手机上的时间，words 是她写的话，date 是发出来的时间，likes 是点赞的人，comments 是室友的评论，一行一条；
 * mark 是爸爸那条评论外面的黄圈荡开到哪了，0 到 1；photo 是把合照放到拖开以后的地方的函数，不写就在原地；
 * people 是合照里能单独拖的她和室友，见 partyPhoto，不写就不能单独拖。
 */
export function momentPage(c, post) {
  c.fillStyle = "#fff";
  c.fillRect(0, 0, SW, SH);
  statusBar(c, { time: post.time, battery: 0.8, dark: true });
  say(c, WORDS.moments, SW / 2, 120, 32, { color: "#111", weight: 700, align: "center" });
  herAvatar(c, 70, 230, 40);
  say(c, HER_NAME, 130, 206, 30, { color: LINK, weight: 700, room: SW - 160 });
  say(c, post.words, 130, 256, 28, { color: "#111", room: SW - 160 });
  const photo = post.photo ?? inPlace;
  photo(c, [330, 496], [400, 400], (k) => partyPhoto(k, 130, 296, 400, 400, post.people));
  const { right, likes, down, dadY, wordsX } = repliesLayout(c, post.likes);
  const said = roseLines(c, WEAR_MORE, 40, right - wordsX);
  say(c, post.date, 130, 736, 24, { color: "#999", room: right - 130 });
  c.fillStyle = "#f3f3f5";
  rr(c, 130, 780, SW - 170, 330 + down + said.more, 10);
  c.fill();
  if (post.likes) {
    heartIcon(c, 160, 830, 26, LINK);
    likes.rows.forEach((row, i) =>
      say(c, row, 184, 830 + i * ROW * likes.size, likes.size, { color: LINK }),
    );
    c.fillStyle = "#e3e3e6";
    c.fillRect(130, 870 + down, SW - 170, 2);
  }
  // 室友的评论写在点赞和爸爸那条之间，条数多了就排紧一点
  const comments = post.comments.split("\n").filter(Boolean);
  const pitch = Math.min(50, 100 / comments.length);
  comments.forEach((words, i) =>
    say(c, words, 150, 895 + down + pitch * (i + 0.5), 0.56 * pitch, {
      color: "#111",
      room: right - 150,
    }),
  );
  say(c, `${SHE_CALLS_DAD}：`, 150, dadY, 40, { color: LINK, weight: 700 });
  const wide = said.rows.map((row, i) => {
    const rose = i === said.rows.length - 1;
    const y = dadY + i * ROW * said.size;
    return say(c, row, wordsX, y, said.size, { color: "#111", weight: 700, rose });
  });
  const boxWide = Math.max(360, wordsX - 140 + Math.max(...wide));
  pulseBox(c, 140, dadY - 40, boxWide, 80 + said.more, post.mark ?? 0);
}

/** 「不让他（她）看」那个开关的中心 */
export const TOGGLE_AT = [SW - 120, 470];

/** 她手机上，爸爸能不能看她朋友圈的那一页。hidden 是「不让他（她）看」打开了多少，0 到 1；time 是手机上的时间。 */
export function permissionPage(c, hidden, { time }) {
  c.fillStyle = PAPER;
  c.fillRect(0, 0, SW, SH);
  statusBar(c, { time, battery: 0.4, dark: true });
  backArrow(c, "#111");
  say(c, WORDS.who, SW / 2, 120, 32, { color: "#111", weight: 700, align: "center" });
  c.fillStyle = "#fff";
  c.fillRect(0, 230, SW, 130);
  dadAvatar(c, 80, 295, 80);
  say(c, SHE_CALLS_DAD, 140, 295, 36, { color: "#111", weight: 700 });
  c.fillStyle = "#fff";
  c.fillRect(0, 400, SW, 240);
  say(c, WORDS.hideMine, 40, 470, 34, { color: "#111" });
  say(c, WORDS.hideTheirs, 40, 590, 34, { color: "#111" });
  c.fillStyle = "#e6e6e6";
  c.fillRect(40, 530, SW - 40, 2);
  toggle(c, ...TOGGLE_AT, hidden);
  toggle(c, SW - 120, 590, 0);
}

/** 一个开关，中心在 x, y。on 从 0 到 1 是拨过去，过了一半变绿 */
function toggle(c, x, y, on) {
  const k = clamp(on);
  c.save();
  c.fillStyle = k > 0.5 ? GREEN : "#e2e2e2";
  rr(c, x - 50, y - 30, 100, 60, 30);
  c.fill();
  c.fillStyle = "#fff";
  c.shadowColor = "rgba(0,0,0,0.25)";
  c.shadowBlur = 6;
  c.beginPath();
  c.arc(x - 20 + 40 * k, y, 26, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** 键盘有多高 */
const KEYBOARD_H = 470;

/** 打字的那一条的上沿 */
const INPUT_Y = SH - KEYBOARD_H - 130;

/** 「发送」的中心 */
export const SEND_AT = [SW - 87, INPUT_Y + 65];

/** 聊天里字的大小，折成几行时每行多高，气泡里最多写多宽 */
const CHAT_SIZE = 34,
  CHAT_LINE = 46,
  CHAT_ROOM = 340;

/** 把一句话折成几行，每行不超过 CHAT_ROOM */
function chatLines(c, words) {
  const wide = (line) => measure(c, line, CHAT_SIZE, FONT.ui);
  if (wide(words) <= CHAT_ROOM) return [words];
  const lines = [""];
  for (const letter of words) {
    if (wide(lines.at(-1) + letter) > CHAT_ROOM) lines.push("");
    lines[lines.length - 1] += letter;
  }
  return lines;
}

/** 一条消息，上沿在 y：头像，和跟着字变大的气泡。item 的写法见 chatPage */
function chatItem(c, item, y, lines, high) {
  const lineWide = lines.map((line) => measure(c, line, CHAT_SIZE, FONT.ui));
  if (item.rose) lineWide[lines.length - 1] += CHAT_SIZE * 1.05;
  const wide = Math.max(...lineWide) + 48;
  const x = item.mine ? SW - 110 - wide : 110;
  const alpha = clamp(item.pop ?? 1);
  c.save();
  c.globalAlpha *= alpha;
  if (item.mine) herAvatar(c, SW - 60, y + high / 2, 34);
  else dadAvatar(c, 60, y + high / 2, 68);
  c.restore();
  (item.put ?? inPlace)(c, [x + wide / 2, y + high / 2], [wide, high], (k) => {
    k.save();
    k.globalAlpha *= alpha;
    k.fillStyle = item.mine ? "#95ec69" : "#fff";
    rr(k, x, y, wide, high, 12);
    k.fill();
    lines.forEach((line, i) => {
      const middle = y + 22 + CHAT_SIZE / 2 + CHAT_LINE * i;
      const rose = item.rose && i === lines.length - 1;
      say(k, line, x + 24, middle, CHAT_SIZE, { color: "#111", rose });
    });
    k.restore();
  });
}

/**
 * 她手机上和爸爸的聊天，下面是键盘。
 * chat.time 是手机上的时间，title 是对方的名字；items 是一条条消息，从上到下：
 * { text 说的话, mine 是不是她发的, rose 后面带不带玫瑰, pop 出来了多少（0 到 1）, put 放到拖开以后的地方的函数 }；
 * draft 是正在打的字，caret 是有没有光标，press 是「发送」按下去多少，0 到 1。
 */
export function chatPage(c, chat) {
  c.fillStyle = PAPER;
  c.fillRect(0, 0, SW, SH);
  const items = chat.items
    .filter((item) => item.text && (item.pop ?? 1) > 0)
    .map((item) => {
      const lines = chatLines(c, item.text);
      return { item, lines, high: CHAT_SIZE + 44 + CHAT_LINE * (lines.length - 1) };
    });
  // 消息多得放不下时往上滚，最后一条总在打字那一条的上面
  const all = items.reduce((sum, { item, high }) => sum + (high + 40) * (item.pop ?? 1), 0);
  let y = 250 - Math.max(0, 250 + all - 40 - (INPUT_Y - 20));
  for (const { item, lines, high } of items) {
    chatItem(c, item, y, lines, high);
    y += high + 40;
  }
  c.fillStyle = PAPER;
  c.fillRect(0, 0, SW, 170);
  statusBar(c, { time: chat.time, battery: 0.4, dark: true });
  backArrow(c, "#111");
  say(c, chat.title, SW / 2, 120, 34, { color: "#111", weight: 700, align: "center" });
  c.fillStyle = "#dcdcdc";
  c.fillRect(0, 168, SW, 2);
  // 打字的那一条
  c.fillStyle = "#f7f7f7";
  c.fillRect(0, INPUT_Y, SW, 130 + KEYBOARD_H);
  c.fillStyle = "#fff";
  rr(c, 30, INPUT_Y + 22, SW - 190, 86, 12);
  c.fill();
  const typed = chat.draft
    ? say(c, chat.draft, 50, INPUT_Y + 65, 32, { color: "#111", room: SW - 240 })
    : 0;
  if (chat.caret) {
    c.fillStyle = GREEN;
    c.fillRect(52 + typed, INPUT_Y + 45, 3, 42);
  }
  c.fillStyle = chat.draft ? GREEN : "#d8d8d8";
  rr(c, SW - 145, INPUT_Y + 30, 115, 70, 12);
  c.fill();
  if (chat.press > 0) {
    c.fillStyle = `rgba(0,0,0,${(0.2 * chat.press).toFixed(3)})`;
    rr(c, SW - 145, INPUT_Y + 30, 115, 70, 12);
    c.fill();
  }
  say(c, WORDS.send, ...SEND_AT, 30, { weight: 700, align: "center" });
  keyboard(c, SH - KEYBOARD_H);
}

/** 手机顶上落下来的一条消息。k 从 0 到 1 落下来；title 是谁发的，body 是说的话；big 是爸爸的手机，字大。 */
export function chatBanner(c, k, title, body, big = false) {
  if (k <= 0) return;
  const down = 1 - Math.pow(1 - clamp(k), 3);
  const f = big ? BIG : 1;
  const h = 150 * f;
  const y = -h + (70 + h) * down;
  c.save();
  c.shadowColor = "rgba(0,0,0,0.35)";
  c.shadowBlur = 24;
  c.fillStyle = "rgba(246,246,248,0.97)";
  rr(c, 18, y, SW - 36, h, 32);
  c.fill();
  c.shadowColor = "transparent";
  c.fillStyle = GREEN;
  rr(c, 40, y + h / 2 - 34 * f, 68 * f, 68 * f, 16);
  c.fill();
  c.fillStyle = "#fff";
  c.beginPath();
  c.ellipse(40 + 34 * f, y + h / 2, 22 * f, 18 * f, 0, 0, Math.PI * 2);
  c.fill();
  const x = 130 * f;
  say(c, title, x, y + h * 0.33, 30 * f, { color: "#111", weight: 700, room: SW - 120 - x });
  say(c, WORDS.now, SW - 44, y + h * 0.33, 22 * f, { color: "#888", align: "right" });
  say(c, body, x, y + h * 0.7, 32 * f, { color: "#222", room: SW - 38 - x });
  c.restore();
}
