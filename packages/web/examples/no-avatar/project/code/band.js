// 一支小乐队：照谱子（比如 song.js）把每样乐器合成出来，再混在一起。
// 这里不写任何一首歌的内容，换一份谱子就是另一首歌。
import { seeded } from "./math.js";

const { PI, abs, ceil, cos, exp, floor, max, min, round, sign, sin, tanh } = Math;

const TAU = 2 * PI;

// ---------------------------------------------------------------- 乐理

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const pitchClass = (name) =>
  (STEPS[name[0]] + (name[1] === "#" ? 1 : name[1] === "b" ? 11 : 0)) % 12;

/** "F#5" → 78；中央 C 是 C4，60。升降号不换八度："Cb5" 就是 B4，71。 */
export const noteNumber = (name) =>
  STEPS[name[0]] +
  (name[1] === "#" ? 1 : name[1] === "b" ? -1 : 0) +
  12 * (Number(name.at(-1)) + 1);

const hertz = (note) => 440 * 2 ** ((note - 69) / 12);

/** 每种和弦从根音往上数几个半音。 */
const KINDS = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  add9: [0, 4, 7, 2],
  6: [0, 4, 7, 9],
  "6/9": [0, 4, 7, 9, 2],
  m6: [0, 3, 7, 9],
  7: [0, 4, 7, 10],
  9: [0, 4, 7, 10, 2],
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 7, 11, 2],
  m7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 2],
  "9sus": [0, 5, 7, 10, 2],
  "7b9": [0, 4, 7, 10, 1],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  "7sus4": [0, 5, 7, 10],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8],
};

/** "A7/C#" → { tones: 和弦里的音级, bass: 低音的音级 }。最后写 ^ 的，低音高八度。 */
export function readChord(name) {
  if (name.endsWith("^")) return { ...readChord(name.slice(0, -1)), up: 12 };
  const [, root, kind, slash] = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(name);
  if (!KINDS[kind]) throw new Error(`不认识的和弦：${name}`);
  const tones = KINDS[kind].map((step) => (pitchClass(root) + step) % 12);
  return { name, tones, bass: slash ? pitchClass(slash) : tones[0] };
}

/** 一串 "F#5 - . A5" → [{ at, long, note }]，单位是八分音符，从 from 数起。 */
function readTune(tune, [bar, eighth]) {
  const notes = [];
  tune
    .trim()
    .split(/\s+/)
    .forEach((token, i) => {
      if (token === "-") notes.at(-1).long += 1;
      else if (token !== ".")
        notes.push({ at: bar * 8 + eighth + i, long: 1, note: noteNumber(token) });
    });
  return notes;
}

/** 每句词：显示的字、每个音节的音、每个词从第几个音节唱起。 */
export const readLines = (song) =>
  song.lines.map(({ from, en, cn, tune }) => {
    const notes = readTune(tune, from);
    const words = [];
    let sung = 0;
    // "brand-new" 是一个词、两个音节。
    for (const word of en.split(" ")) {
      words.push({ text: word.replaceAll("·", ""), syllable: sung });
      sung += word.split(/[·-]/).length;
    }
    // 中文的词按字数摊到这一句的音节上，一个词至少占一个。
    const parts = cn.split("|");
    const letters = (text) => text.replace(/\P{L}/gu, "").length;
    const all = letters(cn);
    let before = 0;
    let free = 0;
    const parted = parts.map((text, i) => {
      const near = round((before / all) * notes.length);
      const syllable = min(notes.length - parts.length + i, max(free, near));
      before += letters(text);
      free = syllable + 1;
      return { text, syllable };
    });
    return {
      en: { text: words.map((word) => word.text).join(" "), words },
      cn: { text: parts.join(""), words: parted },
      syllables: sung,
      notes,
    };
  });

/** 一句的最后一个音在哪停，单位是八分音符：给下一句留一口气，长音多留一点。 */
export const breathAt = ({ at, long }, next = Infinity) =>
  min(at + long - 0.3, next - (long > 1 ? 0.8 : 0.45));

/** 从几个数里取 count 个的所有取法。 */
const choices = (list, count) =>
  count === 0
    ? [[]]
    : list.flatMap((first, i) =>
        choices(list.slice(i + 1), count - 1).map((rest) => [first, ...rest]),
      );

/**
 * 每个和弦在键盘上按哪四个音：离上一个和弦最近，少重复，不挤在一起，也不和这时唱着的音撞半音。
 * 返回 [{ at, long, notes, bass, tones }]，单位是八分音符。
 */
export function readChords(song) {
  const tune = readLines(song).flatMap((line) => line.notes);
  const chords = song.chords
    .trim()
    .split(/\s*[|\n]\s*/)
    .flatMap((bar, n) => {
      const names = bar.split(/\s+/);
      // "Abmaj7*3 Eb/G*5"：写了 * 的，弹几个八分音符。
      if (bar.includes("*")) {
        let at = n * 8;
        return names.map((each) => {
          const [name, eighths] = each.split("*");
          at += Number(eighths);
          return { at: at - eighths, long: Number(eighths), ...readChord(name) };
        });
      }
      return names.map((name, i) => {
        const long = 8 / names.length;
        return { at: n * 8 + i * long, long, ...readChord(name) };
      });
    });
  const range = Array.from({ length: 18 }, (_, i) => 56 + i); // G#3 到 C#5
  let last = [59, 62, 66, 69];
  return chords.map((chord) => {
    const sung = tune.filter((n) => n.at < chord.at + chord.long && n.at + n.long > chord.at);
    const cost = (notes) => {
      const classes = new Set(notes.map((note) => note % 12));
      let sum = (4 - classes.size) * 3;
      // 低音已经弹了自己那个音，缺了也行；三音、七音缺了就不是这个和弦了；九音能缺。
      chord.tones.forEach((tone, i) => {
        if (!classes.has(tone)) sum += tone === chord.bass ? 0.5 : i < 4 ? 12 : 4;
      });
      notes.forEach((note, i) => {
        sum += abs(note - last[i]) * 0.45;
        if (i && note - notes[i - 1] < 2) sum += 6;
        for (const each of sung) if ([1, 13].includes(abs(each.note - note))) sum += 7;
      });
      return sum + abs((notes[0] + notes[3]) / 2 - 64.5) * 0.35;
    };
    const near = range.filter((note) => chord.tones.includes(note % 12));
    const all = choices(near, 4).map((notes) => [cost(notes), notes]);
    last = all.reduce((best, each) => (each[0] < best[0] ? each : best))[1];
    // 低音放在 D#2 到 D3 之间：正好十二个音，每个和弦都有且只有一个。
    const low = chord.bass + (chord.bass < 3 ? 48 : 36) + (chord.up ?? 0);
    return { ...chord, notes: last, low };
  });
}

