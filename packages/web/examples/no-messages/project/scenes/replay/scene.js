// 今天的两段回忆重放一遍，这一次看见同学们的脸：走廊里他们在藏横幅，教室里他们在笑阿杰差点说漏嘴。
import { classmate } from "../../code/classmate.js";
import { corridorScene } from "../../code/corridor.js";
import { easeOut, flash, oldFilm } from "../../code/draw.js";
import { classLaughs } from "../../code/laugh.js";
import { phase, smooth } from "../../code/math.js";
import { bigNote, FROM_MONITOR, FROM_YU } from "../../code/messages.js";
import { actor, person, stage } from "../../code/stage.js";
import { NAME } from "../../code/story.js";
import { EV } from "../../code/timing.js";

/** 走廊和教室里能挪的人和东西，用法见 corridorScene 和 classLaughs */
const cast = {
  he: person("he", "他", { wears: "hood" }),
  monitor: classmate("monitor", NAME.monitor),
  jie: classmate("jie", NAME.jie),
  bun: classmate("bun", "扎丸子头的同学"),
  liu: classmate("liu", NAME.liu),
  bob: classmate("bob", "短头发的同学"),
  cap: classmate("cap", "戴帽子的同学"),
  banner: actor("banner", "横幅"),
  gift: actor("gift", "礼物盒"),
  balloon: actor("balloon", "金色的数字气球"),
  jiePhone: actor("jiePhone", `${NAME.jie}的手机`),
  bubble: actor("bubble", "说到一半的蛋糕气泡"),
  laughsLeft: actor("laughsLeft", "左边的笑声", {}, { sparse: true }),
  laughsRight: actor("laughsRight", "右边的笑声", {}, { sparse: true }),
};

/** 盖在回忆上面的那条消息 */
const note = actor("note", "顶上的大通知");

/** 重放回忆里的哪一段：走廊从阿杰看见他之前放起，教室从阿杰说话放起，都比原来慢一点 */
const REPLAY = {
  corridor: {
    from: EV.corridorReplay,
    length: 0.68,
    message: FROM_MONITOR,
    reveal: EV.unmaskCorridor,
  },
  classroom: { from: EV.slipReplay, length: 0.92, message: FROM_YU, reveal: EV.unmaskClass },
};

/** 旧电影的颗粒和竖线只留这么多：这一次是真的 */
const FILM = 0.45;

/** 先是走廊，再是教室；上面盖着说出真相的那条消息，同学脸上的叉一下子揭开 */
stage(EV.replay, (ctx, abs) => {
  const inClass = abs >= EV.replayClass;
  const { from, length, message, reveal } = inClass ? REPLAY.classroom : REPLAY.corridor;
  const start = inClass ? EV.replayClass : EV.replay;
  const then = from + length * phase(abs, start, inClass ? EV.real : EV.replayClass);
  const revealed = smooth(phase(abs, reveal, reveal + 0.28));
  const memory = (c) => {
    if (inClass) classLaughs(c, then, cast, revealed);
    else corridorScene(c, then, cast, revealed);
  };
  oldFilm(ctx, abs, memory, "film", FILM);
  bigNote(ctx, message, inClass ? easeOut(phase(abs, start, start + 0.18)) : 1, note);
  if (inClass) flash(ctx, 0.45 * (1 - phase(abs, start, start + 0.12)));
});
