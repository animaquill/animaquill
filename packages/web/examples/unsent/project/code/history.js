// 他翻聊天记录的那一段：从今晚一路往上翻到七月，点开她的头像，看她的朋友圈。
// 「翻到七月」整个是它；「今天的物理课」一开头的转场里也还是它。
import { fitPhoto, photoPoint, SELFIE_FACE, selfiePhoto } from "./album.js";
import { bubbleAt, chatScreen, scrollFor } from "./chat.js";
import { backOut, smearV } from "./draw.js";
import { momentsScreen, postPhoto } from "./her-profile.js";
import { hisBokeh } from "./his-room.js";
import { aim, aimLerp, drawPhone, kick, phoneBox, tapAt, vignette, whip } from "./lens.js";
import { phase, smooth } from "./math.js";
import { SH, SW } from "./phone.js";
import { hisNightChat, HISTORY, inWin, MILK_LINE } from "./story.js";
import { BAR, EV } from "./timing.js";

/** 翻到七月以后，第一行时间停在这么高，正好在标题栏下面 */
const JULY_Y = 154;

/** 他要点的那条消息，下沿最低停在这里，再低就被输入框挡住 */
const ABOVE_INPUT = 1128;

/** 朋友圈的照片裁成正方形，竖着留住这个位置：三张脸和杯子都在 */
const PHOTO_KEEP = 0.45;

/** 镜头从这一刻起冲进照片，越来越快 */
const RUSH = 7.45;

/** 红圈从什么时候画到什么时候 */
const CIRCLE = [6.95, 7.3];

/** 她在七月说喜欢草莓牛奶的那一条，是第几条 */
const milkIndex = HISTORY.findIndex((it) => it.text === MILK_LINE);

/** 要往上翻多少，才停在七月。前面的话改长了也看得见他要点的那一条 */
function julyScroll(c) {
  const view = hisNightChat(EV.scrollUp[1]);
  const top = scrollFor(c, view, 0, JULY_Y);
  const milk = bubbleAt(c, { ...view, scroll: top }, milkIndex);
  return milk ? Math.min(top, top + ABOVE_INPUT - 34 - milk.y - milk.h) : top;
}

/** 往上翻了 scroll，停在七月时，草莓牛奶那一条旁边她的头像在屏幕的哪里 */
function julyAvatar(c, scroll) {
  const view = hisNightChat(EV.scrollUp[1], { scroll });
  return [56, (bubbleAt(c, view, milkIndex)?.y ?? 900) + 34];
}

/** 朋友圈的照片里，她的脸在屏幕的哪里 */
function faceInPost(c) {
  const { x, y, w, h } = postPhoto(c);
  return photoPoint(x, y, w, h, ...SELFIE_FACE, 0.5, PHOTO_KEEP);
}

/**
 * 这一刻手机摆在哪里，镜头跟着他的动作走：
 *   往上翻的时候凑近一点，像在找什么；停在七月时弹近，从上往下慢慢读，靠向他要点的头像；
 *   她的朋友圈滑进来，镜头弹回去看整条，几乎不动；最后越来越快地冲进照片里她的脸。
 */
function placement(c, abs, avatar) {
  const read = aim(300, 640, 540, 960, 1.0);
  const look = smooth(phase(abs, ...EV.scrollUp));
  let p = aimLerp(read, aim(300, 640, 540, 940, 1.12), look);
  const land = backOut(phase(abs, EV.scrollUp[1] - 0.06, EV.scrollUp[1] + 0.22));
  const drift = smooth(phase(abs, EV.scrollUp[1] + 0.22, EV.tapAvatar - 0.3));
  const julyTop = aim(300, 600, 540, 900, 1.7, -0.015);
  const julyEnd = aim(300, 880, 540, 840, 1.78, -0.01);
  p = aimLerp(p, aimLerp(julyTop, julyEnd, drift), land);
  // 靠向头像，点下去震一下
  const toTap = smooth(phase(abs, EV.tapAvatar - 0.3, EV.tapAvatar));
  p = aimLerp(p, aim(avatar[0] + 140, avatar[1] - 20, 500, 860, 1.84, -0.01), 0.35 * toTap);
  p = { ...p, s: p.s * (1 + 0.012 * kick(abs, EV.tapAvatar, 0.1)) };
  // 朋友圈滑进来。写的话多一行，照片往下一行，镜头也往下
  const lower = postPhoto(c).y - 596;
  const onPost = backOut(phase(abs, EV.pagePush[0] - 0.02, EV.pagePush[1] + 0.06));
  const post = aim(170, 960 + lower, 450, 1000, 1.28, 0);
  const hold = smooth(phase(abs, EV.pagePush[1] + 0.06, RUSH));
  p = aimLerp(p, aimLerp(post, aim(200, 950 + lower, 470, 990, 1.28 * 1.05, 0), hold), onPost);
  const rush = Math.pow(phase(abs, RUSH, EV.memIn), 2.2);
  return aimLerp(p, aim(...faceInPost(c), 540, 880, 2.6), rush);
}