// ---------------------------------------------------------------- 乐器
// 每样乐器往自己那一路里加一个音。每个音都有起音和收音，收到 0 才停，所以不会有爆音。
// 一首歌要算几千万个采样，所以正弦查表，衰减一步乘一次，不在里面用 sin 和 exp；
// 一直在变的数放在对象 now 里，比放在外层的 let 里快得多。

const SIZE = 16384;

/** 一圈波形的表：各次谐波的响度。下标是“第几圈 × SIZE”，用 & 取一圈以内。 */
const table = (...levels) =>
  Float32Array.from({ length: SIZE }, (_, i) =>
    levels.reduce((sum, level, n) => sum + level * sin(((n + 1) * i * TAU) / SIZE), 0),
  );

const SINE = table(1);

const SOFT = table(1, 0.34, 0.16, 0.08, 0.04);

const LAST = SIZE - 1;

/** 每个采样乘多少，seconds 秒后剩 1/e。 */
const fading = (seconds, rate) => exp(-1 / (seconds * rate));

/**
 * 从 at 秒起画一个音：rise 秒起音，按住 long 秒，一路按 decay 衰减，松手后按 release 收掉，tail 秒收完。
 * wave(i) 是第 i 个采样的波形，side 是左右，−1 到 1。bus.ring 是这一段的声音最长响多久，衰减不会比它慢。
 */
function draw(bus, { at, rise, long, decay = 1e9, release = 1, tail = 0, level, side = 0 }, wave) {
  const { rate, left, right } = bus;
  const from = max(0, round(at * rate));
  bus.first = min(bus.first ?? Infinity, from);
  // bus.until 是下一次“全部按住”的时刻，到那里就收。
  const whole = ceil(min(long + tail, (bus.until ?? Infinity) - at) * rate);
  const count = min(whole, left.length - from);
  const toLeft = level * cos(((side + 1) * PI) / 4) * Math.SQRT2;
  const toRight = level * sin(((side + 1) * PI) / 4) * Math.SQRT2;
  const rising = rise * rate;
  const closing = 0.012 * rate;
  const ringing = fading(min(decay, bus.ring), rate);
  const dying = ringing * fading(release, rate);
  const letGo = long * rate;
  let loud = 1;
  for (let i = 0; i < count; i += 1) {
    let x = wave(i) * loud;
    if (i < rising) x *= i / rising;
    if (whole - i < closing) x *= (whole - i) / closing;
    left[from + i] += x * toLeft;
    right[from + i] += x * toRight;
    loud *= i < letGo ? ringing : dying;
  }
}

/** 电钢：一个正弦去推另一个（FM），弹得重就亮一点，还有一声很短的金属“叮”。 */
function keys(bus, { at, long, note, level, side }) {
  const turn = (hertz(note) / bus.rate) * SIZE;
  const decay = 1.5 * 2 ** ((60 - note) / 24);
  const dull = fading(0.3, bus.rate);
  const stop = fading(0.05, bus.rate);
  const now = { bright: (1.7 * level * SIZE) / TAU, tine: 0.2 * level };
  const steady = (0.3 * SIZE) / TAU;
  draw(bus, { at, rise: 0.004, long, decay, release: 0.08, tail: 0.3, level, side }, (i) => {
    const p = turn * i;
    now.bright *= dull;
    now.tine *= stop;
    const body = SINE[(p + (steady + now.bright) * SINE[p & LAST]) & LAST];
    return body + now.tine * SINE[(7 * p) & LAST];
  });
}

/** 拨弦（Karplus–Strong）：一小段噪声在一圈延迟里转，每转一圈暗一点。 */
function pluck(bus, { at, note, level, side, random }) {
  const { rate } = bus;
  // 取平均要多花半个采样，扣掉它音才准。
  const turn = rate / hertz(note) - 0.5;
  const size = floor(turn) + 1;
  const part = turn - floor(turn);
  const line = new Float32Array(size);
  let soft = 0;
  let mean = 0;
  for (let i = 0; i < size; i += 1) {
    soft += 0.33 * (random() * 2 - 1 - soft);
    line[i] = soft;
    mean += soft / size;
  }
  for (let i = 0; i < size; i += 1) line[i] -= mean;
  const keep = 0.5 * 10 ** (-3 / (hertz(note) * 2.2));
  const now = { head: 0, before: 0 };
  draw(bus, { at, rise: 0.003, long: 1.4, level: level * 2.5, side }, () => {
    const { head, before } = now;
    const next = head + 1 === size ? 0 : head + 1;
    const x = (1 - part) * line[next] + part * line[head];
    const out = keep * (x + before);
    now.before = x;
    line[head] = out;
    now.head = next;
    return out;
  });
}

/** 八音盒：钢齿的泛音不是整数倍。 */
function box(bus, { at, note, level, side }) {
  const turn = (hertz(note) / bus.rate) * SIZE;
  const soon = fading(0.4, bus.rate);
  const stop = fading(0.05, bus.rate);
  const now = { second: 0.24, tick: 0.12 };
  draw(bus, { at, rise: 0.002, long: 1.8, decay: 0.55, level, side }, (i) => {
    const p = turn * i;
    now.second *= soon;
    now.tick *= stop;
    const over = now.second * SINE[(2.01 * p) & LAST] + now.tick * SINE[(5.4 * p) & LAST];
    return SINE[p & LAST] + over;
  });
}

/** 铺底：一个和弦四个音一起画，左右各自微微走音，所以听着宽。 */
function pad(bus, { at, long, notes, level }) {
  for (const [side, off] of [
    [-0.9, -0.0021],
    [0.9, 0.0024],
  ]) {
    const [a, b, c, d] = notes.map((note) => (hertz(note) / bus.rate) * (1 + off) * SIZE);
    const from = side > 0 ? 0 : SIZE / 3;
    const shape = { at, rise: 0.28, long, release: 0.28, tail: 0.9, level, side };
    draw(bus, shape, (i) => {
      const low = SOFT[(from + a * i) & LAST] + SOFT[(from * 2 + b * i) & LAST];
      return low + SOFT[(from + c * i) & LAST] + SOFT[(from * 2 + d * i) & LAST];
    });
  }
}

/** 贝斯：圆的，带一点二三次谐波，小喇叭上也听得见。
 * 高的几个音垫一个低八度，等底鼓的头过去再慢慢起来：一起响会互相抵消，重拍就忽轻忽重。 */
