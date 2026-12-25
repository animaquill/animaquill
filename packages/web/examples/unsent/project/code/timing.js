// 节拍和剧情时刻：画面上每件事发生在第几秒（全片时间）。想把某个动作或切换提前、推后，来这里改。
// 时间轴上的片段和音效是按同样的时刻摆的，改了这里要一起挪。

/** 这首歌每分钟多少拍。 */
export const BPM = 117.39;

/** 一拍多少秒。 */
export const BEAT = 60 / BPM;

/** 第 0 拍在第几秒 */
export const BEAT0 = 0.0737;

/** 第 k 拍（从 0 数，可以是半拍）在第几秒。 */
export const beatAt = (k) => BEAT0 + k * BEAT;

/** 离上一拍过了几秒。 */
export const sinceBeat = (abs) => abs - beatAt(Math.floor((abs - BEAT0) / BEAT));

/** 每一拍上是 1，然后很快落下去；decay 越大落得越快。 */
export const pulse = (abs, decay = 7) => Math.exp(-decay * sinceBeat(abs));

/** 第 n 小节（从 0 数）从哪一秒开始，一小节 4 拍。 */
export const BAR = (n) => beatAt(n * 4);

/** 全片长度，秒 */
export const END = 57.0;

/**
 * 一段聊天，两边各看一遍：他以为她只回「嗯」是不喜欢他，其实她每个「嗯」后面都删掉了一整段话。
 * 单个数是那一刻的秒数，两个数是 [开始, 结束]。硬切和带音效的动作大多落在半拍上（半拍约 0.256 秒）。
 */
