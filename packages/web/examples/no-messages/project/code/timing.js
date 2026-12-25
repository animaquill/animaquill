// 节拍和剧情时刻，时间都是全片的秒数。要改某件事在画面上什么时候发生，来这里改。
// 场景画面跟着这里走；歌、音效和字幕是时间线上另外的片段，不会跟着动。

/** 这首歌每分钟多少拍。 */
export const BPM = 115;

/** 一拍多少秒。 */
export const BEAT = 60 / BPM;

/** 第一拍在 0.265 秒。 */
export const BEAT0 = 0.265;

/** 第 k 拍（从 0 数，可以是半拍）在第几秒。 */
export const beatAt = (k) => BEAT0 + k * BEAT;

/** abs 这一刻离上一拍过了几秒。 */
export const sinceBeat = (abs) => abs - beatAt(Math.floor((abs - BEAT0) / BEAT));

/** 跟着拍子跳的量：每一拍上是 1，然后很快落下去，decay 越大落得越快。 */
export const pulse = (abs, decay = 7) => Math.exp(-decay * sinceBeat(abs));

/** 剧情里的每个时刻。切镜头、发出声音的动作都在拍子上。 */
export const EV = {
  // 独自过生日
  tilt: beatAt(3), // 1.83 镜头往下甩，落成俯拍的书桌
  wake: beatAt(4.5), // 2.61 点亮手机
  phone: beatAt(6), // 3.40 手机铺满画面
  pull: beatAt(6.5), // 3.66 下拉刷新
  zero: beatAt(8), // 4.44 通知仍是 0 条，镜头凑近
  tick: beatAt(10), // 5.48 23:58 跳到 23:59
  off: beatAt(12.5), // 6.79 按侧键，屏幕黑下去，映出他的脸
  rewind: beatAt(15), // 8.09 画面像老放映机一样闪，进回忆
  // 今天上午（他记得的样子）
  memory: beatAt(16), // 8.61 走廊
  corridorReplay: 9.1, // 后来重放走廊，从这里放起
  notice: beatAt(17), // 9.14 阿杰看见他了
  hood: beatAt(20), // 10.70 他抬手去戴兜帽
  hoodOn: 11.33, // 兜帽扣到头上
  away: beatAt(22), // 11.74 从背后看他走进教室
  laugh: beatAt(24), // 12.79 教室里
  slipReplay: 12.98, // 后来重放教室，从这里放起
  slap: beatAt(25), // 13.31 阿杰捂住自己的嘴
  burst: beatAt(25) + 0.14, // 13.45 教室里的人笑起来
  close: beatAt(28), // 14.87 同学围上来，四周暗下去
  // 回家的路上
  bakery: 17.0837, // 蛋糕店的橱窗
  walk: beatAt(36), // 19.05 他独自走在回家路上
  chat: beatAt(40), // 21.13 手机上的班级群
  typing: [21.5087, 23.0587], // 打字的起止
  send: beatAt(44), // 23.22 发送
  fail: beatAt(45.5), // 24.00 红色的感叹号
  failGone: 25.2587, // 大字「发送失败」消失
  easeBack: [25.2087, 25.6087], // 镜头从感叹号上退回来的起止
  remove: beatAt(48), // 25.31 长按那条消息
  keyboardDown: 25.6087, // 键盘收起
  menu: [25.5587, 25.7587], // 长按菜单淡入的起止
  menuHot: 25.9587, // 点到「删除」
  menuGone: [26.1087, 26.2087], // 菜单淡出的起止
  erase: [26.1587, 26.5587], // 那条消息从群里消失的起止
  // 23:58
  desk: beatAt(51), // 26.87 回到书桌
  match: beatAt(53), // 27.92 火柴碰到蜡烛
  hatOn: 28.8087, // 派对帽出现在他头上
  wish: beatAt(56), // 29.48 许个愿吧
  eyesShut: 30.2087, // 他闭上眼
  wishHint: [30.3087, 30.5087], // 「许个愿吧」淡出的起止
  wishWrite: [30.5087, 31.6087], // 愿望那行字一个个写出来的起止
  blow: 31.8587, // 吹蜡烛
  out: 32.2087, // 灭了
  smokeGone: 33.6087, // 烛烟散完
  wishGone: 33.4087, // 黑暗里那行愿望淡完
  // 飞行模式
  dark: beatAt(64), // 33.66 黑暗里拿起手机
  swipe: beatAt(65), // 34.18 下拉控制中心
  torch: beatAt(66), // 34.70 打开手电筒
  snap: beatAt(67), // 35.22 他看见了飞行模式
  thumbBack: 36.2087, // 拇指从屏幕上收回
  face: [36.2287, 37.0287], // 他的脸和「!?」出现的起止
  tap: beatAt(71), // 37.31 关掉飞行模式，颜色回来了
  flood: beatAt(72), // 37.83 99+
  replay: beatAt(74), // 38.87 重放走廊
  unmaskCorridor: beatAt(75), // 39.40 三张脸露出来
  replayClass: beatAt(76), // 39.92 重放教室
  unmaskClass: beatAt(77), // 40.44 同学的脸露出来
  real: beatAt(78), // 40.96 妈妈的消息，窗外有光
  // 楼下
  window: beatAt(80), // 42.00 走到窗边
  lookDown: beatAt(82), // 43.04 往下看：他们都在
  lookUp: beatAt(86), // 45.13 从楼下看他的窗
  door: beatAt(88), // 46.18 他冲出楼门
  splat: beatAt(89), // 46.70 蛋糕砸在脸上
  laughOut: beatAt(91), // 47.75 他也笑了
  party: beatAt(92), // 48.27 大合影
  confetti: 49.0587, // 又一阵彩带
  blowOut: beatAt(95), // 49.83 一口气吹灭
  // 发送成功
  thanks: beatAt(96), // 50.35 回到班级群，他打字道谢
  sent: beatAt(98), // 51.40 发送成功
  replies: [beatAt(99), beatAt(100), beatAt(101)], // 51.92、52.44、52.96 回复一条条来
  prompts: beatAt(102), // 53.48 手机退后，让出结尾提示的位置
  end: beatAt(108), // 56.61 全黑
};

/**
 * 一直在晃、在闪的东西按这个时间算：手持镜头、眨眼、烛光、手电、手绘线的抖动。从回家的路上起往后错开 64 拍，
 * 后半段就和前半段晃得不一样。剧情时刻不用它。
 */
export const idle = (abs) => (abs < EV.bakery ? abs : abs + 64 * BEAT);
