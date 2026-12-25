// 全片的音效：手机、心跳、风声、被子，每种都从正弦和噪声合成。
// 最下面的 SOUNDS 是配方，一种声音一格；上面是配方里用的几样材料。
import { seeded } from "../../code/math.js";

const { PI, exp, floor, min, sin, tanh } = Math;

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
  const attack = (t, length) => min(1, t / length);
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
  /** 手机里的提示音，decay 越大收得越快。 */
  function tone(at, hz, length, gain, decay, pan = 0) {
    const wave = (t) =>
      attack(t, 0.003) * (sin(TAU * hz * t) * 0.7 + sin(TAU * hz * 2 * t) * 0.2) * exp(-t * decay);
    add(at, length, wave, gain, pan);
  }
  /** 一阵风，越来越亮。brightAt(t) 是那一刻有多亮，loudAt(t) 是多响。 */
  function wind(own, length, brightAt, loudAt, gain) {
    const random = noiseFrom(own);
    let a = 0;
    let b = 0;
    const wave = (t) => {
      const k = brightAt(t);
      a += k * (random() * 2 - 1 - a);
      b += k * (a - b);
      return b * loudAt(t);
    };
    add(0, length, wave, gain);
  }
  /** 塑料开关：一点噪声加一声很短的高音。 */
  function snap(own, hz) {
    const random = noiseFrom(own);
    const wave = (t) =>
      (random() * 2 - 1) * exp(-t * 400) + sin(TAU * hz * t) * 0.4 * exp(-t * 220);
    add(0, 0.06, wave, 0.35);
  }
  /** 胸口里的一下：很低，压出一点谐波，小喇叭也听得见。 */
  function beat(at, hz, gain, own) {
    const knock = noise(own, 0.25);
    let turn = 0;
    const wave = (t) => {
      turn += (TAU * (hz + 30 * exp(-t * 40))) / rate;
      const body = tanh(2.4 * sin(turn)) * exp(-t * 13);
      return attack(t, 0.003) * (body + knock() * 1.6 * exp(-t * 70));
    };
    add(at, 0.34, wave, gain);
  }

  // -------------------------------------------------------------- 配方
  const SOUNDS = {
    /** 两个轻轻的音。 */
    收到消息() {
      tone(0, 1318, 0.6, 0.32, 9);
      tone(0.09, 1760, 0.7, 0.28, 8);
    },
    /** 比收到消息更轻、更高，就一声。 */
    新评论() {
      tone(0, 2093, 0.5, 0.22, 12, 0.2);
    },
    点一下屏幕() {
      add(0, 0.12, (t) => sin(TAU * 1800 * t) * exp(-t * 90), 0.3);
    },
    手指一划() {
      const skin = noise(70, 0.3);
      add(0, 0.22, (t) => skin() * swell(t, 0.22) * 2, 0.22);
    },
    /** 一秒九下，每下轻重、早晚差一点。 */
    打字() {
      const random = noiseFrom(3);
      for (let t = 0; t < 1; t += 1 / 9) {
        const at = t + random() * 0.02;
        const click = noiseFrom(3 + floor(t * 100));
        const wave = (u) =>
          (click() * 2 - 1) * exp(-u * 280) + sin(TAU * 1700 * u) * 0.35 * exp(-u * 320);
        add(at, 0.04, wave, 0.16 * (0.8 + random() * 0.4));
      }
    },
    /** 嗖的一声。 */
    发出聊天消息() {
      const random = noiseFrom(21);
      let a = 0;
      const wave = (t) => {
        a += (0.04 + 0.4 * (t / 0.35)) * (random() * 2 - 1 - a);
        return a * swell(t, 0.35) * 2.2;
      };
      add(0, 0.35, wave, 0.32);
    },
    /** 也是嗖的一声，闷一点。 */
    发出评论() {
      const brightAt = (t) => 0.04 + 0.4 * (t / 0.35);
      wind(21, 0.35, brightAt, (t) => swell(t, 0.35) * 2.2, 0.35);
    },
    拨动开关() {
      snap(41, 2400);
    },
    台灯开关() {
      snap(31, 2300);
    },
    /** 点两下，冒出一声“啵”。 */
    双击屏幕() {
      for (const at of [0, 0.14]) add(at, 0.1, (t) => sin(TAU * 1800 * t) * exp(-t * 90), 0.22);
      add(0.16, 0.18, (t) => sin(TAU * (500 + 1200 * t * 5) * t) * exp(-t * 18), 0.22);
    },
    /** 重重的一下，咚、咚。 */
    一下心跳() {
      beat(0, 60, 0.5, 421);
      beat(0.18, 53, 0.36, 422);
    },
    /** 四下，隔 0.4 秒。 */
    心跳加速() {
      for (let k = 0; k < 4; k += 1) {
        const at = k * 0.4;
        add(at, 0.16, (t) => attack(t, 0.01) * sin(TAU * 58 * t) * exp(-t * 18), 0.7);
        add(at + 0.14, 0.18, (t) => attack(t, 0.01) * sin(TAU * 50 * t) * exp(-t * 16), 0.5);
      }
    },
    甩镜头() {
      const brightAt = (t) => 0.02 + 0.35 * (t / 0.28);
      wind(331, 0.28, brightAt, (t) => 3 * sin(PI * (t / 0.28)), 0.2);
    },
    /** 越来越亮，鼓起来，再散掉。 */
    穿过云层() {
      const brightAt = (t) => 0.015 + 0.22 * (t / 0.7) * (t / 0.7);
      const loudAt = (t) => 3.4 * sin(PI * min(1, (t / 0.7) * 1.12)) ** 1.5;
      wind(140, 0.7, brightAt, loudAt, 0.3);
    },
    被子窸窣() {
      const cloth = noise(41, 0.35);
      add(0, 0.7, (t) => cloth() * swell(t, 0.7) * (1.6 + sin(t * 40) * 0.4), 0.3);
    },
    /** 轻轻一声闷响，桌上的小东西跟着响了几下。 */
    手机放到桌上() {
      const wood = noise(111, 0.08);
      const wave = (t) => {
        const body = sin(TAU * (140 + 40 * exp(-t * 30)) * t) * exp(-t * 14);
        return attack(t, 0.002) * (body + wood() * 2.5 * exp(-t * 30));
      };
      add(0, 0.2, wave, 0.3);
      const random = noiseFrom(112);
      for (let k = 0; k < 8; k += 1)
        tone(0.05 + k * 0.05, 2600 + random() * 2000, 0.25, 0.05, 18, random() * 1.4 - 0.7);
    },
  };
  SOUNDS[params.kind]?.();
  return [left, right];
});
