// 同一个班级群，他打了「谢谢你们。」，这一次发出去了，回复一条一条跳出来。身后，派对还在继续。
import { classmate, HANDS_UP } from "../../code/classmate.js";
import {
  backOut,
  bloom,
  blurred,
  bokehDisc,
  camera,
  easeInOut,
  fillBg,
  flash,
  glow,
  H,
  handheld,
  W,
  writeOn,
} from "../../code/draw.js";
import { buildingEntrance } from "../../code/entrance.js";
import { bokeh } from "../../code/light.js";
import { FONT, INK } from "../../code/look.js";
import { phase, smooth } from "../../code/math.js";
import { popWords } from "../../code/messages.js";
import { CAST, drawPerson } from "../../code/people.js";
import {
  chatScreen,
  glassGlare,
  phone,
  phoneButtons,
  phoneSize,
  SH,
  SW,
} from "../../code/phone.js";
import { actor, aside, cutAt, stage } from "../../code/stage.js";
import { CLASS, CLASS_SIZE, NAME } from "../../code/story.js";
import { EV, idle } from "../../code/timing.js";
import { fingerAt, touchDot } from "../../code/touch.js";

/** 他的手机：聊天和它照亮的一圈 */
const hisPhone = actor("phone", "他的手机");

/** 弹在画面上的「发送成功」 */
const sentWords = actor("sent", "「发送成功」");

/** 身后跳着的同学：谁、长什么样、头在哪里。先写的在后面 */
const FRIENDS = [
  [classmate("monitor", NAME.monitor), CAST.monitor, [170, 700]],
  [classmate("liu", NAME.liu), CAST.a, [390, 640]],
  [classmate("bob", "短头发的同学"), CAST.e, [720, 660]],
  [classmate("bun", "扎丸子头的同学"), CAST.d, [940, 720]],
  [classmate("jie", NAME.jie), CAST.jie, [860, 990]],
  [classmate("yu", NAME.yu), CAST.yu, [220, 1010]],
];

/** 群里的头像：三个人都露着脸在笑 */
const AVATARS = {
  jie: { ...CAST.jie, x: 0, face: "laugh" },
  monitor: { ...CAST.monitor, x: 0, face: "smile" },
  yu: { ...CAST.yu, x: 0, face: "smile" },
};

/** 右手拇指：[时刻, 屏幕上的 x, y, 按下去多少]。先在键盘上点三下，再点「发送」 */
const THUMB = [
  [EV.thanks, 470, 1236, 0.2],
  [EV.thanks + 0.2, 330, 918, 0],
  [EV.thanks + 0.27, 330, 918, 1],
  [EV.thanks + 0.36, 330, 918, 0],
  [EV.thanks + 0.44, 450, 1010, 1],
  [EV.thanks + 0.53, 450, 1010, 0],
  [EV.thanks + 0.61, 380, 1102, 1],
  [EV.thanks + 0.7, 380, 1102, 0],
  [EV.sent - 0.14, 542, 799, 0],
  [EV.sent - 0.02, 542, 799, 1],
  [EV.sent + 0.12, 542, 799, 1],
  [EV.sent + 0.34, 470, 1236, 0.2],
  [EV.end, 470, 1236, 0.2],
];

/** 键盘弹出来时，输入框在屏幕的这个高度 */
const INPUT_Y = 799;

/** 身后虚着的派对：单元门、彩灯，和跳着的同学们 */
function partyBehind(ctx, abs) {
  blurred(
    ctx,
    10,
    (c) => {
      c.save();
      camera(c, 540, 900, 1.15);
      buildingEntrance(c, abs);
      FRIENDS.forEach(([friend, looks, [x, y]], i) => {
        const jump = Math.abs(Math.sin(idle(abs) * 8 + i)) * -12;
        const up = i % 2 === 1; // 一半人举着手
        const pose = friend.mood({
          ...looks,
          x: 0,
          face: "laugh",
          arms: up ? "up" : "laugh",
          body: "full",
          tilt: Math.sin(idle(abs) * 10 + i) * 0.06,
        });
        const draw = (k) => drawPerson(k, x, y + jump, 0.72, pose);
        friend(c, [x, y], 0.72, draw, up ? HANDS_UP : 720);
      });
      c.restore();
    },
    "bg",
  );
  ctx.fillStyle = "rgba(24,14,22,0.3)";
  ctx.fillRect(-60, -60, W + 120, H + 120);
}

/** 派对的光：门厅的暖光、一串彩灯，都虚成光斑 */
function partyLights(ctx, abs) {
  const colors = ["255,205,120", "255,150,190", "150,215,255", "255,226,160"];
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  glow(ctx, 540, 620, 980, "rgba(255,196,120,0.2)");
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    bokehDisc(
      ctx,
      -40 + t * 1160,
      180 + 70 * Math.sin(t * Math.PI) + Math.sin(idle(abs) * 0.7 + i) * 6,
      36 + 10 * Math.sin(i * 2.1),
      colors[i % 4],
      0.22 * (0.8 + 0.2 * Math.sin(idle(abs) * 2 + i)),
    );
  }
  ctx.restore();
  bokeh(ctx, abs, 16, 601, 0.9, ["255,205,130", "255,160,190", "255,236,190"]);
}