/** 屏幕里：聊天往上翻到 july；点了头像以后，她的朋友圈从右边滑进来盖住聊天。friends 是照片里能拖的人 */
function screen(c, abs, july, friends) {
  const push = smooth(phase(abs, ...EV.pagePush));
  if (push < 1) {
    const scroll = july * smooth(phase(abs, ...EV.scrollUp));
    c.save();
    c.translate(-SW * 0.3 * push, 0);
    chatScreen(c, abs, hisNightChat(abs, { scroll }));
    if (push > 0) {
      c.fillStyle = `rgba(0,0,0,${(0.35 * push).toFixed(3)})`;
      c.fillRect(0, 0, SW, SH);
    }
    c.restore();
  }
  if (push > 0) {
    const selfie = (k) => selfiePhoto(k, friends);
    c.save();
    c.translate(SW * (1 - push), 0);
    momentsScreen(c, {
      mark: smooth(phase(abs, ...CIRCLE)),
      photo: (k, x, y, w, h) => fitPhoto(k, x, y, w, h, selfie, 0.5, PHOTO_KEEP),
    });
    // 滑进来的一页，左边的影子
    c.fillStyle = "rgba(0,0,0,0.35)";
    c.fillRect(-14, 0, 14, SH);
    c.restore();
  }
}

/** 这一刻按在屏幕上的拇指：一下一下往下划，翻上去；然后点她的头像 */
function thumb(abs, avatar) {
  if (inWin(abs, EV.scrollUp)) {
    const f = ((abs - EV.scrollUp[0]) * 3.4) % 1;
    return { x: 420, y: 520 + f * 420, touch: f < 0.8 ? 1 : 0 };
  }
  return tapAt(abs, EV.tapAvatar, ...avatar);
}

/** 场景没有给手机时，照原样画 */
const still = (c, at, size, draw) => draw(c);

/**
 * 画这一段。能拖的由场景建好传进来，没给的照原样画：phone 是他的手机（actor），
 * she、mei、qi 是她发的照片里的三个人（她是 person，两个朋友是 classmate）。
 */
export function shotHistory(c, abs, { phone = still, she, mei, qi } = {}) {
  const [off, trail] = whip(abs, BAR(2), -900, 0.13, 0.22);
  const july = julyScroll(c);
  const avatar = julyAvatar(c, july);
  const p = placement(c, abs, avatar);
  const sad = smooth(phase(abs, EV.pagePush[1], RUSH));
  smearV(
    c,
    (k) => {
      hisBokeh(k, abs, {
        shift: [0, off * 0.2 + (p.cy - 960) * 0.12],
        dark: 0.25 + 0.2 * sad,
        zoom: 1 + 0.25 * smooth(phase(abs, EV.pagePush[0], EV.memIn)),
      });
      k.save();
      k.translate(0, off);
      phone(k, ...phoneBox(p), (q) =>
        drawPhone(q, abs, p, (s) => screen(s, abs, july, { she, mei, qi }), {
          thumbs: [thumb(abs, avatar)],
        }),
      );
      k.restore();
    },
    trail,
    "whipToHistory",
  );
  // 他看着那条朋友圈，四周暗下来
  vignette(c, 0.3 * sad, 540, 960, 420, 1200);
}
