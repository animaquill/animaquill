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
  pants: "#3a3940", // 裤子
  pantsDark: "#28272d", // 裤子的暗处
  shoe: "#1f1d1f", // 鞋
  sole: "#ebe6da", // 鞋底
  eyeWhite: "#f7f3ea", // 眼白
  iris: "#3a2a1f", // 眼珠
  irisLight: "#7a5839", // 眼珠里的亮光
};

/** 她 */
export const HER = {
  skin: "#f6e1c3", // 皮肤
  skinShade: "#ecc9a0", // 皮肤的阴影
  skinDeep: "#d6a87a", // 耳朵里、手指缝
  hair: "#3e2a22", // 头发
  hairDark: "#2a1b15", // 头发的暗处
  hairLight: "#7a5646", // 头发的高光
  cardigan: "#efdcb8", // 开衫
  cardiganDark: "#d2b98c", // 开衫的暗处
  blouse: "#fbfaf6", // 衬衫
  skirt: "#2f3d5c", // 裙子
  skirtDark: "#222c44", // 裙子的暗处
  sock: "#f4f2ec", // 袜子
  loafer: "#5a3a28", // 皮鞋
  brow: "#4a3226", // 眉毛
  clip: "#ffcf33", // 向日葵发夹的花瓣
  clipHeart: "#7a4a24", // 花心
};

/** 每种字用哪款字体，后面的管前面没有的字 */
export const FONT = {
  en: '"Gochi Hand", "Noto Sans SC"', // 手写英文
  marker: '"Permanent Marker", "Gochi Hand", "ZCOOL KuaiLe"', // 马克笔，中文用圆圆的那种
  cn: '"ZCOOL KuaiLe", "Noto Sans SC"', // 圆圆的中文
  pen: '"Long Cang", "Ma Shan Zheng"', // 红笔、铅笔写的字
  ui: '"Noto Sans SC"', // 手机界面
};

// 龙藏体只带了红笔写过的这些字。
const PEN_HAS = "一下为么了人什台天学它掉放明月样点瑕疵的要见赞这";

/** 红笔写 words 用的字体：有龙藏体没带的字，整句换成马善政毛笔，不让一句话里有两种笔迹。 */
export const penFont = (words) =>
  [...words].every((each) => !/\p{Script=Han}/u.test(each) || PEN_HAS.includes(each))
    ? FONT.pen
    : '"Ma Shan Zheng"';