/** 这一刻手机屏幕上的班级群，删空了的消息不出现 */
function classGroup(c, abs) {
  const words = aq.param("message");
  const sent = abs >= EV.sent;
  const says = (who, id) => ({ from: NAME[who], text: aq.param(id), avatar: AVATARS[who] });
  const messages = [says("jie", "jieAsks"), says("monitor", "monitorSays")];
  if (sent) messages.push({ me: true, text: words });
  const replies = [
    says("jie", "jieReplies"),
    says("monitor", "monitorReplies"),
    says("yu", "yuReplies"),
  ];
  messages.push(...replies.filter((_, i) => abs >= EV.replies[i]));
  chatScreen(c, {
    status: { time: aq.param("time"), airplane: false },
    title: `${CLASS} (${CLASS_SIZE})`,
    messages: messages.filter((message) => message.text !== ""),
    input: sent ? "" : writeOn(words, phase(abs, EV.thanks + 0.25, EV.sent - 0.2)),
    caret: !sent && Math.floor(idle(abs) * 3) % 2 === 0,
    keyboard: !sent,
  });
}

/** 屏幕上蹭到的一道奶油，刚才蛋糕砸在脸上留下的 */
function creamSmear(c) {
  c.save();
  c.globalAlpha = 0.6;
  c.fillStyle = "#fff4f6";
  c.beginPath();
  c.ellipse(SW - 96, 300, 64, 24, -0.6, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "rgba(255,156,195,0.8)";
  c.beginPath();
  c.ellipse(SW - 116, 312, 22, 9, -0.6, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** 手机。镜头在他打字时凑近输入框，发出去就退开；回复来一条，手机跳一下。away 是手机退后多少，0 到 1 */
function phoneInFront(ctx, abs, away) {
  const near =
    easeInOut(phase(abs, EV.thanks, EV.sent - 0.15)) *
    (1 - easeInOut(phase(abs, EV.sent, EV.sent + 0.45)));
  const bump = EV.replies.reduce(
    (sum, t) => sum + (abs > t ? Math.exp(-(abs - t) * 10) * Math.sin((abs - t) * 30) * 5 : 0),
    0,
  );
  const [hx, hy, hr] = handheld(abs, 4, 16);
  const s = 0.8 - 0.28 * away,
    cx = 540 + hx,
    cy = 760 + 200 * away + hy + bump,
    rot = -0.02 + hr;
  const view = (draw) => {
    ctx.save();
    camera(ctx, 540, cy + (INPUT_Y - SH / 2) * s, 1 + 0.12 * near);
    hisPhone(ctx, [cx, cy], phoneSize(s), draw);
    ctx.restore();
  };
  // 先说好手机在镜头里的哪里，它照亮的一圈才跟着它挪
  aside(() => {
    view(() => {});
    hisPhone(ctx, [cx, cy], phoneSize(s), (c) => glow(c, cx, cy, 700, "rgba(255,220,150,0.2)"));
  });
  view((c) => {
    phoneButtons(c, cx, cy, s, rot);
    phone(c, cx, cy, s, rot, (screen) => {
      classGroup(screen, abs);
      creamSmear(screen);
      glassGlare(screen, hx);
      if (aq.param("message") !== "") touchDot(screen, fingerAt(abs, THUMB));
    });
  });
}

stage(EV.thanks, (ctx, abs) => {
  // 手机往后、往下退，上面留给片尾的提问
  const away = smooth(phase(abs, EV.prompts - 0.25, EV.prompts + 0.15));
  fillBg(ctx, "#141a3a");
  partyBehind(ctx, abs);
  partyLights(ctx, abs);
  phoneInFront(ctx, abs, away);
  if (abs >= EV.sent && away < 1) {
    ctx.save();
    ctx.globalAlpha = 1 - away;
    popWords(ctx, sentWords, aq.param("sent"), 840, 380, {
      size: 60,
      font: FONT.cn,
      fill: "#7ee081",
      stroke: INK,
      lw: 12,
      tilt: 0.1,
      pop: backOut(phase(abs, EV.sent, EV.sent + 0.25)),
      halo: (c) => glow(c, 0, 0, 160, "rgba(126,224,129,0.35)"),
    });
    ctx.restore();
  }
  // 从派对的暖光里进来，最后黑下去
  flash(ctx, 0.6 * (1 - phase(abs, EV.thanks, EV.thanks + 0.25)), "#fff1d0");
  const end = cutAt(EV.end);
  flash(ctx, smooth(phase(abs, end - 0.6, end)), "#000");
  bloom(ctx, 0.22);
});
