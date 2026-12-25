// 今晚那条动态下面，那个号的新评论：评论区、弹下来的提醒、手机的震动，还有看它们时镜头对着哪里。
import { ACCENT, WORDS } from "./app-words.js";
import { easeInOut } from "./draw.js";
import { aim } from "./lens.js";
import { clamp, phase } from "./math.js";
import { PHOTOS } from "./photos.js";
import { say } from "./screen-parts.js";
import { FIRST_ACCOUNT, HER_TIME, NEW_COMMENTS, SNOW_POST } from "./story.js";
import { EV } from "./timing.js";
import { BANNER, commentBanner, INBOX_AT, postPage, yellowBox } from "./video-app.js";

/** 退开一点，看得见整部手机：手机的中心、大小、歪多少 */
export const WHOLE_PHONE = { cx: 540, cy: 960, s: 0.95, rot: -0.02 };

/** 她看到第一条评论，觉得奇怪：镜头凑近，歪着一点 */
export const PUZZLED = () => ({ ...aim(300, 880, 556, 800, 1.58), rot: 0.055 });

/**
 * 最新一条评论的提醒，从屏幕上边弹下来，右上角的红圈里是第几条。things 里 banner 是能拖的提醒，box 是能拖的黄框；
 * mark 是框住提醒的黄框，都可以不给。
 */
export function newBanner(p, abs, { banner, box } = {}, mark) {
  const count = NEW_COMMENTS.filter((each) => abs >= each.at).length;
  if (count === 0) return;
  const { at, text: body } = NEW_COMMENTS[count - 1];
  const shown = phase(abs, at, at + 0.2);
  const note = { name: FIRST_ACCOUNT, body, rose: true, details: true };
  commentBanner(p, shown, note, banner, (k) => {
    // 红圈刚来时大一点，再缩回去
    const swell = 1 + 0.25 * (1 - phase(abs, at, at + 0.15));
    k.save();
    k.translate(540, -88 + 208 * (1 - Math.pow(1 - clamp(shown), 3)));
    k.scale(swell, swell);
    k.fillStyle = ACCENT;
    k.beginPath();
    k.arc(0, 0, 26, 0, Math.PI * 2);
    k.fill();
    say(k, String(count), 0, 1, 30, { weight: 700, align: "center" });
    k.restore();
    if (mark) yellowBox(k, BANNER, mark, box);
  });
}

/** 每来一条评论，手机震一下：来的那一刻是 1，0.3 秒里退到 0 */
export const newBuzz = (abs) =>
  NEW_COMMENTS.reduce(
    (most, { at }) => Math.max(most, abs > at ? 1 - clamp((abs - at) / 0.3) : 0),
    0,
  );

/** 她今晚发的动态和下面的新评论。mark 是框住第一条评论的黄框；things 里 banner、box 是能拖的提醒和黄框，可以不给。 */
export function postWithComment(p, abs, mark, things = {}) {
  postPage(p, {
    ...SNOW_POST,
    time: HER_TIME,
    photo: PHOTOS.snow,
    likes: 0,
    details: true,
    showComments: true,
    mark,
    box: things.box,
    comments: NEW_COMMENTS.slice(0, 2).map(({ text, at }) => ({
      name: FIRST_ACCOUNT,
      text,
      ago: WORDS.justNow,
      pop: phase(abs, at, at + 0.15),
    })),
  });
  newBanner(p, abs, things);
}

/** 框住第一条评论的黄框：镜头甩到的时候荡开一圈，她读着的时候淡一点，一直留着 */
export function commentGuide(abs) {
  const land = EV.comments + 0.1;
  return {
    ring: phase(abs, land, land + 0.42),
    a: phase(abs, land, land + 0.08) * (1 - 0.45 * easeInOut(phase(abs, 1.25, 1.7))),
    gap: 10,
  };
}

/** 手机背后虚着的房间，跟着镜头移一点 */
export const roomShift = (place) => [
  (place.cx - WHOLE_PHONE.cx) * 0.2,
  (place.cy - WHOLE_PHONE.cy) * 0.2,
];

/** 她点「互动消息」的手指：换到消息列表前按下去，列表滑进来时抬起 */
export function inboxTouch(abs) {
  const at = EV.inbox;
  const k = clamp((abs - (at - 0.1)) / 0.05) * (1 - clamp((abs - (at + 0.02)) / 0.08));
  return { x: INBOX_AT[0], y: INBOX_AT[1], k };
}
