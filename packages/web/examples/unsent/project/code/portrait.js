// 黑屏上映出来的他，正好叠在她头像的脸上。两个镜头都要用：一个推近屏幕，一个从倒影接到他真的脸。
import { easeOut } from "./draw.js";
import { phase, smooth } from "./math.js";
import { beatAt, EV } from "./timing.js";

/** 从手机切到他的脸 */
export const FACE_FROM = beatAt(34);

/** 从他的脸切到她的头像，铺满画面 */
export const PORTRAIT_FROM = beatAt(36);

/** 她的头像和他的倒影，脸都在屏幕的这个高度（屏幕坐标），都是这么大 */
export const FACE_ON_SCREEN = 470;

export const FACE_SIZE = 1.15;

/** 那张脸停在画面的这个高度 */
export const FACE_ON_FRAME = 780;

/** 这一刻手机放到多大：先慢慢推近她的脸，黑屏以后再推一把，越推越慢 */
export const portraitScale = (abs) =>
  1.72 +
  0.1 * smooth(phase(abs, PORTRAIT_FROM, 19.33)) +
  0.23 * easeOut(phase(abs, 19.6, EV.mirrorEnd));