export const EV = {
  sent: beatAt(0), // 0.07 他把一大段发出去，屏幕的光在脸上一跳，他屏住呼吸等
  whip1: beatAt(1.5), // 0.84 镜头顺着他的视线往下甩到手机上
  typing1: [beatAt(2), beatAt(2.5)], // 1.10–1.35 手机上第一次出现「对方正在输入...」
  typing2: [beatAt(3), beatAt(3.5)], // 1.61–1.86 第二次出现
  um1: beatAt(3.5), // 1.86 她的「嗯」到了
  hisFace: beatAt(5.5), // 2.88 切到他的脸
  scrollUp: [beatAt(8.5), beatAt(9.5)], // 4.42–4.93 往上翻到七月的聊天，停在那里
  tapAvatar: beatAt(12), // 6.21 点七月那句「我最喜欢草莓牛奶了」旁边她的头像
  pagePush: [6.3, 6.65], // 她的动态页滑进来
  memIn: beatAt(15), // 7.74 镜头扎进照片，像老放映机一样闪进他的回忆（8.25 闪完）
  turn1: beatAt(17), // 8.76 课上，她回过头来
  hide1: beatAt(18), // 9.27 马上用课本挡住脸
  classFace: beatAt(19), // 9.79 切到他的脸，低头看手里的牛奶
  bell: BAR(5), // 10.30 铃响
  milkOffer: beatAt(20.5), // 10.55 他把草莓牛奶递过去
  flee: beatAt(21.5), // 11.06 她被小美一把拉着跑了
  milkLeft: beatAt(23), // 11.83 牛奶放在她空了的课桌上
  type1: [BAR(6), beatAt(26)], // 12.34–13.36 回到晚上，他打一大段话
  del1: [beatAt(26), beatAt(27)], // 13.36–13.87 全部删掉
  type2: [beatAt(27), beatAt(28)], // 13.87–14.39 只打一句「以后不打扰你了」
  send1: beatAt(29.5), // 15.15 发出去
  room: beatAt(30), // 15.41 他的房间，手机扣在被子上
  lampOff: beatAt(31.5), // 16.17 关灯
  mirrorEnd: beatAt(42), // 21.54 黑屏上他的倒影结束，屏幕又亮起来
  typingA: [beatAt(44.5), beatAt(45)], // 22.82–23.07 他盯着「嗯」时，标题栏出现「对方正在输入...」
  typingB: [beatAt(45.5), beatAt(46)], // 23.33–23.59 又出现一次，然后没有了
  powerOff: beatAt(48.5), // 24.86 一下滑动关机，屏幕黑掉
  blanket: beatAt(49), // 25.12 把被子拉过头顶
  muffle: [beatAt(50), beatAt(51.5)], // 25.63–26.40 在被子底下
  leaveRoom: beatAt(51.5), // 26.40 镜头从他的窗户退出他的房间
  hisLightOff: beatAt(53), // 27.16 他的窗灯灭了
  herWindow: [beatAt(53.5), 28.1], // 穿过街道，飞进唯一还亮着的那扇窗
  twist: 28.1, // 28.10 她的房间：她也在哭
  hesitate: beatAt(58), // 29.72 她的手机：一大段话已经打好，留时间给观众读
  pressSend: beatAt(61), // 31.25 拇指按在「发送」上不松开，所以一直没发出去
  toHome: beatAt(62.5), // 32.02 把聊天划走，回到桌面，接着进她的回忆
  ding2: beatAt(64.5), // 33.04 回忆两小时前：他那一大段到了她手机上
  type3: [beatAt(65.5), beatAt(66.5)], // 33.55–34.06 她打一段很长、很高兴的回复
  friendNote: beatAt(66.5), // 34.06 小美的消息弹出来
  openNote: beatAt(67.5), // 34.57 她点开，看到「回个嗯就行」
  backToHim: beatAt(69.5), // 35.60 回到和他的聊天，回复还在输入框里
  del3: [beatAt(70), beatAt(70.5)], // 35.85–36.11 全部删掉
  send2: beatAt(71), // 36.36 只发一个「嗯」，画面停在这个字上
  umHold: beatAt(73), // 37.39 停留结束，切到那天的课上
  hide2: beatAt(73), // 37.39 课本举起来
  peek: beatAt(74), // 37.90 她从课本上面偷看他
  afterClass: beatAt(75), // 38.41 放学后她回来拿那盒草莓牛奶
  now: beatAt(77), // 39.43 回到现在
  wiped: beatAt(77.5), // 39.69 擦掉眼泪
  phoneAgain: beatAt(78), // 39.94 又拿起手机，停在桌面上
  openApp: beatAt(78.5), // 40.20 点开聊天应用，里面还是那段没发的话
  type4: [beatAt(79), 42.35], // 40.45–42.35 她改这段话，加上「其实，我喜欢你」
  send3: beatAt(84), // 43.01 整段话终于发出去
  late1: beatAt(85.5), // 43.77 过了一会儿，她又发一条
  late2: beatAt(86.5), // 44.29 再过一会儿，发最后一条，之后手机屏幕睡着了
  nightFalls: beatAt(87.5), // 44.80 切到窗外：街对面的两扇窗
  herLightOff: BAR(22), // 45.05 她的灯也灭了，夜晚慢慢变成早上
  intoHis: [beatAt(89.5), beatAt(90.5)], // 45.82–46.33 镜头从窗户进他的房间，天亮了
  boot: beatAt(91), // 46.59 手机开机
  um2: BAR(23), // 47.10 她的三条消息接连落在锁屏上（隔四分之一拍）
  tapNote: beatAt(93), // 47.61 他点第一条，聊天打开在她那一大段上
  read: beatAt(95), // 48.63 切到他的脸
  joy: BAR(24), // 49.14 他反应过来，笑着哭出来
  reply: beatAt(97.5), // 49.91 切到他的手机，收发消息一个镜头拍到底
  type6: [beatAt(98), 50.55], // 50.17–50.55 打「我也是」
  send5: beatAt(99), // 50.67 发出去
  type7: [beatAt(99.5), beatAt(101.5)], // 50.93–51.95 打「那周末一起去图书馆？」
  send6: beatAt(102), // 52.21 发出去
  typingC: [beatAt(102.5), beatAt(104)], // 52.46–53.23 「对方正在输入...」，这一次等到了回答
  um3: beatAt(104), // 53.23 「嗯！！」
  heart: beatAt(104.5), // 53.49 一颗心冒出来
  outside: beatAt(107), // 54.76 早晨阳光里的那条街，一直到片尾
};