function bass(bus, { at, long, note, level }) {
  const turn = (hertz(note) / bus.rate) * SIZE;
  const deep = note > 46 ? 0.8 : 0;
  const dull = fading(0.16, bus.rate);
  const now = { bite: 0.99 };
  draw(bus, { at, rise: 0.007, long, decay: 1.6, release: 0.03, tail: 0.12, level }, (i) => {
    const p = turn * i;
    now.bite *= dull;
    const { bite } = now;
    const over = (0.2 + 0.3 * bite) * SINE[(2 * p) & LAST] + 0.16 * bite * SINE[(3 * p) & LAST];
    const x = 1.2 * (SINE[p & LAST] + over);
    return x / (1 + 0.3 * abs(x)) + deep * (1 - bite) * SINE[(p / 2) & LAST];
  });
}

/** 口哨唱一句：音和音之间滑过去，长音慢慢颤起来，带一点气声。 */
function whistle(bus, notes, random) {
  const { rate } = bus;
  const start = notes[0].at;
  const last = notes.at(-1);
  const glide = 1 - fading(0.016, rate);
  const open = 1 - fading(0.014, rate);
  const shut = 1 - fading(0.028, rate);
  const puffing = fading(0.03, rate);
  // 从下面一点滑上来。
  const now = { n: -1, pitch: notes[0].note - 0.7, step: 0.01, phase: 0.5, loud: 0.001 };
  const air = { puff: 0.99, slow: 0.001, fast: 0.001 };
  const long = last.at + last.long - start;
  draw(bus, { at: start, rise: 0.004, long, tail: 0.25, level: 1, side: 0.04 }, (i) => {
    const time = start + i / rate;
    if (now.n + 1 < notes.length && time >= notes[now.n + 1].at) {
      now.n += 1;
      air.puff = 0.99;
    }
    const { note, at, long: lasts, level, ring } = notes[max(now.n, 0)];
    const next = notes[now.n + 1];
    // 换音节前先轻轻收一下，像舌头点一下；歇着的地方收干净。
    const tongue = next && next.at - time < 0.03 ? 0.3 : 1;
    const held = ring ? exp(-max(0, time - at) / ring) : 1;
    const target = time < at + lasts ? level * tongue * held : 0;
    now.loud += (target > now.loud ? open : shut) * (target - now.loud);
    now.pitch += glide * (note - now.pitch);
    // 音高变得慢，每 16 个采样算一次就够。
    if (i % 16 === 0) {
      const shake = 0.24 * min(1, max(0, (time - at - 0.2) / 0.35));
      now.step = hertz(now.pitch + shake * sin(TAU * 5.2 * time)) / rate;
    }
    now.phase += now.step * SIZE;
    const { phase } = now;
    const voice = SINE[phase & LAST] + 0.2 * SINE[(2 * phase) & LAST];
    // 气声是跟着音高走的窄带噪声。
    air.puff *= puffing;
    air.slow += TAU * now.step * air.fast;
    air.fast += TAU * now.step * (random() * 2 - 1 - air.fast * 0.35 - air.slow);
    const breath = air.fast * (0.04 + 0.12 * air.puff);
    return now.loud * (voice + 0.1 * SINE[(3 * phase) & LAST] + breath);
  });
}

/** 冷冷的一声唱一句：正弦加一点对不上整数倍的泛音，像敲玻璃。没有颤音，响度也不变，听着没有感情。 */
function glass(bus, notes) {
  const { rate } = bus;
  const start = notes[0].at;
  const last = notes.at(-1);
  const glide = 1 - fading(0.006, rate);
  const open = 1 - fading(0.005, rate);
  const shut = 1 - fading(0.03, rate);
  const dull = fading(0.11, rate);
  const snap = 1 - fading(0.0015, rate);
  const now = { n: 0, pitch: notes[0].note, step: 0.01, phase: 0.5, loud: 0.001 };
  const metal = { struck: 0.99, ring: 0.001 };
  const long = last.at + last.long - start;
  draw(bus, { at: start, rise: 0.003, long, tail: 0.25, level: 0.8 }, (i) => {
    const time = start + i / rate;
    if (now.n + 1 < notes.length && time >= notes[now.n + 1].at) {
      now.n += 1;
      metal.struck = 0.99;
    }
    const { note, at, long: lasts, level } = notes[now.n];
    const next = notes[now.n + 1];
    const parted = next && next.at - time < 0.022 ? 0.25 : 1;
    const target = time < at + lasts ? level * parted : 0;
    now.loud += (target > now.loud ? open : shut) * (target - now.loud);
    now.pitch += glide * (note - now.pitch);
    if (i % 16 === 0) now.step = hertz(now.pitch) / rate;
    now.phase += now.step * SIZE;
    metal.struck *= dull;
    metal.ring += snap * (metal.struck - metal.ring);
    const { phase } = now;
    const { ring } = metal;
    const over = (0.05 + 0.24 * ring) * SINE[(2.76 * phase) & LAST];
    return now.loud * (SINE[phase & LAST] + over + 0.09 * ring * SINE[(5.4 * phase) & LAST]);
  });
}

const REED_SOFT = table(1, 0.5, 0.3, 0.14, 0.1, 0.05);

const REED_FULL = table(0.8, 0.72, 0.62, 0.42, 0.34, 0.2, 0.15, 0.09, 0.06, 0.04);

