// 节拍和剧情时刻，全片的时间，单位秒。要改某件事在画面上什么时候发生，来这里改。
// 时间轴上的片段、音效和字幕是按同样的时刻摆的，不会自己跟着变，要一起挪。

/** 这首歌每分钟多少拍。 */
export const BPM = 124.59;

/** 一拍多少秒。 */
export const BEAT = 60 / BPM;

/** 第一拍在 0.009 秒。 */
export const BEAT0 = 0.009;

/** 第 k 拍（从 0 数，可以是半拍）在第几秒。 */
export const beatAt = (k) => BEAT0 + k * BEAT;

/** 剧情里的每个时刻。切镜头、发出声音的动作都在拍子上。 */
export const EV = {
  // 她的手机，02:47
  buzz: beatAt(0.17), // 0.09 她手里的手机一震，第一条评论来了
  comments: beatAt(2), // 0.97 镜头甩到手机上，看见那条评论
  second: beatAt(3), // 1.45 第二条评论落下来
  inbox: beatAt(4), // 1.94 甩到消息列表，一路划下去全是他
  third: beatAt(6.5), // 3.14 第三条评论从屏幕上面弹下来
  herFace: beatAt(8), // 3.86 甩到她的脸
  account: beatAt(10), // 4.82 甩到他的主页，点开「关注」
  recoil: beatAt(14), // 6.75 他只关注了她一个，镜头猛地一退
  block: beatAt(15), // 7.23 打开菜单，拉黑
  relief: beatAt(19.5), // 9.40 她坐在床上，松一口气
  lampOff: beatAt(21), // 10.12 伸手关灯
  litAgain: beatAt(22.5), // 10.84 从上面看床，扣着的手机又亮了
  newAccount: beatAt(25.5), // 12.29 手机近景：换了个号又来一条
  // 穿过雪夜
  pullOut: beatAt(29), // 13.97 镜头从手机退出她的窗户
  fly: 14.32, // 楼开始化成地图，往另一座城飞
  aboveMap: 14.5, // 楼全化完了，只剩地图
  crash: 15.657, // 冲进岗亭的灯光，他的手机迎面撞过来
  // 同一时刻，他的手机，02:49
  arrive: 15.877, // 镜头停在他的手机上：她和男朋友的合照
  miss: 17.55, // 两根手指把照片放大到她的脸
  booth: beatAt(38), // 18.31 镜头往后退：岗亭里他一个人
  sigh: 19.943, // 他看向窗外，叹了口气
  desk: beatAt(44), // 21.20 镜头甩到桌面，手机平放着
  padUp: beatAt(44.25), // 21.32 手写键盘滑出来
  minute: beatAt(48.5), // 23.37 屏幕上的 02:49 跳到 02:50
  dim: beatAt(50), // 24.09 屏幕变暗
  sleep: 24.545, // 屏幕自己熄了，黑屏里映出他的脸
  wake: 25.838, // 他点亮屏幕，锁屏是年轻的他抱着小时候的她
  pullBack: beatAt(55), // 26.50 镜头退开，手机拿到眼前
  unlock: beatAt(56.5), // 27.22 往上划，慢慢解锁
  openChat: beatAt(59), // 28.42 点开聊天软件
  emptyLine: 29.87, // 她的朋友圈里只有一条横线
  takeCare: beatAt(64), // 30.83 他在评论框里写：多穿点
  // 她的手机，02:52
  message: beatAt(67), // 32.27 她蒙在被子里，手机亮了
  phoneOn: 32.285, // 手机的光照到她身上
  readIt: beatAt(68.5), // 33.00 镜头推近那句「多穿点」
  // 三年前
  rewind: beatAt(69.5), // 33.48 画面像老放映机一样闪，进回忆
  hide: 37.491, // 她点开「不让他看」
  // 现在
  tears: beatAt(79), // 38.05 她哭了，伸手拿手机
  allow: beatAt(82), // 39.50 甩到那个开关
  toggle: beatAt(83), // 39.98 关掉「不让他看」
  reply: beatAt(84), // 40.46 她给爸爸打字
  sendReply: beatAt(85.5), // 41.18 发出去
  hisPhone: beatAt(86), // 41.42 他桌上的手机
  hisBanner: beatAt(86.5), // 41.67 她的消息落下来
  hisFace: beatAt(87.5), // 42.15 他的脸
  snow: beatAt(92), // 44.31 从窗口退出来，雪夜里的岗亭
  ask: 45, // 结尾的问题出来，它后面压暗一条
  tap: 45.25, // 双击点赞，第一下
  like: 45.42, // 第二下，爱心弹出来
};

/** 他回消息时，手指在这几拍上点屏幕。 */
export const TAPS = [92.5, 93.5, 94.5, 95.5].map(beatAt);

/** 全片结束。 */
export const END = 46.6;
