// 全片的样子：人物的颜色、描边、字体。改这里，每个镜头一起变。

/** 描边的墨色 */
export const INK = "#17161a";

/** 他 */
export const HIM = {
  skin: "#f3dcae", // 皮肤
  skinShade: "#e4c592", // 皮肤的阴影
  skinDeep: "#cfa873", // 耳朵里、手指缝
  hair: "#7a5a2b", // 头发
  hairDark: "#4f3a1a", // 头发的暗处
  hairLight: "#a07a45", // 头发的高光
  hoodie: "#2e6f96", // 帽衫
  hoodieDark: "#22536f", // 帽衫的暗处
  tee: "#f4f2ea", // 里面的白 T 恤
  eyeWhite: "#f7f3ea", // 眼白
  iris: "#3a2a1f", // 眼珠
  irisLight: "#7a5839", // 眼珠里的亮光
  uni: "#f3f4f1", // 校服的白
  uniSh: "#d3d9e2", // 校服白的暗处
  uniBlue: "#2f63b0", // 校服的蓝
  uniBlueDk: "#214a87", // 校服蓝的暗处
};

/** 她 */
export const HER = {
  skin: "#f6e1c3", // 皮肤
  skinShade: "#ecc9a0", // 皮肤的阴影
  hair: "#3e2a22", // 头发
  hairDark: "#2a1b15", // 头发的暗处
  hairLight: "#7a5646", // 头发的高光
  pajamas: "#f3b6c4", // 睡衣
  pajamasDark: "#d98ca0", // 睡衣的暗处
  pajamasTrim: "#fff4f6", // 睡衣的滚边
  cardigan: "#efdcb8", // 开衫
  cardiganDark: "#d2b98c", // 开衫的暗处
  blouse: "#fbfaf6", // 衬衫
  brow: "#4a3226", // 眉毛
  clip: "#ffcf33", // 向日葵发夹的花瓣
  clipHeart: "#7a4a24", // 花心
};

/** 别的地方用到的颜色 */
export const COLOR = {
  red: "#e8343c", // 提醒用的红
};

/** 每种字用哪款字体，后面的管前面没有的字 */
export const FONT = {
  en: '"Gochi Hand", "Noto Sans SC"', // 手写英文
  marker: '"Permanent Marker", "Gochi Hand", "ZCOOL KuaiLe"', // 马克笔，中文用圆圆的那种
  cn: '"ZCOOL KuaiLe", "Noto Sans SC"', // 圆圆的中文
  pen: '"Long Cang", "Ma Shan Zheng"', // 手写的字
  ui: '"Noto Sans SC"', // 手机界面
};

/** 龙藏体只带了片子里写过的这些字 */
const PEN_HAS = "一下了你别囡夜巡常录忘想我打日月查次正爸班生电角记话转逻雪";

/** 手写 words 用的字体：有龙藏体没带的字，整句换成马善政毛笔，不让一句话里有两种笔迹。 */
export const penFont = (words) =>
  [...words].every((each) => !/\p{Script=Han}/u.test(each) || PEN_HAS.includes(each))
    ? FONT.pen
    : '"Ma Shan Zheng"';