/** 口琴唱一句：簧片的奇偶次谐波都有，吹得越重越亮。颤音是音量在起伏（手一开一合），长音才慢慢有。 */
function reed(bus, notes, random) {
  const { rate } = bus;
  const start = notes[0].at;
  const last = notes.at(-1);
  const glide = 1 - fading(0.013, rate);
  const open = 1 - fading(0.02, rate);
  const shut = 1 - fading(0.045, rate);
  const puffing = fading(0.05, rate);
  const now = { n: 0, pitch: notes[0].note - 0.4, step: 0.01, phase: 0.5, loud: 0.001 };
  const hand = { open: 0.5, puff: 0.99, slow: 0.001, fast: 0.001, aim: 0.5 };
  const long = last.at + last.long - start;
  draw(bus, { at: start, rise: 0.008, long, tail: 0.4, level: 0.62, side: 0.03 }, (i) => {
    const time = start + i / rate;
    if (now.n + 1 < notes.length && time >= notes[now.n + 1].at) {
      now.n += 1;
      hand.puff = 0.99;
    }
    // 变得慢的几样，每 16 个采样算一次就够。
    if (i % 16 === 0) {
      const { note, at, long: lasts, level, ring } = notes[now.n];
      const next = notes[now.n + 1];
      const old = time - at;
      const shake = min(1, max(0, (old - 0.22) / 0.4));
      const wave = sin(TAU * 5.4 * time);
      const tongue = next && next.at - time < 0.035 ? (next.note === note ? 0.15 : 0.45) : 1;
      // 长音先鼓起来一点，再慢慢放下。
      const body = 0.86 + 0.2 * min(1, max(0, old) / 0.18) * exp(-max(0, old - 0.3) / 1.6);
      const held = ring ? exp(-max(0, old) / ring) : 1;
      hand.aim = time < at + lasts ? level * tongue * body * held * (1 + 0.2 * shake * wave) : 0;
      hand.open = min(1, max(0, 0.25 + 0.6 * (level - 0.6) + 0.22 * shake * wave));
      now.pitch += (1 - (1 - glide) ** 16) * (note - now.pitch);
      now.step = hertz(now.pitch + 0.05 * shake * wave) / rate;
    }
    now.loud += (hand.aim > now.loud ? open : shut) * (hand.aim - now.loud);
    now.phase += now.step * SIZE;
    const p = now.phase & LAST;
    // 气声是跟着音高走的窄带噪声。
    hand.puff *= puffing;
    hand.slow += TAU * now.step * hand.fast;
    hand.fast += TAU * now.step * (random() * 2 - 1 - hand.fast * 0.5 - hand.slow);
    // 第二片簧高三个音分，叠在一起才像木头盒子里的声音。
    const second = 0.35 * REED_SOFT[(now.phase * 1.0018 + 5000) & LAST];
    const voice = REED_SOFT[p] + hand.open * (REED_FULL[p] - REED_SOFT[p]) + second;
    return now.loud * (voice + hand.fast * (0.02 + 0.1 * hand.puff));
  });
}

const HUM = table(1, 0.6, 0.42, 0.3, 0.22, 0.16, 0.1, 0.06);

/** 合成器贝斯的脉冲：短，头上亮一下就闷下去，还带一点手机在桌上震的嗡嗡。 */
function pulse(bus, { at, long, note, level }) {
  const turn = (hertz(note) / bus.rate) * SIZE;
  const dull = fading(0.045, bus.rate);
  const shake = (28 / bus.rate) * SIZE;
  const now = { bright: 0.99 };
  const shape = { at, rise: 0.004, long: min(long, 0.17), decay: 0.2, release: 0.04, tail: 0.16 };
  draw(bus, { ...shape, level }, (i) => {
    const p = turn * i;
    now.bright *= dull;
    const plain = SINE[p & LAST] + 0.3 * SINE[(2 * p) & LAST];
    const rough = HUM[(1.004 * p) & LAST] * (0.8 + 0.2 * SINE[(shake * i) & LAST]);
    const x = plain + (0.12 + 0.75 * now.bright) * (rough - plain);
    return x / (1 + 0.35 * abs(x));
  });
}

/** 软踏板的钢琴：每次谐波各有各的衰减，越高散得越快；琴弦硬，泛音比整数倍高一点点。 */
function piano(bus, { at, long, note, level, side, random }) {
  const { rate } = bus;
  const hz = hertz(note);
  const body = min(5, 2.6 * 2 ** ((60 - note) / 20));
  const stiff = 0.0004 * 2 ** ((note - 60) / 14);
  // 低音的基音小喇叭放不出来，多给一点上面的谐波。
  const mix = note < 48 ? [0.8, 0.6, 0.36, 0.2, 0.12, 0.07] : [1, 0.34, 0.17, 0.08, 0.035, 0.015];
  const loud = Float64Array.from(mix, (each, n) => each * (1 + 0.25 * n * (level - 0.7)));
  const turn = loud.map((_, n) => (((n + 1) * hz * (1 + stiff * (n + 1) ** 2)) / rate) * SIZE);
  const fade = loud.map((_, n) => fading(body / (1 + 0.75 * n), rate));
  const felt = band(random, 180, 900, rate);
  const stop = fading(0.014, rate);
  const now = { knock: 0.5 };
  const shape = { at, rise: 0.005, long, decay: body * 1.6, release: 0.16, tail: 0.8, side };
  draw(bus, { ...shape, level }, (i) => {
    now.knock *= stop;
    let sum = now.knock * felt();
    for (let n = 0; n < loud.length; n += 1) {
      sum += loud[n] * SINE[(turn[n] * i) & LAST];
      loud[n] *= fade[n];
    }
    // 第二根弦差一点点，音会慢慢地晃。
    return sum + 0.3 * loud[0] * SINE[(1.0007 * turn[0] * i) & LAST];
  });
}

const BOW = table(1, 0.52, 0.36, 0.22, 0.15, 0.1, 0.06, 0.03);

/** 弓弦：一个和弦的每个音两把琴，左右各一，各自慢慢揉弦；起得慢，像从远处推过来。 */
function bows(bus, { at, long, notes, level }) {
  const { rate } = bus;
  notes.forEach((note, n) => {
    for (const side of [-1, 1]) {
      const step = (hertz(note) / rate) * (1 + side * 0.0013) * SIZE;
      const shake = ((4.6 + n * 0.23 + side * 0.17) / rate) * SIZE;
      const now = { phase: n * 3000 + side * 700 + 1000.5 };
      const place = side * (0.35 + 0.15 * n);
      const shape = { at, rise: 0.32, long, release: 0.3, tail: 1.1, side: place };
      draw(bus, { ...shape, level }, (i) => {
        now.phase += step * (1 + 0.0028 * SINE[(shake * i + n * 4000) & LAST]);
        return BOW[now.phase & LAST];
      });
    }
  });
}

/** 冷的铺底：只有正弦和它上面的五度，两边差一点点，慢慢地拍。 */
function frost(bus, { at, long, notes, level }) {
  for (const side of [-1, 1]) {
    const [a, b, c, d] = notes.map((note) => (hertz(note) / bus.rate) * (1 + side * 0.0016) * SIZE);
    const shape = { at, rise: 0.09, long, release: 0.12, tail: 0.5, level, side: side * 0.95 };
    draw(bus, shape, (i) => {
      const low = SINE[(a * i) & LAST] + SINE[(b * i) & LAST] + SINE[(c * i) & LAST];
      const high = SINE[(3.003 * a * i) & LAST] + SINE[(3.003 * d * i) & LAST];
      return low + SINE[(d * i) & LAST] + 0.13 * high;
    });
  }
}

/** 低音提琴：手指拨的，圆，慢慢散。 */
function upright(bus, { at, long, note, level }) {
  const turn = (hertz(note) / bus.rate) * SIZE;
  const dull = fading(0.22, bus.rate);
  const now = { wood: 0.99 };
  draw(bus, { at, rise: 0.012, long, decay: 1.3, release: 0.07, tail: 0.35, level }, (i) => {
    const p = turn * i;
    now.wood *= dull;
    const over = (0.3 + 0.25 * now.wood) * SINE[(2 * p) & LAST];
    return SINE[p & LAST] + over + (0.08 + 0.2 * now.wood) * SINE[(3 * p) & LAST];
  });
}

