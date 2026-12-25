// 全片的音效：纸、笔、手机、脚步，每种都从正弦和噪声合成。
// 最下面的 SOUNDS 是配方，一种声音一格；上面是配方里用的几样材料。
import { seeded } from "../../code/math.js";

const { PI, exp, floor, min, sign, sin, tanh } = Math;

const TAU = PI * 2;

aq.sound(({ frames, sampleRate: rate, seed, params }) => {
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  /** 每处噪声有自己的种子；片段的种子换了，它们一起换。 */
  const noiseFrom = (own) => seeded(own + (seed || 0) * 1000);

  // -------------------------------------------------------------- 材料
  /** 从 at 秒起加进 length 秒的声音，pan 是左右，−1 到 1。 */
  function add(at, length, wave, gain = 1, pan = 0) {
    const from = floor(at * rate);
    const count = min(floor(length * rate), frames - from);
    const toLeft = gain * min(1, 1 - pan);
    const toRight = gain * min(1, 1 + pan);
    for (let i = 0; i < count; i += 1) {
      const x = wave(i / rate);
      left[from + i] += x * toLeft;
      right[from + i] += x * toRight;
    }
  }
  const attack = (t, length = 0.004) => min(1, t / length);
  /** 从 0 鼓起来再落回 0。 */
  const swell = (t, length) => sin((PI * t) / length);

  /** 闷一点的噪声，bright 从 0 到 1 越来越亮。 */
  function noise(own, bright) {
    const random = noiseFrom(own);
    let a = 0;
    let b = 0;
    return () => {
      a += bright * (random() * 2 - 1 - a);
      b += bright * (a - b);
      return b;
    };
  }
  /** 闷响：落地、拍上、撞门。 */
  function thud(at, hz, gain, length, own) {
    const dust = noise(own, 0.08);
    const wave = (t) => {
      const body = sin(TAU * (hz + 40 * exp(-t * 30)) * t) * exp(-t * 14);
      return attack(t, 0.002) * (body + dust() * 2.5 * exp(-t * 30));
    };
    add(at, length, wave, gain);
  }
  /** 小金属片。 */
  function tink(at, hz, gain) {
    const wave = (t) =>
      attack(t, 0.001) *
      (sin(TAU * hz * t) * 0.6 + sin(TAU * hz * 2.76 * t) * 0.3 + sin(TAU * hz * 5.4 * t) * 0.12) *
      exp(-t * 14);
    add(at, 0.4, wave, gain);
  }
  /** 铃，pitch 是高几倍。 */
  function ding(at, gain, pitch) {
    const wave = (t) =>
      attack(t) *
      (sin(TAU * 1046 * pitch * t) * 0.6 * exp(-t * 5) +
        sin(TAU * 2093 * pitch * t) * 0.25 * exp(-t * 9));
    add(at, 0.9, wave, gain);
  }
  /** 手机里的提示音，decay 越大收得越快。 */
  function tone(at, hz, length, gain, decay, pan = 0) {
    const wave = (t) =>
      attack(t, 0.003) * (sin(TAU * hz * t) * 0.7 + sin(TAU * hz * 2 * t) * 0.2) * exp(-t * decay);
    add(at, length, wave, gain, pan);
  }
  /** 手机贴着手震。 */
  function buzz(at, length, gain) {
    const wave = (t) =>
      tanh(3 * sin(TAU * 165 * t)) *
      (0.6 + 0.4 * sin(TAU * 28 * t)) *
      (min(1, t / 0.02) * min(1, (length - t) / 0.04));
    add(at, length, wave, gain);
  }
  /** 一阵风：翻页、摘墨镜，越来越亮。 */
  function swish(at, length, own, gain, bright) {
    const random = noiseFrom(own);
    let a = 0;
    let b = 0;
    const wave = (t) => {
      const u = t / length;
      const k = 0.02 + bright * u;
      a += k * (random() * 2 - 1 - a);
      b += k * (a - b);
      return b * 3 * sin(PI * u);
    };
    add(at, length, wave, gain);
  }
  /** 从 from 赫兹滑到 to 赫兹。 */
  function slide(from, to, length, gain) {
    let turn = 0;
    const wave = (t) => {
      turn += (TAU * (from + (to - from) * (t / length))) / rate;
      return sin(turn) * swell(t, length);
    };
    add(0, length, wave, gain);
  }
  /** 一把撒在左右的高音，every 秒一颗。 */
  function sprinkle(own, count, start, every, low, range, length, decay) {
    const random = noiseFrom(own);
    for (let k = 0; k < count; k += 1)
      tone(start + k * every, low + random() * range, length, 0.05, decay, random() * 1.4 - 0.7);
  }

  // -------------------------------------------------------------- 配方
  const SOUNDS = {
    /** 报纸滑过来，0.89 秒时拍平。拍平那一下很响，整段做轻到 0.7 才不会削平，片段的音量补回来。 */
    报纸拍上镜子() {
      const paper = noise(11, 0.5);
      const slap = noise(12, 0.7);
      const slides = (t) => paper() * (0.3 + 0.7 * (t / 0.86)) * (1 + 0.5 * sin(t * 90)) * 1.4;
      add(0, 0.86, slides, 0.16 * 0.7);
      add(0.89, 0.14, (t) => slap() * exp(-t * 38) * 3, 0.5 * 0.7);
      thud(0.89, 120, 0.32 * 0.7, 0.22, 13);
    },
    /** 床单在空中抖开，0.5 秒时落下。 */
    抖开床单() {
      const cloth = noise(161, 0.25);
      const land = noise(163, 0.12);
      add(0, 0.5, (t) => cloth() * swell(t, 0.5) * (0.7 + 0.3 * sin(TAU * 13 * t)) * 2.2, 0.3);
      swish(0.02, 0.36, 162, 0.22, 0.45);
      add(0.5, 0.3, (t) => land() * exp(-t * 12) * 3, 0.32);
      thud(0.5, 70, 0.12, 0.2, 164);
    },
    /** 四笔。 */
    红笔画圈() {
      for (let k = 0; k < 4; k += 1) {
        const felt = noise(30 + k, 0.6);
        add(k * 0.1, 0.1, (t) => felt() * swell(t, 0.1) * 1.6, 0.18);
      }
    },
    急停() {
      const skid = noise(111, 0.5);
      add(0, 0.16, (t) => skid() * swell(t, 0.16) * 2.4, 0.28);
      thud(0.02, 90, 0.4, 0.3, 112);
      tink(0.02, 1760, 0.1);
    },
    新消息() {
      tone(0, 1318, 0.6, 0.3, 9);
      tone(0.09, 1760, 0.7, 0.26, 8);
    },
    贴纸弹出() {
      add(0, 0.12, (t) => sin(TAU * (400 + 900 * t * 8) * t) * exp(-t * 30), 0.24);
    },
    /** 四拍铃声，每拍震一下。 */
    视频来电() {
      const notes = [1047, 1319, 1568, 1319];
      for (let k = 0; k < 8; k += 1) tone(k * 0.254, notes[k % 4], 0.3, 0.15, 14);
      for (let k = 0; k < 4; k += 1) buzz(k * 0.508, 0.22, 0.15);
    },
    挂断() {
      tone(0, 520, 0.09, 0.22, 20);
      tone(0.1, 440, 0.12, 0.22, 16);
    },
    拖动滑块() {
      swish(0, 0.42, 41, 0.2, 0.5);
      slide(600, 2200, 0.42, 0.05);
    },
    瑕疵归零() {
      ding(0, 0.3, 1);
      ding(0.08, 0.24, 1.5);
      sprinkle(51, 8, 0.05, 0.05, 2400, 2400, 0.25, 16);
    },
    照片发送() {
      const random = noiseFrom(61);
      let a = 0;
      const wave = (t) => {
        a += (0.04 + 0.4 * (t / 0.35)) * (random() * 2 - 1 - a);
        return a * swell(t, 0.35) * 2.2;
      };
      add(0, 0.35, wave, 0.3);
    },
    扑进沙发() {
      const blanket = noise(72, 0.35);
      thud(0, 80, 0.4, 0.3, 71);
      add(0.02, 0.6, (t) => blanket() * swell(t, 0.6) * 1.6, 0.22);
    },
    时钟快走() {
      for (let k = 0; k < 10; k += 1)
        add(k * 0.05, 0.02, (t) => sin(TAU * 3200 * t) * exp(-t * 400), 0.12, (k % 2) * 0.3 - 0.15);
    },
    闹钟() {
      const bell = (t) =>
        attack(t, 0.001) * (sin(TAU * 2350 * t) * 0.6 + sin(TAU * 3720 * t) * 0.3) * exp(-t * 30);
      for (let k = 0; k < 15; k += 1) add(k * 0.045, 0.06, bell, 0.16, (k % 2) * 0.3 - 0.15);
    },
    揭下报纸() {
      const crackle = noiseFrom(81);
      const paper = noise(82, 0.7);
      add(0, 0.18, (t) => paper() * (crackle() > 0.55 ? 1.2 : 0.5) * swell(t, 0.18) * 2, 0.24);
    },
    天台铁门() {
      thud(0, 90, 0.32, 0.35, 91);
      tone(0.01, 330, 0.5, 0.06, 7);
      tone(0.01, 497, 0.4, 0.04, 9);
    },
    墨镜滑落() {
      slide(1400, 400, 0.3, 0.12);
    },
    /** 十一步。 */
    跑步() {
      for (let k = 0; k < 11; k += 1) thud(k * 0.165, 130, 0.2, 0.1, 100 + k);
    },
    翻页() {
      swish(0, 0.14, 121, 0.22, 0.6);
    },
    掠过() {
      swish(0, 0.28, 131, 0.2, 0.35);
    },
    锁屏提示() {
      ding(0, 0.26, 1);
      ding(0.14, 0.26, 1.335);
    },
    星光() {
      sprinkle(141, 10, 0, 0.06, 2000, 2600, 0.3, 14);
    },
    撕开报纸() {
      const crackle = noiseFrom(151);
      const paper = noise(152, 0.75);
      add(0, 0.55, (t) => paper() * (crackle() > 0.6 ? 1 : 0.4) * exp(-t * 4) * 2.4, 0.38);
      thud(0, 100, 0.22, 0.2, 153);
    },
    撕胶带() {
      const paper = noise(21, 0.8);
      const wave = (t) => paper() * (0.6 + 0.4 * sign(sin(t * 900))) * swell(t, 0.14) * 2;
      add(0, 0.14, wave, 0.26);
    },
    /** 点两下，冒出一颗心。 */
    双击点赞() {
      for (const at of [0, 0.14]) add(at, 0.1, (t) => sin(TAU * 1800 * t) * exp(-t * 90), 0.22);
      add(0.16, 0.18, (t) => sin(TAU * (500 + 1200 * t * 5) * t) * exp(-t * 18), 0.22);
    },
  };
  SOUNDS[params.kind]?.();
  return [left, right];
});
