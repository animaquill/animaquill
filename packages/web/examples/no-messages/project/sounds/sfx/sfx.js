// 全片的音效：手机、火柴、蜡烛、铃声、蛋糕，每种都从正弦和噪声合成。
// 最下面的 SOUNDS 是配方，一种声音一格；上面是配方里用的几样材料。
import { seeded } from "../../code/math.js";

const { PI, exp, floor, max, min, sin, tanh } = Math;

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

  /** 闷一点的噪声，bright(t) 从 0 到 1 越来越亮。 */
  function noise(random, bright) {
    let a = 0;
    let b = 0;
    return (t) => {
      const k = bright(t);
      a += k * (random() * 2 - 1 - a);
      b += k * (a - b);
      return b;
    };
  }
  /** 消息的铃声，pitch 是高几倍。 */
  function ding(at, gain, pitch, pan = 0) {
    const wave = (t) =>
      attack(t) *
      (sin(TAU * 1568 * pitch * t) * 0.6 * exp(-t * 7) +
        sin(TAU * 2349 * pitch * t) * 0.3 * exp(-t * 12) +
        sin(TAU * 3136 * pitch * t) * 0.12 * exp(-t * 20));
    add(at, 0.7, wave, gain, pan);
  }
  /** 手机贴着桌面震。 */
  function buzz(at, length, gain) {
    const wave = (t) =>
      tanh(3 * sin(TAU * 165 * t)) *
      (0.6 + 0.4 * sin(TAU * 28 * t)) *
      (min(1, t / 0.02) * min(1, (length - t) / 0.04));
    add(at, length, wave, gain);
  }

  // -------------------------------------------------------------- 配方
  const SOUNDS = {
    /** 九下，像打一句九个字的话，间隔有一点不匀。 */
    打字() {
      const uneven = noiseFrom(3);
      for (let k = 0; k < 9; k += 1) {
        const at = k * (1.55 / 9) + uneven() * 0.04;
        const tap = noiseFrom(10 + k);
        const wave = (t) =>
          (tap() * 2 - 1) * exp(-t * 260) + sin(TAU * 1800 * t) * 0.3 * exp(-t * 300);
        add(at, 0.05, wave, 0.18);
      }
    },
    发送() {
      const air = noise(noiseFrom(21), (t) => 0.04 + 0.4 * (t / 0.35));
      add(0, 0.35, (t) => air(t) * sin((PI * t) / 0.35) * 2.2, 0.35);
    },
    /** 往下掉的一声“嘟”。 */
    发送失败() {
      const wave = (t) => {
        const hz = 330 - 150 * min(1, t / 0.25);
        return attack(t) * exp(-t * 8) * (sin(TAU * hz * t) + 0.3 * sin(TAU * 2 * hz * t));
      };
      add(0, 0.45, wave, 0.42);
    },
    /** 先是擦出来的火星，再是火苗“呼”地起来。 */
    划火柴() {
      const spark = noiseFrom(31);
      // 火苗接着用火星剩下的随机数。
      const flame = noise(spark, () => 0.08);
      add(0, 0.18, (t) => (spark() > 0.9 ? spark() * 2 - 1 : 0) * exp(-t * 10), 0.5);
      add(0.12, 0.6, (t) => flame(t) * min(1, t / 0.05) * exp(-t * 5) * 4, 0.35);
    },
    吹气() {
      const breath = noise(noiseFrom(41), () => 0.12);
      const wave = (t) => breath(t) * min(1, t / 0.08) * exp(-max(0, t - 0.15) * 5) * 4;
      add(0, 0.8, wave, 0.45);
    },
    轻点() {
      const tap = noiseFrom(51);
      const wave = (t) =>
        (tap() * 2 - 1) * exp(-t * 500) + sin(TAU * 2600 * t) * 0.5 * exp(-t * 200);
      add(0, 0.08, wave, 0.4);
    },
    /** 连着七声，每 0.12 秒一声，最后长震一下。消息加多了，也不用改。 */
    消息涌进来() {
      const pitches = [1, 1.122, 1, 0.891, 1.189, 1, 1.26];
      pitches.forEach((pitch, i) => {
        ding(i * 0.12, 0.42, pitch, i % 2 ? 0.3 : -0.3);
        buzz(i * 0.12, 0.1, 0.16);
      });
      buzz(0.84, 0.4, 0.18);
    },
    蛋糕砸脸() {
      const cream = noise(noiseFrom(61), () => 0.2);
      add(0, 0.3, (t) => sin(TAU * (110 - 60 * t) * t) * exp(-t * 18), 0.6);
      add(0, 0.35, (t) => cream(t) * exp(-t * 12) * 3, 0.4);
    },
    /** “砰”，再撒下来二十二颗亮片。原样会冲过 1 被削平，整段做轻到 0.9，片段的音量补回来。 */
    拉彩带() {
      const burst = noiseFrom(71);
      const wave = (t) => (burst() * 2 - 1) * exp(-t * 45) + sin(TAU * 140 * t) * exp(-t * 25);
      add(0, 0.25, wave, 0.55 * 0.9);
      const glitter = noiseFrom(72);
      for (let k = 0; k < 22; k += 1) {
        const at = 0.08 + glitter() * 1.1;
        const hz = 3000 + glitter() * 3000;
        add(at, 0.08, (t) => sin(TAU * hz * t) * exp(-t * 60), 0.07 * 0.9, glitter() * 2 - 1);
      }
    },
    收到回复() {
      ding(0, 0.3, 1.189);
    },
    /** 电铃：铃锤一秒敲二十二下，停了以后余音自己散。 */
    上课铃() {
      const length = 0.85;
      const partials = [
        [1240, 0.5],
        [2980, 0.28],
        [4310, 0.12],
        [620, 0.18],
      ];
      const clapper = noiseFrom(81);
      const wave = (t) => {
        const on = t < length;
        const loud = attack(t, 0.01) * (on ? 1 : exp(-(t - length) * 9));
        const hit = (t * 22) % 1;
        const strike = on ? exp(-hit * 4) : 0;
        const ring = partials.reduce((sum, [hz, level]) => sum + level * sin(TAU * hz * t), 0);
        const click = on ? (clapper() * 2 - 1) * exp(-hit * 40) * 0.25 : 0;
        return loud * (ring * (0.35 + 0.65 * strike) + click);
      };
      add(0, length + 0.35, wave, 0.32);
    },
    /** 纸喇叭：吹出一声就没气了，瘪回去时又哼了一下。 */
    派对喇叭() {
      let turn = 0;
      const reed = (t) => {
        const loud = min(1, t / 0.025) * (t < 0.3 ? 1 : max(0, 1 - (t - 0.3) / 0.14));
        turn += (TAU * (400 + 16 * sin(TAU * 8 * t) - 40 * max(0, t - 0.24))) / rate;
        const paper = tanh(2.4 * sin(turn)) + 0.3 * sin(2 * turn) + 0.18 * sin(3 * turn);
        return loud * paper * (0.82 + 0.18 * sin(TAU * 33 * t));
      };
      add(0, 0.44, reed, 0.14);
      let sag = 0;
      const sigh = (t) => {
        sag += (TAU * (310 - 150 * t)) / rate;
        return (
          min(1, t / 0.05) * exp(-t * 4.5) * tanh(1.8 * sin(sag)) * (0.8 + 0.2 * sin(TAU * 21 * t))
        );
      };
      add(0.5, 0.55, sigh, 0.07);
    },
    敲屏幕() {
      const wave = (t) => attack(t, 0.002) * sin(TAU * (400 + 900 * t * 8) * t) * exp(-t * 30);
      add(0, 0.12, wave, 0.25);
    },
  };
  SOUNDS[params.kind]?.();
  return [left, right];
});