/** 一记低的重音：往下沉，上面压出来的谐波让小喇叭也听得见。 */
function boom(bus, { at, note, level, random }) {
  const { rate } = bus;
  const settle = fading(0.05, rate);
  const stop = fading(0.05, rate);
  const air = band(random, 90, 700, rate);
  const now = { bend: 0.99, phase: 0.5, air: 1.2 };
  draw(bus, { at, rise: 0.003, long: 1.5, decay: 0.42, level }, (i) => {
    // 音高 16 个采样算一次就够。
    if (i % 16 === 0) now.step = (hertz(note + 9 * now.bend) / rate) * SIZE;
    now.phase += now.step;
    now.bend *= settle;
    now.air *= stop;
    const x = 1.6 * SINE[now.phase & LAST];
    return x / (1 + 0.6 * abs(x)) + 0.16 * SINE[(3 * now.phase) & LAST] + now.air * air();
  });
}

/** 旧收音机的底噪：一层沙沙，偶尔“啪”一下。 */
function dust(bus, { at, long, level, random }) {
  const hiss = band(random, 700, 5000, bus.rate);
  const now = { tick: 0.001 };
  draw(bus, { at, rise: 0.02, long, tail: 0.02, level: level * 0.2 }, () => {
    if (random() < 9 / bus.rate) now.tick = 1.5 * random();
    now.tick *= 0.93;
    return 0.5 * hiss() + now.tick * (random() * 2 - 1);
  });
}

/** 噪声，只留 low 到 high 赫兹之间的。 */
function band(random, low, high, rate) {
  const up = 1 - exp((-TAU * high) / rate);
  const down = 1 - exp((-TAU * low) / rate);
  const at = new Float64Array(4);
  return () => {
    at[0] += up * (random() * 2 - 1 - at[0]);
    at[1] += up * (at[0] - at[1]);
    at[2] += down * (at[1] - at[2]);
    at[3] += down * (at[1] - at[2] - at[3]);
    return at[1] - at[2] - at[3];
  };
}

/** 一下鼓：parts 是 [赫兹, 响度, 衰减秒数]，hiss 是噪声的 [从, 到, 响度, 衰减秒数]。 */
function strike(bus, at, level, side, parts, hiss, random) {
  const { rate } = bus;
  const noise = band(random, hiss[0], hiss[1], rate);
  const long = 7 * max(hiss[3], ...parts.map((part) => part[2]));
  const tones = parts.map(([hz, loud, decay]) => ({
    turn: (hz / rate) * SIZE,
    loud,
    fade: fading(decay, rate),
  }));
  const fade = fading(hiss[3], rate);
  const now = { air: hiss[2] };
  draw(bus, { at, rise: 0.001, long, level, side }, (i) => {
    let sum = now.air * noise();
    now.air *= fade;
    for (const tone of tones) {
      sum += tone.loud * SINE[(tone.turn * i) & LAST];
      tone.loud *= tone.fade;
    }
    return sum;
  });
}

const KIT = {
  kick(bus, at, level) {
    const { rate } = bus;
    // 音高从 140 多赫兹很快落到 50，落下来的那一下就是“咚”。
    const settle = fading(0.025, rate);
    const stop = fading(0.004, rate);
    const now = { bend: 0.99, click: 0.2, phase: 0.5 };
    draw(bus, { at, rise: 0.0015, long: 0.5, decay: 0.12, level }, (i) => {
      now.phase += ((50 + 95 * now.bend) / rate) * SIZE;
      now.bend *= settle;
      now.click *= stop;
      return SINE[now.phase & LAST] + now.click * SINE[((1100 / rate) * SIZE * i) & LAST];
    });
  },
  snare(bus, at, level, random) {
    const skin = [
      [188, 0.4, 0.05],
      [331, 0.16, 0.03],
    ];
    strike(bus, at, level, -0.08, skin, [900, 6500, 0.95, 0.065], random);
  },
  rim(bus, at, level, random) {
    const wood = [
      [790, 0.3, 0.016],
      [1630, 0.16, 0.014],
    ];
    strike(bus, at, level, -0.25, wood, [1200, 4500, 0.4, 0.02], random);
  },
  hat(bus, at, level, random) {
    strike(bus, at, level, 0.4, [], [6000, 11000, 0.5, 0.024], random);
  },
  shaker(bus, at, level, random) {
    const noise = band(random, 3800, 8500, bus.rate);
    const swell = SIZE / 2 / (0.09 * bus.rate);
    const shape = { at, rise: 0.02, long: 0.09, level: level * 0.42, side: -0.5 };
    draw(bus, shape, (i) => noise() * SINE[(swell * i) & LAST]);
  },
  crash(bus, at, level, random) {
    for (const side of [-0.8, 0.8])
      strike(bus, at, level * 0.28, side, [], [2800, 9500, 1, 0.4], random);
  },
};

// 软一点的几样鼓。
Object.assign(KIT, {
  /** 隔着被子的一下心跳，也当很轻的底鼓。 */
  heart(bus, at, level, random) {
    const skin = [
      [54, 1, 0.09],
      [108, 0.3, 0.045],
    ];
    strike(bus, at, level * 0.9, 0, skin, [120, 500, 0.5, 0.015], random);
  },
  /** 鼓刷在军鼓上扫一下。 */
  brush(bus, at, level, random) {
    const noise = band(random, 1100, 5200, bus.rate);
    const swell = SIZE / 2 / (0.17 * bus.rate);
    const shape = { at, rise: 0.008, long: 0.17, decay: 0.09, level: level * 2, side: 0.2 };
    draw(bus, shape, (i) => noise() * (0.45 + 0.55 * SINE[(swell * i) & LAST]));
    strike(bus, at, level * 0.4, 0.05, [[196, 0.5, 0.05]], [700, 3000, 0.3, 0.03], random);
  },
  /** 很小的一声“嗒”，像秒针。 */
  tick(bus, at, level, random) {
    strike(bus, at, level * 1.6, 0.35, [[2350, 0.3, 0.008]], [3000, 7000, 1, 0.006], random);
  },
  /** 小木块。 */
  block(bus, at, level, random) {
    const wood = [
      [880, 0.6, 0.022],
      [1370, 0.3, 0.014],
    ];
    strike(bus, at, level * 1.2, 0.2, wood, [900, 3000, 0.3, 0.01], random);
  },
});

const TOUCH = { X: 1, x: 0.72, ",": 0.32 };

// ---------------------------------------------------------------- 混音

