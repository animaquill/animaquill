// 他慢慢解锁，点开聊天软件，点进女儿的朋友圈：只有一条横线。
import { boothFront } from "../../code/booth.js";
import { blockedMoments, contactPage, MOMENTS_ROW } from "../../code/chat-app.js";
import { blurred, camera, easeInOut, easeOut } from "../../code/draw.js";
import { appWindow, CHAT_AT, homeScreen } from "../../code/home-screen.js";
import { COLD_HALO, drawPhone, halo, lerpRgb, phoneVignette, tap, WARM } from "../../code/lens.js";
import { phase } from "../../code/math.js";
import { phoneBox, SH, SW } from "../../code/phone.js";
import { outOfScreen, slide } from "../../code/screen-parts.js";
import { actor, carried, person, stage } from "../../code/stage.js";
import { DAD_CALLS_HER, DATE_LINE, LOCK_TIME } from "../../code/story.js";
import { EV } from "../../code/timing.js";
import { dadLockText, wallpaperPhoto } from "../../code/wallpaper.js";

const phone = actor("phone", "他的手机");
const avatar = actor("avatar", "朋友圈里她的头像");
const line = actor("line", "那条横线");
const youngDad = person("youngDad", "锁屏照片里年轻的爸爸", { who: "dad" });
const littleShe = person("littleShe", "锁屏照片里小时候的她", { who: "girl" });

/** 壁纸：年轻的他抱着小时候的她 */
const wallpaper = (c) => wallpaperPhoto(c, 0, 0, SW, SH, { dad: youngDad, she: littleShe });

/** 手机在画面的这里 */
const PHONE = { cx: 540, cy: 900, s: 1 };

/** 他老了，动作慢：解锁以后过多少秒，拇指才往上推，推多久 */
const SWIPE_AFTER = 0.22,
  SWIPE_FOR = 0.62;

/** 点「朋友圈」的时刻 */
const TAP_AT = EV.emptyLine - 0.32;

/** 主屏幕，壁纸压暗一点。press 是「聊天」按下去多少，0 到 1 */
function hisHome(p, abs, press) {
  homeScreen(p, abs, {
    time: LOCK_TIME,
    press,
    art: (q) => {
      wallpaper(q);
      q.fillStyle = "rgba(0,0,0,0.22)";
      q.fillRect(0, 0, SW, SH);
    },
  });
}

/** 解锁：时间和日期跟着拇指往上走，淡掉，主屏幕从稍大一点缩回原位。up 是推上去多少，0 到 1 */
function unlocking(p, abs, up, press) {
  p.save();
  blurred(p, 6 * Math.sin(Math.PI * Math.min(1, up * 1.3)), wallpaper, "wallpaper");
  p.fillStyle = `rgba(0,0,0,${(0.12 + 0.1 * up).toFixed(3)})`;
  p.fillRect(0, 0, SW, SH);
  p.restore();
  const home = easeOut(phase(up, 0.25, 1));
  if (home > 0) {
    const larger = 1.12 - 0.12 * home;
    p.save();
    p.globalAlpha *= home;
    p.translate(SW / 2, SH / 2);
    p.scale(larger, larger);
    p.translate(-SW / 2, -SH / 2);
    hisHome(p, abs, press);
    p.restore();
  }
  dadLockText(p, {
    time: LOCK_TIME,
    date: DATE_LINE,
    open: easeOut(phase(abs, EV.unlock + 0.06, EV.unlock + 0.24)),
    lift: up,
  });
}

/** 屏幕里演的：解锁，点开聊天软件，她的名片，点进朋友圈。hope 是他盼了多少；loose 见 outOfScreen */
function screen(p, abs, hope, loose) {
  const swipe = EV.unlock + SWIPE_AFTER;
  const up = easeInOut(phase(abs, swipe, swipe + SWIPE_FOR));
  const app = easeOut(phase(abs, EV.openChat + 0.04, EV.openChat + 0.28));
  if (app < 1) {
    const press =
      phase(abs, EV.openChat - 0.06, EV.openChat) *
      (1 - phase(abs, EV.openChat + 0.04, EV.openChat + 0.12));
    if (up < 1) unlocking(p, abs, up, press);
    else hisHome(p, abs, press);
  }
  const time = LOCK_TIME;
  const card = (q) =>
    contactPage(q, {
      time,
      name: DAD_CALLS_HER,
      account: aq.param("account"),
      region: aq.param("region"),
      mark: {
        a: easeInOut(phase(abs, EV.openChat + 0.45, TAP_AT - 0.1)),
        gap: 12 - 4 * hope,
        thump: Math.sin(Math.PI * phase(abs, TAP_AT - 0.04, TAP_AT + 0.2)),
      },
    });
  const moments = (q) =>
    blockedMoments(q, {
      time,
      name: DAD_CALLS_HER,
      line: easeOut(phase(abs, EV.emptyLine, EV.emptyLine + 0.18)),
      avatar: loose.hold(avatar),
      rule: loose.hold(line),
    });
  appWindow(p, app, CHAT_AT, (q) => slide(q, (abs - TAP_AT - 0.02) / 0.22, card, moments));
}

/** 他的手指：慢慢往上推，点「聊天」，点「朋友圈」 */
function touches(abs) {
  const from = EV.unlock + SWIPE_AFTER - 0.02,
    to = from + 0.58;
  return [
    {
      x: 300,
      y: 1230 - 620 * easeInOut(phase(abs, from, to)),
      k: abs > from - 0.04 && abs < to + 0.04 ? 1 : 0,
    },
    tap(abs, EV.openChat, ...CHAT_AT),
    tap(abs, TAP_AT, ...MOMENTS_ROW),
  ];
}

stage(EV.unlock, (ctx, abs) => {
  // 盼着：离朋友圈越近，镜头凑得越快，光越暖。看见横线：停一下，往后退、往下沉，颜色灰掉
  const hope = Math.pow(phase(abs, EV.unlock, TAP_AT + 0.25), 2.2);
  const fall = easeInOut(phase(abs, EV.emptyLine + 0.25, EV.takeCare + 0.05));
  const bright = (0.72 + 0.16 * hope - 0.36 * fall).toFixed(3),
    vivid = (1 - 0.6 * fall).toFixed(3);
  blurred(
    ctx,
    9,
    (c) => boothFront(c, abs, { lonely: true }),
    "booth",
    1,
    "source-over",
    ` brightness(${bright}) saturate(${vivid})`,
  );
  ctx.save();
  const zoom = (1 + 0.17 * hope) * (1 - 0.2 * fall);
  // 镜头对着「朋友圈」那一行
  const row = PHONE.cy + MOMENTS_ROW[1] - SH / 2;
  camera(ctx, PHONE.cx, row, zoom, 0.025 * fall, 0, 120 * fall);
  const box = phoneBox(PHONE);
  phone(ctx, ...box, (c) => {
    halo(c, PHONE, 1 + 0.35 * hope - 0.55 * fall, lerpRgb(COLD_HALO, WARM, hope * (1 - fall)));
    const loose = outOfScreen();
    drawPhone(c, abs, PHONE, (p) => screen(p, abs, hope, loose), {
      old: true,
      touches: touches(abs),
    });
    loose.draw(c);
  });
  ctx.restore();
  phoneVignette(ctx, 0.55 * fall, ...carried(ctx, phone, box[0], [540, 1000]));
});
