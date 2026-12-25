// 他第二个号的那条评论「多穿点」：弹在她手机上的样子，和镜头推近它时停在哪里。
// 她看着手机的时候用，画面从这句话闪回三年前的时候也用，两处对得上才接得住。
import { aim } from "./lens.js";
import { phase } from "./math.js";
import { couplePhoto } from "./photos.js";
import { MESSAGE_TIME, SECOND_ACCOUNT, WEAR_MORE, WEEKEND_POST } from "./story.js";
import { EV } from "./timing.js";
import { commentBanner, postPage } from "./video-app.js";

/** 评论那几个字的正中间，在屏幕里的位置（屏幕宽 600、高 1280） */
const BANNER_WORDS = [200, 194];

/** 镜头推到底，「多穿点」从左边的第一个字起，看得见的有这么宽，连后面的玫瑰。话写长了就在这里面折行 */
export const WORDS_ROOM = 258;

/** 镜头推到底，屏幕上的 at 那一点停在画面正中偏上，手机放大 2.6 倍。两部手机的「多穿点」都停在这里，闪回才接得住 */
export const closeOnWords = (at = BANNER_WORDS) => aim(...at, 540, 760, 2.6);

/**
 * 她的手机屏幕：她和男朋友的合照，评论从上面弹下来。banner 是能拖的提醒（actor），her、him 是照片里能拖的她和他
 * （person），down 是他们的框有多长，见 cafeCouplePhoto。都可以不给。
 */
export function herBannerScreen(p, abs, { banner, her, him, down } = {}) {
  postPage(p, {
    time: MESSAGE_TIME,
    photo: couplePhoto({ her, him, down }),
    caption: WEEKEND_POST.caption,
    ago: WEEKEND_POST.ago,
  });
  const shown = phase(abs, EV.message + 0.1, EV.message + 0.35);
  const note = { name: SECOND_ACCOUNT, body: WEAR_MORE, rose: true, room: WORDS_ROOM };
  commentBanner(p, shown, note, banner);
}