/**
 * 房间：八条长短不同的延迟互相喂，高音先散掉。左右各听四条，所以宽。
 * stops 是余音也要按住的时刻（第几个采样）：20 毫秒里收掉，再从空房间开始。
 */
function room(sends, out, rate, stops = []) {
  const sizes = [1307, 1523, 1741, 1987, 2243, 2473, 2711, 2963];
  const lines = sizes.map((size) => new Float32Array(round((size * rate) / 48000)));
  const keep = lines.map((line) => 10 ** ((-3 * line.length) / (1.2 * rate)));
  const at = new Int32Array(8);
  const soft = new Float64Array(8);
  const heard = new Float64Array(8);
  const early = round(0.014 * rate);
  const closing = round(0.02 * rate);
  const now = { stop: 0, open: 1, empty: -rate };
  for (let i = early; i < out[0].length; i += 1) {
    if (i >= stops[now.stop]) {
      now.open = max(0, 1 - (i - stops[now.stop]) / closing);
      if (now.open === 0) {
        for (const line of lines) line.fill(0);
        soft.fill(0);
        now.open = 1;
        now.stop += 1;
        now.empty = i;
      }
    }
    // 空了以后慢一点放声音进来，不然半截声音会“啪”地弹回来。
    const entering = min(1, (i - now.empty) / closing);
    let sum = 0;
    for (let n = 0; n < 8; n += 1) {
      soft[n] += 0.5 * (lines[n][at[n]] - soft[n]);
      heard[n] = soft[n] * keep[n];
      sum += heard[n] / 4;
    }
    for (let n = 0; n < 8; n += 1) {
      const line = lines[n];
      line[at[n]] = heard[n] - sum + entering * sends[n % 2][i - early];
      at[n] = at[n] + 1 === line.length ? 0 : at[n] + 1;
    }
    out[0][i] += 0.5 * now.open * (heard[0] - heard[2] + heard[4] - heard[6]);
    out[1][i] += 0.5 * now.open * (heard[1] - heard[3] + heard[5] - heard[7]);
  }
}

/** 底鼓响的时候别的声音让一让，底鼓才清楚；很轻，听不出在抽。 */
function duckedBy(kicks, frames, rate) {
  const gain = new Float32Array(frames).fill(1);
  for (const { at, level } of kicks) {
    const from = round((at - 0.004) * rate);
    for (let i = max(0, from); i < min(frames, from + 0.4 * rate); i += 1) {
      const t = (i - from) / rate;
      gain[i] *= 1 - 0.2 * min(1, level) * min(1, t / 0.006) * exp(-t / 0.09);
    }
  }
  return gain;
}

/** 磁带：转速微微飘，几个音分；从旁边的采样插出来，高音不变暗。 */
function tape(side, rate) {
  const out = new Float32Array(side.length);
  for (let i = 48; i < out.length; i += 1) {
    const t = (i / rate) * SIZE;
    const from = i - 26 - 17 * SINE[(0.55 * t) & LAST] - 1.1 * SINE[(5.7 * t) & LAST];
    const n = floor(from);
    const x = from - n;
    const a = side[n - 1];
    const b = side[n];
    const c = side[n + 1];
    const d = side[n + 2];
    const bend = a - 2.5 * b + 2 * c - 0.5 * d;
    out[i] = b + x * (0.5 * (c - a) + x * (bend + x * (0.5 * (d - a) + 1.5 * (b - c))));
  }
  return out;
}

/** 一段声音隔着东西听：只留 low 到 high 赫兹，gain 补一点响度，mono 是并到中间。两头 10 毫秒换过去。 */
function through(out, from, to, { low, high, gain = 1, mono = false }, rate) {
  const up = 1 - exp((-TAU * high) / rate);
  const down = 1 - exp((-TAU * low) / rate);
  const at = out.map(() => new Float64Array(4));
  const edge = 0.01 * rate;
  const end = min(out[0].length, round(to * rate));
  const start = max(0, round(from * rate));
  // 早一点开始算，换过去的时候滤波器已经稳了。
  for (let i = max(0, start - round(0.1 * rate)); i < end; i += 1) {
    const middle = (out[0][i] + out[1][i]) / 2;
    const mixed = min(1, max(0, (i - start) / edge), (end - i) / edge);
    out.forEach((side, s) => {
      const f = at[s];
      f[0] += up * ((mono ? middle : side[i]) - f[0]);
      f[1] += up * (f[0] - f[1]);
      f[2] += down * (f[1] - f[2]);
      f[3] += down * (f[1] - f[2] - f[3]);
      if (mixed > 0) side[i] += mixed * (gain * (f[1] - f[2] - f[3]) - side[i]);
    });
  }
}

/** 每一路多响、送多少给房间、从多少赫兹往下切掉（免得糊）、2000 赫兹往上提多少（免得闷）。 */
const MIX = {
  lead: { level: 0.135, send: 0.26, cut: 220, air: 0.5 },
  chords: { level: 0.096, send: 0.16, cut: 170, air: 0.9 },
  strings: { level: 0.145, send: 0.34, cut: 240, air: 0.6 },
  bass: { level: 0.155, send: 0, cut: 32, air: 0 },
  drums: { level: 0.39, send: 0.05, cut: 28, air: 0.25 },
  glass: { level: 0.17, send: 0.08, cut: 240, air: 0.3 },
  reed: { level: 0.215, send: 0.22, cut: 240, air: 0.2 },
  pulse: { level: 0.21, send: 0.02, cut: 30, air: 0.3 },
  frost: { level: 0.045, send: 0.12, cut: 170, air: 0.4 },
  piano: { level: 0.1, send: 0.24, cut: 60, air: 0.7 },
  bows: { level: 0.026, send: 0.34, cut: 190, air: 0.4 },
  upright: { level: 0.23, send: 0.03, cut: 34, air: 0.2 },
};

/** 主旋律除了口哨还能谁来唱，段落里用 lead 写。 */
const SINGERS = { glass, reed };

/** 段落里写的节奏型 → [{ at, long, mark }]，单位是八分音符。 */
function hits(pattern, bar) {
  const step = 8 / pattern.length;
  const list = [];
  [...pattern].forEach((mark, i) => {
    if (mark === "-" && list.length) list.at(-1).long += step;
    else if (mark !== "." && mark !== "-") list.push({ at: bar * 8 + i * step, long: step, mark });
  });
  return list;
}

/** 节奏型可以写几小节一轮，中间用 | 隔开。 */
const turnOf = (pattern, bar, section) => {
  const turns = pattern.split("|");
  return turns[(bar - floor(section.from)) % turns.length];
};

