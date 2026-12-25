// 全片的音效：手机、手指、灯、脚步、鸟……每种都从正弦和噪声合成。
// 最下面的 SOUNDS 是配方，一种声音一格；上面是配方里用的几样材料。
import { seeded } from "../../code/math.js";

const { PI, exp, floor, min, sin } = Math;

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
  /** 脚落地。 */
  function thud(at, hz, gain, length, own) {
    const dust = noise(own, 0.08);
    const wave = (t) => {
      const body = sin(TAU * (hz + 40 * exp(-t * 30)) * t) * exp(-t * 14);
      return attack(t, 0.002) * (body + dust() * 2.5 * exp(-t * 30));
    };
    add(at, length, wave, gain);
  }
  /** 提示音、铃，decay 越大收得越快。 */
  function tone(at, hz, length, gain, decay, pan = 0) {
    const wave = (t) =>
      attack(t, 0.003) * (sin(TAU * hz * t) * 0.7 + sin(TAU * hz * 2 * t) * 0.2) * exp(-t * decay);
    add(at, length, wave, gain, pan);
  }
  /** 手指敲屏幕键盘：一秒 every 下，敲 length 秒，间隔和轻重都不太一样。 */
  function taps(length, every, own, pitch, gain) {
    const random = noiseFrom(own);
    for (let t = 0; t < length; t += 1 / every) {
      const at = t + random() * 0.02;
      const click = noiseFrom(own + floor(t * 100));
      const wave = (u) =>
        (click() * 2 - 1) * exp(-u * 280) + sin(TAU * 1700 * pitch * u) * 0.35 * exp(-u * 320);
      add(at, 0.04, wave, gain * (0.8 + random() * 0.4));
    }
  }

  // -------------------------------------------------------------- 配方
  const SOUNDS = {
    新消息() {
      tone(0, 1318, 0.6, 0.32, 9);
      tone(0.09, 1760, 0.7, 0.28, 8);
    },
    /** 比新消息轻，也更高。 */
    通知() {
      tone(0, 2093, 0.5, 0.22, 12, 0.2);
    },
    打字() {
      taps(1, 9, 3, 1, 0.16);
    },
    打一长段() {
      taps(2.6, 9, 4, 1, 0.16);
    },
    /** 按住退格：更快，更低。 */
    删字() {
      taps(1, 12, 5, 0.7, 0.14);
    },
    /** 越来越亮的一口气。 */
    发送() {
      const random = noiseFrom(21);
      let a = 0;
      const wave = (t) => {
        a += (0.04 + 0.4 * (t / 0.35)) * (random() * 2 - 1 - a);
        return a * sin((PI * t) / 0.35) * 2.2;
      };
      add(0, 0.35, wave, 0.32);
    },
    关灯() {
      const random = noiseFrom(31);
      const wave = (t) =>
        (random() * 2 - 1) * exp(-t * 400) + sin(TAU * 2300 * t) * 0.4 * exp(-t * 220);
      add(0, 0.06, wave, 0.35);
    },
    /** 往下滑的一声。 */
    按灭手机() {
      const wave = (t) => attack(t) * sin(TAU * (900 - 700 * min(1, t / 0.4)) * t) * exp(-t * 7);
      add(0, 0.5, wave, 0.25);
    },
    蒙上被子() {
      const cloth = noise(41, 0.35);
      add(0, 0.7, (t) => cloth() * sin((PI * t) / 0.7) * (1.6 + sin(t * 40) * 0.4), 0.3);
    },
    /** 镜头甩过去：一阵风越来越亮，鼓起来再散掉。 */
    掠过() {
      const random = noiseFrom(140);
      let a = 0;
      let b = 0;
      const wave = (t) => {
        const u = t / 0.7;
        const k = 0.015 + 0.22 * u * u;
        a += k * (random() * 2 - 1 - a);
        b += k * (a - b);
        return b * 3.4 * sin(PI * min(1, u * 1.12)) ** 1.5;
      };
      add(0, 0.7, wave, 0.3);
    },
    /** 四下，每下“咚哒”，正好踩着这首歌的拍子。 */
    心跳() {
      const beat = 60 / 117.39;
      for (let k = 0; k < 4; k += 1) {
        const at = k * beat;
        add(at, 0.16, (t) => attack(t, 0.01) * sin(TAU * 58 * t) * exp(-t * 18), 0.7);
        add(at + 0.14, 0.18, (t) => attack(t, 0.01) * sin(TAU * 50 * t) * exp(-t * 16), 0.5);
      }
    },
    上课铃() {
      tone(0, 988, 1, 0.22, 2.5, -0.2);
      tone(0.45, 784, 1.1, 0.22, 2.5, 0.2);
    },
    /** 五步。 */
    跑开() {
      for (let k = 0; k < 5; k += 1) thud(k * 0.13, 180, 0.12, 0.08, 60 + k);
    },
    鸟叫() {
      const random = noiseFrom(80);
      for (let k = 0; k < 7; k += 1) {
        const at = random() * 1.3;
        const hz = 3200 + random() * 1400;
        const wave = (t) =>
          attack(t, 0.005) * sin(TAU * (hz + 900 * sin(t * 60)) * t) * exp(-t * 18);
        add(at, 0.12, wave, 0.08, random() * 1.4 - 0.7);
      }
    },
    手机亮起() {
      tone(0, 523, 0.8, 0.18, 3);
      tone(0, 784, 0.8, 0.14, 3);
    },
    星光() {
      const random = noiseFrom(120);
      for (let k = 0; k < 10; k += 1)
        tone(k * 0.06, 2000 + random() * 2600, 0.3, 0.05, 14, random() * 1.4 - 0.7);
    },
    轻点() {
      add(0, 0.12, (t) => sin(TAU * (400 + 900 * t * 8) * t) * exp(-t * 30), 0.25);
    },
  };
  SOUNDS[params.kind]?.();
  return [left, right];
});
