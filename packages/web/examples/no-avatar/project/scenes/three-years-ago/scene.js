// 三年前，爸爸在她的朋友圈底下评论：多穿点。室友们笑了，她脸红了，把爸爸设成了「不让他看」。
import { dadCommentAt, momentPage, permissionPage, TOGGLE_AT } from "../../code/chat-app.js";
import { classmate } from "../../code/classmate.js";
import { dormLaugh } from "../../code/dorm-laugh.js";
import { easeInOut, filtered, oldFilm, oldScreenCut } from "../../code/draw.js";
import { aim, aimLerp, darkRound, drawPhone, halo, tap } from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { closeOnWords, herBannerScreen } from "../../code/message.js";
import { phoneBox } from "../../code/phone.js";
import { outOfScreen } from "../../code/screen-parts.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { BEAT, EV } from "../../code/timing.js";
import { dormBokeh, roomBokeh } from "../../code/world.js";

const she = person("she", "她", { who: "girl" });
const qi = classmate("qi", "阿琪");
const ya = classmate("ya", "小雅");
const cup = actor("cup", "她的杯子");
const laughs = actor("laughs", "笑声", {}, { sparse: true });
const phone = actor("phone", "她的手机");
const photo = actor("photo", "她和室友的合照");
const partyHer = person("partyHer", "她和室友合照里的她", { who: "girl" });
const photoQi = classmate("photoQi", "她和室友合照里的阿琪");
const photoYa = classmate("photoYa", "她和室友合照里的小雅");
const photoHer = person("photoHer", "她和男朋友合照里的她", { who: "girl" });
const photoHim = person("photoHim", "她和男朋友合照里的他");

/** 从现在闪回三年前，用这么多秒 */
const CUT = 2 * BEAT;

/** 闪到一半，三年前的画面开始动 */
const MEMORY_AT = EV.rewind + CUT / 2;

/** 镜头从手机上抬起来，看见宿舍里的三个人 */
const DORM_AT = MEMORY_AT + 1.35;

/** 又回到手机上，对着那个开关 */
const SWITCH_AT = EV.hide - 0.55;

/** 那时候宿舍里是暖的，手机屏幕的光也是暖的 */
const WARM_GLOW = "255,214,170";

/** 她三年前的手机：爸爸那句「多穿点」和刚才那条评论在画面的同一个地方、一样大，然后镜头拉远，看见整条朋友圈 */
function oldPost(c, abs) {
  const back = easeInOut(phase(abs, MEMORY_AT + 0.5, MEMORY_AT + 1.4));
  // 拉远以后不停下，还慢慢往后飘、歪一点，接到宿舍的镜头上
  const drift = phase(abs, MEMORY_AT + 1, MEMORY_AT + 1.35);
  dormBokeh(c, abs, 1 + 0.25 * (1 - back) - 0.03 * drift);
  const close = closeOnWords(dadCommentAt(c, aq.param("likes")));
  const whole = {
    cx: 540,
    cy: 900 - 14 * drift,
    s: 0.95 * (1 - 0.035 * drift),
    rot: -0.012 * drift,
  };
  const place = aimLerp(close, whole, back);
  phone(c, ...phoneBox(place), (k) => {
    halo(k, place, 0.8, WARM_GLOW);
    const loose = outOfScreen();
    drawPhone(k, abs, place, (p) =>
      momentPage(p, {
        time: aq.param("postTime"),
        words: aq.param("post"),
        date: aq.param("date"),
        likes: aq.param("likes"),
        comments: aq.param("comments"),
        mark: phase(abs, MEMORY_AT + 0.55, MEMORY_AT + 1.3),
        photo: loose.hold(photo),
        people: { her: partyHer, qi: photoQi, ya: photoYa },
      }),
    );
    loose.draw(k);
  });
}

/** 像老放映机一样闪几下，从现在的手机闪到三年前的手机，「多穿点」停在原地 */
function flashBack(c, abs) {
  oldScreenCut(
    c,
    abs,
    (abs - EV.rewind) / CUT,
    (k) => {
      roomBokeh(k, abs, { dark: 0.85 });
      const place = closeOnWords();
      const people = { her: photoHer, him: photoHim, down: 170 }; // 镜头推到底，照片里只看得见他们的头
      phone(k, ...phoneBox(place), (q) =>
        drawPhone(q, abs, place, (p) => herBannerScreen(p, abs, people)),
      );
    },
    (k) => oldPost(k, abs),
  );
}

/** 她打开「不让他（她）看」：镜头慢慢凑近那个开关，按下去的一刻停住，周围的暖色褪掉，暗下来 */
function shutHimOut(c, abs) {
  const near = easeInOut(phase(abs, SWITCH_AT, EV.hide - 0.02));
  const click = abs < EV.hide ? 0 : Math.exp(-(abs - EV.hide) / 0.07);
  const cold = easeInOut(phase(abs, EV.hide + 0.02, EV.hide + 0.5));
  const at = aimLerp({ cx: 540, cy: 930, s: 1 }, aim(300, 500, 540, 830, 1.24), near);
  const place = { ...at, s: at.s * (1 + 0.012 * click) };
  const fade = `saturate(${(1 - 0.75 * cold).toFixed(3)}) brightness(${(1 - 0.35 * cold).toFixed(3)})`;
  filtered(c, fade, (k) => dormBokeh(k, abs), "cold dorm");
  const box = phoneBox(place);
  phone(c, ...box, (k) => {
    halo(k, place, 0.8 * (1 - 0.6 * cold), WARM_GLOW);
    const hidden = phase(abs, EV.hide - 0.05, EV.hide + 0.12);
    drawPhone(k, abs, place, (p) => permissionPage(p, hidden, { time: aq.param("switchTime") }), {
      touches: [tap(abs, EV.hide, ...TOGGLE_AT)],
    });
  });
  darkRound(c, 0.6 * cold, ...carried(c, phone, box[0], [place.cx, place.cy - 120]));
}

/** 三年前的那一晚，蒙着一层老胶片：朋友圈、宿舍里的笑声、那个开关 */
function memory(c, abs) {
  const inDorm = abs >= DORM_AT && abs < SWITCH_AT;
  oldFilm(
    c,
    abs,
    (k) => {
      if (abs < DORM_AT) oldPost(k, abs);
      else if (inDorm) dormLaugh(k, abs, DORM_AT, { she, qi, ya, phone, cup, laughs });
      else shutHimOut(k, abs);
    },
    "film",
    inDorm ? 0.68 : 1,
  );
}

stage(EV.rewind, (ctx, abs) => {
  if (abs < EV.rewind + CUT) flashBack(ctx, abs);
  else memory(ctx, abs);
});