/** 只留 from 到 to 之间的；跨过 from 的从 from 响起。鼓只敲一下，跨过来的不算。 */
const within = (list, from, to, struck = false) =>
  list
    .filter(({ at, long }) => at < to && (at >= from || (!struck && at + long > from)))
    .map((hit) => {
      const at = max(hit.at, from);
      return { ...hit, at, long: min(hit.at + hit.long, to) - at };
    });

/** 把整首歌弹出来，返回左右两个声道。levels 是 { melody, chords, bass, drums }，1 是原来的响度。 */
export function perform(song, { frames, sampleRate: rate, seed = 1, levels = {} }) {
  const bus = Object.fromEntries(
    Object.keys(MIX).map((name) => [
      name,
      { rate, ring: Infinity, left: new Float32Array(frames), right: new Float32Array(frames) },
    ]),
  );
  const eighth = 30 / song.bpm;
  const random = seeded(seed * 7919 + 17);
  /** 差一点点，才像人弹的。 */
  const human = (amount) => (random() * 2 - 1) * amount;
  const secondsAt = (at) => {
    const beat = floor(at / 2) * 2;
    const x = at - beat;
    // 摇摆：每拍的前半拉长一点，后半缩短一点。
    const swung = x < 1 ? x * (1 + song.swing) : 1 + song.swing + (x - 1) * (1 - song.swing);
    return song.first + (beat + swung) * eighth;
  };

  const chords = readChords(song);
  const chordAt = (at) => chords.findLast((chord) => chord.at <= at);
  const bars = song.chords.trim().split(/[|\n]/).length;
  const sectionAt = (bar) => song.sections.findLast((section) => section.from <= bar);
  // 段落能从小节中间开始，所以一小节可能分给几个段落。
  const stretches = Array.from({ length: bars }, (_, bar) =>
    song.sections.flatMap((section, i) => {
      const from = max(bar, section.from);
      const to = min(bar + 1, song.sections[i + 1]?.from ?? Infinity);
      return from < to ? [{ bar, section, begins: from * 8, ends: to * 8 }] : [];
    }),
  ).flat();
  /** 段落里写了 swell: [头, 尾]，响度就从头慢慢变到尾。 */
  const swellAt = ({ swell, from }, at) => {
    if (!swell) return 1;
    const next = song.sections.find((section) => section.from > from)?.from ?? bars;
    return swell[0] + (swell[1] - swell[0]) * ((at / 8 - from) / (next - from));
  };
  const stops = (song.stops ?? []).map(([bar, at]) => song.first + (bar * 8 + at) * eighth);
  /** 从 at 秒响起的声音，最晚响到什么时候。刚好在那一刻响起的不算。 */
  const damp = (at) => {
    const until = stops.find((stop) => stop > at + 0.03) ?? Infinity;
    for (const each of Object.values(bus)) each.until = until;
  };

  // 主旋律：口哨唱，电钢在下面轻轻跟着，让每个字的头清楚。
  const lines = readLines(song);
  lines.forEach(({ notes }, i) => {
    const next = lines[i + 1]?.notes[0].at;
    const sung = notes.map(({ at, long, note }, n) => {
      const top = 0.86 + (note - 74) * 0.008 + (at % 4 === 0 ? 0.08 : 0) + human(0.04);
      const stop = n === notes.length - 1 ? breathAt(notes[n], next) : at + long;
      const { melody = 1, ring } = sectionAt(at / 8);
      const level = top * melody;
      // 反拍只跟半份摇摆，不然词会被拖着走。
      const start = (secondsAt(at) + song.first + at * eighth) / 2 + human(0.006);
      return { at: start, long: song.first + stop * eighth - start, note, level, ring };
    });
    const { lead } = sectionAt(notes[0].at / 8);
    if (lead) {
      SINGERS[lead](bus[lead], sung, random);
      return;
    }
    whistle(bus.lead, sung, random);
    for (const each of sung) keys(bus.lead, { ...each, level: each.level * 0.2, side: -0.12 });
  });

  const kicks = [];
  for (const { bar, section, begins, ends } of stretches) {
    for (const each of Object.values(bus)) each.ring = section.ring ?? Infinity;
    const each = (part, play) => {
      const [pattern, level] = section[part] ?? [];
      if (!pattern) return;
      for (const { at, long, mark } of within(
        hits(turnOf(pattern, bar, section), bar),
        begins,
        ends,
      )) {
        const chord = chordAt(at);
        const strong = at % 4 === 0 ? 1 : at % 2 === 0 ? 0.92 : 0.82;
        const touch = level * strong * (1 + human(0.08)) * swellAt(section, at);
        const start = secondsAt(at) + human(0.005);
        damp(start);
        play({ at: start, long: long * eighth, level: touch }, mark, chord, at);
      }
    };
    /** 节奏型里的一个记号是哪几个音。 */
    const pitches = (mark, chord) => {
      if (mark === "_") return [chord.low - 12];
      return mark === "x" ? chord.notes : mark === "0" ? [chord.low] : [chord.notes[mark - 1]];
    };

    for (const hand of ["keys", "hands"])
      each(hand, (hit, mark, chord) =>
        pitches(mark, chord).forEach((note, i) =>
          // 一个和弦从低到高滚上去，隔几毫秒。
          keys(bus.chords, { ...hit, at: hit.at + i * 0.007, note, side: (i - 1.5) * 0.36 }),
        ),
      );
    each("pluck", (hit, mark, chord, at) =>
      pitches(mark, chord).forEach((note) => {
        const side = at % 2 === 0 ? 0.42 : 0.18;
        pluck(bus.strings, { ...hit, note: note + (mark === "0" ? 12 : 0), side, random });
      }),
    );
    each("box", (hit, mark, chord) =>
      pitches(mark, chord).forEach((note) =>
        box(bus.strings, { ...hit, level: hit.level * 0.55, note: note + 12, side: -0.35 }),
      ),
    );
    each("pad", (hit, mark, chord, at) => {
      // 两个和弦的小节里，铺底在换和弦的地方也换。
      const parts = chords.filter((c) => c.at < at + hit.long / eighth && c.at + c.long > at);
      for (const part of parts) {
        const from = max(at, part.at);
        const long = min(at + hit.long / eighth, part.at + part.long) - from;
        pad(bus.chords, {
          at: secondsAt(from),
          long: long * eighth,
          notes: part.notes,
          level: hit.level * 0.17,
        });
      }
    });
    each("bass", (hit, mark, chord, at) => {
      const next = chords.find((other) => other.at > at) ?? chord;
      // 过渡音停在下一个低音旁边的那个调内音上，从现在这边走过去。
      const scale = [0, 2, 4, 5, 7, 9, 11].map((step) => (step + pitchClass(song.key)) % 12);
      const way = next.low >= chord.low ? -1 : 1;
      let step = next.low + way;
      while (!scale.includes(step % 12)) step += way;
      const note = mark === "o" ? chord.low + 12 : mark === "n" ? step : chord.low;
      bass(bus.bass, { ...hit, long: hit.long * 0.92, note });
    });

    // 脉冲是机器，一下都不差。
    each("pulse", (hit, mark, chord, at) =>
      pitches(mark, chord).forEach((note) => pulse(bus.pulse, { ...hit, at: secondsAt(at), note })),
    );
    for (const hand of ["piano", "low"])
      each(hand, (hit, mark, chord, at) => {
        // 踩着踏板：和弦不换，音就不停。
        const long = max(hit.long, (min(chord.at + chord.long, ends) - at) * eighth);
        const notes = pitches(mark, chord);
        notes.forEach((note, i) => {
          const start = hit.at + i * 0.012;
          const loud = hit.level * (notes.length > 1 ? 0.7 : 1);
          const side = max(-0.6, min(0.6, (note - 62) * 0.025));
          piano(bus.piano, { at: start, long, note, level: loud, side, random });
        });
      });
    for (const [part, play] of [
      ["bows", bows],
      ["frost", frost],
    ])
      each(part, (hit, mark, chord, at) => {
        const end = at + hit.long / eighth;
        for (const same of chords.filter((c) => c.at < end && c.at + c.long > at)) {
          const begin = max(at, same.at);
          const long = (min(end, same.at + same.long) - begin) * eighth;
          play(bus[part], { at: secondsAt(begin), long, notes: same.notes, level: hit.level });
        }
      });
    each("upright", (hit, mark, chord) =>
      upright(bus.upright, { ...hit, note: mark === "o" ? chord.low + 12 : chord.low }),
    );
    each("dust", (hit) => dust(bus.drums, { ...hit, random }));

    if (section.crash && bar === floor(section.from)) {
      damp(secondsAt(begins));
      KIT.crash(bus.drums, secondsAt(begins), section.crash, random);
    }
    const [groove, level] = section.drums ?? [];
    for (const [drum, pattern] of Object.entries(song.grooves[groove] ?? {}))
      for (const { at, mark } of within(
        hits(turnOf(pattern, bar, section), bar),
        begins,
        ends,
        true,
      )) {
        const start = secondsAt(at) + human(drum === "kick" ? 0.002 : 0.004);
        damp(start);
        // 段落头上有镲的那一下，底鼓也踩重一点。
        const push =
          drum === "kick" && at === section.from * 8 ? 1 + 0.4 * (section.crash ?? 0) : 1;
        const loud = level * TOUCH[mark] * push * (1 + human(0.07)) * swellAt(section, at);
        KIT[drum](bus.drums, start, loud, random);
        if (drum === "kick") kicks.push({ at: start, level: loud });
      }
  }
  bus.strings.ring = Infinity;
  bus.piano.ring = Infinity;
  bus.drums.ring = Infinity;
  const voices = { box, pluck, keys, piano, boom };
  /** 除了弦，还有谁走自己那一路。 */
  const ways = { piano: bus.piano, boom: bus.drums };
  for (const { from, who, tune, level = 1 } of song.answers)
    for (const { at, long, note } of readTune(tune, from)) {
      const hit = { at: secondsAt(at) + human(0.005), long: long * eighth, note };
      damp(hit.at);
      const loud = 0.42 * (1 + human(0.08)) * level;
      voices[who](ways[who] ?? bus.strings, { ...hit, level: loud, side: -0.3, random });
    }

  const duck = duckedBy(kicks, frames, rate);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  const sends = [new Float32Array(frames), new Float32Array(frames)];
  const share = {
    lead: "melody",
    chords: "chords",
    strings: "chords",
    bass: "bass",
    drums: "drums",
    glass: "melody",
    reed: "melody",
    pulse: "bass",
    frost: "chords",
    piano: "chords",
    bows: "chords",
    upright: "bass",
  };
  for (const [name, { level, send, cut, air }] of Object.entries(MIX)) {
    // 这首歌没用到的不用混，前面没响的那一段也不用。
    const { first = frames } = bus[name];
    if (first >= frames) continue;
    const gain = level * (levels[share[name]] ?? 1);
    const fall = 1 - exp((-TAU * cut) / rate);
    const top = 1 - exp((-TAU * 2000) / rate);
    const yields = name !== "drums" && share[name] !== "melody";
    [bus[name].left, bus[name].right].forEach((side, s) => {
      let low = 0;
      let dull = 0;
      for (let i = first; i < frames; i += 1) {
        low += fall * (side[i] - low);
        const clear = side[i] - low;
        dull += top * (clear - dull);
        // 静音里这两个数会一直小下去，小到机器算得特别慢；听不见了就当 0。
        if (abs(low) < 1e-20) low = 0;
        if (abs(dull) < 1e-20) dull = 0;
        const x = (clear + air * (clear - dull)) * gain * (yields ? duck[i] : 1);
        out[s][i] += x;
        sends[s][i] += x * send;
      }
    });
  }
  const spans = song.sections.map((section, i, all) => {
    const [from, to] = [section, all[i + 1]].map((each) =>
      each ? song.first + each.from * 8 * eighth : Infinity,
    );
    return { section, from, to };
  });
  // 段落里写的 wet 是送给房间的多少，1 是原来那么多，0 是贴在耳边。
  for (const { section, from, to } of spans)
    if (section.wet !== undefined)
      for (const side of sends)
        for (let i = round(from * rate); i < min(frames, to * rate); i += 1) {
          const inside = max(0, min(1, (i / rate - from) / 0.01, (to - i / rate) / 0.01));
          side[i] *= 1 + (section.wet - 1) * inside;
        }
  const held = stops.map((stop) => round(stop * rate));
  room(sends, out, rate, held);
  for (const { section, from, to } of spans)
    if (section.through) through(out, from, min(to, frames / rate), section.through, rate);

  // 歌自己会收完；这里只保证最后一个采样是静音，剪短了也不会“啪”的一声。
  const end = min(0.1 * rate, frames / 2);
  return out.map((side) => {
    const played = tape(side, rate);
    for (let i = 0; i < frames; i += 1) {
      const x = played[i];
      const over = abs(x) - 0.6;
      // 冒尖的地方压圆，不削平。
      const soft = over > 0 ? sign(x) * (0.6 + 0.35 * tanh(over / 0.35)) : x;
      const left = (frames - i) / end;
      played[i] = soft * (left < 1 ? sin((left * PI) / 2) ** 2 : 1);
    }
    return played;
  });
}
