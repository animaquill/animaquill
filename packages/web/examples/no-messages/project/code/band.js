// 一支小乐队：照谱子（比如 song.js）把每样乐器合成出来，再混在一起。
// 这里不写任何一首歌的内容，换一份谱子就是另一首歌。
import { seeded } from "./math.js";

const { PI, abs, ceil, cos, exp, floor, max, min, round, sign, sin, tanh } = Math;

const TAU = 2 * PI;

// ---------------------------------------------------------------- 乐理

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const pitchClass = (name) =>
  (STEPS[name[0]] + (name[1] === "#" ? 1 : name[1] === "b" ? 11 : 0)) % 12;

/** "F#5" → 78；中央 C 是 C4，60。 */
export const noteNumber = (name) => pitchClass(name) + 12 * (Number(name.at(-1)) + 1);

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
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  maj: [0, 4, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  "7sus4": [0, 5, 7, 10],
  madd9: [0, 3, 7, 2],
  mmaj7: [0, 3, 7, 11],
  "7b9": [0, 4, 7, 10, 1],
};

/** "A7/C#" → { tones: 和弦里的音级, bass: 低音的音级 }。 */
export function readChord(name) {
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
    const low = chord.bass + (chord.bass < 3 ? 48 : 36);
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

/** 铜管吹开时的亮。 */
const BRIGHT = table(1, 0.8, 0.62, 0.46, 0.33, 0.23, 0.15, 0.09, 0.05);

/** 闭着嘴哼的“呜”。 */
const HUM = table(1, 0.36, 0.14, 0.05, 0.02);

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
  const whole = ceil((long + tail) * rate);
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

/** 钢琴：每个音两根弦，差一点点；高的泛音先散。levels 是各次泛音的响度，knock 是琴槌有多响。 */
function piano(bus, { at, long, note, level, side, random }, levels, knock) {
  const { rate } = bus;
  const ring = 1.3 * 2 ** ((60 - note) / 26);
  const parts = levels.map((loud, i) => ({
    // 弦有硬度，泛音比整数倍高一点。
    turn: ((hertz(note) * (i + 1) * (1 + 0.0004 * (i + 1) ** 2)) / rate) * SIZE,
    loud: loud * (0.6 + 0.4 * min(1.2, level)) ** i,
    fade: fading(ring / (1 + 0.7 * i), rate),
  }));
  const [first] = parts;
  const dust = band(random, 90, 650, rate);
  const now = { knock };
  const settle = fading(0.018, rate);
  draw(bus, { at, rise: 0.005, long, release: 0.09, tail: 0.35, level, side }, (i) => {
    let sum = 0.45 * first.loud * SINE[(1.0009 * first.turn * i) & LAST];
    for (const part of parts) {
      sum += part.loud * SINE[(part.turn * i) & LAST];
      part.loud *= part.fade;
    }
    now.knock *= settle;
    return 0.75 * sum + now.knock * dust();
  });
}

/** 踩着弱音踏板的钢琴：闷，离得近，听得见琴槌。 */
const felt = (bus, hit) => piano(bus, hit, [1, 0.3, 0.1, 0.03], 1.5);

/** 敞开盖子的钢琴。 */
const grand = (bus, hit) => piano(bus, hit, [1, 0.55, 0.34, 0.2, 0.12, 0.07], 0.8);

/** 铝片琴：比八音盒亮，响得久。 */
function bells(bus, { at, note, level, side }) {
  const turn = (hertz(note) / bus.rate) * SIZE;
  const soon = fading(0.16, bus.rate);
  const now = { over: 0.3 };
  draw(bus, { at, rise: 0.002, long: 1.7, decay: 0.6, level, side }, (i) => {
    now.over *= soon;
    return SINE[(turn * i) & LAST] + now.over * SINE[(2.76 * turn * i) & LAST];
  });
}

/** 铜管：吹开时一下子变亮，再收圆；音头从下面一点顶上来。 */
function brass(bus, { at, long, note, level, side }) {
  const { rate } = bus;
  const step = (hertz(note) / rate) * SIZE;
  const open = 1 - fading(0.022, rate);
  const close = fading(0.16, rate);
  const now = { phase: 0.5, wide: 0.001, push: 0.99, bend: 0.018 };
  draw(bus, { at, rise: 0.018, long, release: 0.05, tail: 0.22, level, side }, (i) => {
    now.bend *= 0.9994;
    now.phase += step * (1 - now.bend);
    now.push *= close;
    now.wide += open * (0.3 + 0.5 * now.push * min(1.2, level) - now.wide);
    const p = now.phase & LAST;
    const shake = 1 + 0.03 * SINE[((5 * i * SIZE) / rate) & LAST];
    return shake * (SINE[p] + now.wide * (BRIGHT[p] - SINE[p]));
  });
}

/** 拨出来的低音提琴：手指一勾，“嘭”一声就散，泛音多，小喇叭上也听得见。 */
function upright(bus, { at, long, note, level, random }) {
  const { rate } = bus;
  const turn = (hertz(note) / rate) * SIZE;
  const skin = band(random, 250, 1400, rate);
  const now = { over: 0.75, high: 0.4, pull: 0.5 };
  const soon = fading(0.22, rate);
  const sooner = fading(0.08, rate);
  const gone = fading(0.012, rate);
  draw(bus, { at, rise: 0.006, long, decay: 0.7, release: 0.06, tail: 0.18, level }, (i) => {
    const p = turn * i;
    now.over *= soon;
    now.high *= sooner;
    now.pull *= gone;
    const high = now.high * (SINE[(3 * p) & LAST] + 0.5 * SINE[(4 * p) & LAST]);
    return 1.25 * SINE[p & LAST] + now.over * SINE[(2 * p) & LAST] + high + now.pull * skin();
  });
}

/** 很低的长音，慢慢进来，慢慢走。 */
function drone(bus, { at, long, note, level }) {
  const turn = (hertz(note) / bus.rate) * SIZE;
  draw(bus, { at, rise: 0.35, long, release: 0.3, tail: 1, level }, (i) => {
    const sway = 1 + 0.12 * SINE[((0.7 * i * SIZE) / bus.rate) & LAST];
    return sway * (SINE[(turn * i) & LAST] + 0.3 * SINE[(2.003 * turn * i) & LAST]);
  });
}

/** 一群人哼一句：高低八度都有人，各自差一点点，音和音之间滑过去，长音慢慢颤起来。 */
function crowd(bus, notes, random) {
  const { rate } = bus;
  const last = notes.at(-1);
  // [移几个八度, 响度, 左右]
  for (const [octave, loud, side] of [
    [0, 0.42, -0.45],
    [0, 0.42, 0.5],
    [0, 0.3, 0.05],
    [-1, 0.4, -0.2],
    [-1, 0.36, 0.3],
  ]) {
    const off = (random() * 2 - 1) * 0.09 + octave * 12;
    const late = random() * 0.018;
    const pace = 4.7 + random();
    const start = notes[0].at + late;
    const long = last.at + last.long - start;
    const glide = 1 - fading(0.024, rate);
    const open = 1 - fading(0.02, rate);
    const shut = 1 - fading(0.05, rate);
    const now = { n: -1, pitch: notes[0].note - 0.8, step: 0.01, phase: 0.5, loud: 0.001 };
    draw(bus, { at: start, rise: 0.01, long, tail: 0.35, level: loud, side }, (i) => {
      const time = start + i / rate;
      if (now.n + 1 < notes.length && time >= notes[now.n + 1].at) now.n += 1;
      const { note, at, long: lasts, level, ring } = notes[max(now.n, 0)];
      const next = notes[now.n + 1];
      const tongue = next && next.at - time < 0.035 ? 0.45 : 1;
      const held = ring ? exp(-max(0, time - at) / ring) : 1;
      const target = time < at + lasts ? level * tongue * held : 0;
      now.loud += (target > now.loud ? open : shut) * (target - now.loud);
      now.pitch += glide * (note - now.pitch);
      if (i % 16 === 0) {
        const shake = 0.2 * min(1, max(0, (time - at - 0.18) / 0.3));
        now.step = hertz(now.pitch + off + shake * sin(TAU * pace * time)) / rate;
      }
      now.phase += now.step * SIZE;
      return now.loud * HUM[now.phase & LAST];
    });
  }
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

/** 小件和人：刷子、脚步、拍手、铃鼓、倒着放的镲、放映机的哒哒声。 */
Object.assign(KIT, {
  brush(bus, at, level, random) {
    const noise = band(random, 1500, 6000, bus.rate);
    const swell = SIZE / 2 / (0.17 * bus.rate);
    const shape = { at, rise: 0.012, long: 0.17, level: level * 0.55, side: 0.25 };
    draw(bus, shape, (i) => noise() * SINE[(swell * i) & LAST]);
  },
  slap(bus, at, level, random) {
    strike(bus, at, level, 0.12, [[210, 0.14, 0.03]], [1300, 5200, 0.6, 0.045], random);
  },
  step(bus, at, level, random) {
    const floorboard = [
      [92, 0.75, 0.035],
      [310, 0.12, 0.018],
    ];
    strike(bus, at, level, -0.15, floorboard, [150, 900, 0.7, 0.016], random);
  },
  /** 七个人一起拍，谁也不会正好同时。 */
  clap(bus, at, level, random) {
    for (let k = 0; k < 7; k += 1) {
      const low = 750 + 500 * random();
      const from = at + (k ? random() * 0.022 : 0);
      const hiss = [low, low * 3.2, 0.5, 0.014 + 0.012 * random()];
      strike(bus, from, level * 0.62, random() * 1.6 - 0.8, [], hiss, random);
    }
  },
  tamb(bus, at, level, random) {
    const jingles = [
      [5870, 0.07, 0.05],
      [7310, 0.05, 0.04],
    ];
    strike(bus, at, level, 0.5, jingles, [5200, 9500, 0.42, 0.034], random);
  },
  /** 倒着放的镲，半秒里涨起来，正好停在下一拍。 */
  swell(bus, at, level, random) {
    for (const side of [-0.7, 0.7]) {
      const noise = band(random, 1800, 7000, bus.rate);
      const long = 0.52 * bus.rate;
      const shape = { at, rise: 0.05, long: 0.52, level: level * 0.4, side };
      draw(bus, shape, (i) => noise() * (i / long) ** 2);
    }
  },
  tick(bus, at, level, random) {
    strike(bus, at, level, 0.3, [[2100, 0.1, 0.004]], [1500, 5000, 0.5, 0.005], random);
  },
});

const TOUCH = { X: 1, x: 0.72, ",": 0.32 };

// ---------------------------------------------------------------- 混音

/** 房间：八条长短不同的延迟互相喂，高音先散掉。左右各听四条，所以宽。 */
function room(sends, out, rate) {
  const sizes = [1307, 1523, 1741, 1987, 2243, 2473, 2711, 2963];
  const lines = sizes.map((size) => new Float32Array(round((size * rate) / 48000)));
  const keep = lines.map((line) => 10 ** ((-3 * line.length) / (1.2 * rate)));
  const at = new Int32Array(8);
  const soft = new Float64Array(8);
  const heard = new Float64Array(8);
  const early = round(0.014 * rate);
  for (let i = early; i < out[0].length; i += 1) {
    let sum = 0;
    for (let n = 0; n < 8; n += 1) {
      soft[n] += 0.5 * (lines[n][at[n]] - soft[n]);
      heard[n] = soft[n] * keep[n];
      sum += heard[n] / 4;
    }
    for (let n = 0; n < 8; n += 1) {
      const line = lines[n];
      line[at[n]] = heard[n] - sum + sends[n % 2][i - early];
      at[n] = at[n] + 1 === line.length ? 0 : at[n] + 1;
    }
    out[0][i] += 0.5 * (heard[0] - heard[2] + heard[4] - heard[6]);
    out[1][i] += 0.5 * (heard[1] - heard[3] + heard[5] - heard[7]);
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

/** 听起来像旧收音机、隔着一堵墙：只留每段 low 到 high 赫兹的，段头段尾 40 毫秒里换过去。 */
function narrowed(sides, spans, rate) {
  for (const side of sides) {
    const clean = side.slice();
    for (const { from, to, low, high, gain } of spans) {
      const up = 1 - exp((-TAU * high) / rate);
      const down = 1 - exp((-TAU * low) / rate);
      const at = new Float64Array(4);
      const edge = 0.04 * rate;
      // 早一点开始算，换过去时滤波器已经稳了。
      const start = max(0, round((from - 0.1) * rate));
      for (let i = start; i < min(side.length, to * rate + edge); i += 1) {
        at[0] += up * (clean[i] - at[0]);
        at[1] += up * (at[0] - at[1]);
        at[2] += down * (at[1] - at[2]);
        at[3] += down * (at[1] - at[2] - at[3]);
        const wet =
          max(0, min(1, (i - from * rate) / edge)) * min(1, (to * rate + edge - i) / edge);
        side[i] += wet * (gain * (at[1] - at[2] - at[3]) - clean[i]);
      }
    }
  }
}

/** 停顿：从 from 秒起压到 level，到 to 秒正好放开。 */
function hushed(sides, { from, to, level = 0, fall = 0.05 }, rate) {
  for (const side of sides)
    for (let i = max(0, round(from * rate)); i < min(side.length, to * rate); i += 1) {
      const t = i / rate;
      const shut = min(1, (t - from) / fall, (to - t) / 0.006);
      side[i] *= 1 - (1 - level) * sin((shut * PI) / 2) ** 2;
    }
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

/** 每一路多响、送多少给房间、从多少赫兹往下切掉（免得糊）、2000 赫兹往上提多少（免得闷）。 */
const MIX = {
  lead: { level: 0.135, send: 0.26, cut: 220, air: 0.5 },
  chords: { level: 0.096, send: 0.16, cut: 170, air: 0.9 },
  strings: { level: 0.145, send: 0.34, cut: 240, air: 0.6 },
  bass: { level: 0.155, send: 0, cut: 32, air: 0 },
  drums: { level: 0.39, send: 0.05, cut: 28, air: 0.25 },
};

/** 谱子的 voices 能挑的乐器。lead 里 crowd 唱整句，别的一个音一个音弹。 */
const VOICES = { keys, felt, grand, box, bells, brass, pluck, bass, upright };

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

/**
 * 把整首歌弹出来，返回左右两个声道。
 * 谱子除了必写的，还能写：
 * voices，每个声部用什么乐器，整首的或一段的：{ keys: "felt", bass: "upright", lead: [[乐器, 响度, 移几个半音]] }；
 * 段落的 swing（这一段的摇摆）、tone（只留 [从, 到] 赫兹，第三个数是补多少响度）；
 * hush，停顿：[{ from, to, level, only }]，only 是只压哪几路，不写就全停，连余音；
 * mix，改 MIX 里的数。
 * levels 是 { melody, chords, bass, drums }，1 是原来的响度。
 */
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
    const swing = sectionAt(floor(at / 8))?.swing ?? song.swing;
    const swung = x < 1 ? x * (1 + swing) : 1 + swing + (x - 1) * (1 - swing);
    return song.first + (beat + swung) * eighth;
  };

  const chords = readChords(song);
  const chordAt = (at) => chords.findLast((chord) => chord.at <= at);
  const bars = song.chords.trim().split(/[|\n]/).length;
  const sectionAt = (bar) => song.sections.findLast((section) => section.from <= bar);
  const voicesAt = (bar) => ({ ...song.voices, ...sectionAt(bar)?.voices });

  // 主旋律：口哨唱，电钢在下面轻轻跟着，让每个字的头清楚。
  const lines = readLines(song);
  lines.forEach(({ notes }, i) => {
    const next = lines[i + 1]?.notes[0].at;
    const sung = notes.map(({ at, long, note }, n) => {
      const top = 0.86 + (note - 74) * 0.008 + (at % 4 === 0 ? 0.08 : 0) + human(0.04);
      const stop = n === notes.length - 1 ? breathAt(notes[n], next) : at + long;
      const { melody = 1, ring } = sectionAt(floor(at / 8));
      const level = top * melody;
      // 反拍只跟半份摇摆，不然词会被拖着走。
      const start = (secondsAt(at) + song.first + at * eighth) / 2 + human(0.006);
      return { at: start, long: song.first + stop * eighth - start, note, level, ring };
    });
    const { lead } = voicesAt(floor(notes[0].at / 8));
    if (lead) {
      // 一句里先涨后收。
      const shaped = sung.map((each, n) => {
        const arc = 0.86 + 0.24 * sin((PI * (n + 0.5)) / sung.length);
        return { ...each, level: each.level * arc };
      });
      for (const [who, loud, up = 0] of lead) {
        const part = shaped.map((each) => {
          return { ...each, note: each.note + up, level: each.level * loud, side: 0.08, random };
        });
        if (who === "crowd") crowd(bus.lead, part, random);
        else
          for (const each of part) VOICES[who]({ ...bus.lead, ring: each.ring ?? Infinity }, each);
      }
      return;
    }
    whistle(bus.lead, sung, random);
    for (const each of sung) keys(bus.lead, { ...each, level: each.level * 0.2, side: -0.12 });
  });

  const kicks = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const section = sectionAt(bar);
    const voices = voicesAt(bar);
    for (const each of Object.values(bus)) each.ring = section.ring ?? Infinity;
    const each = (part, play) => {
      const [pattern, level] = section[part] ?? [];
      if (!pattern) return;
      for (const { at, long, mark } of hits(pattern, bar)) {
        const chord = chordAt(at);
        const strong = at % 4 === 0 ? 1 : at % 2 === 0 ? 0.92 : 0.82;
        const touch = level * strong * (1 + human(0.08));
        const start = secondsAt(at) + human(0.005);
        play({ at: start, long: long * eighth, level: touch }, mark, chord, at);
      }
    };
    /** 节奏型里的一个记号是哪几个音。 */
    const pitches = (mark, chord) =>
      mark === "x" ? chord.notes : mark === "0" ? [chord.low] : [chord.notes[mark - 1]];

    for (const hand of ["keys", "hands"])
      each(hand, (hit, mark, chord) =>
        pitches(mark, chord).forEach((note, i) =>
          // 一个和弦从低到高滚上去，隔几毫秒。
          VOICES[voices.keys ?? "keys"](bus.chords, {
            ...hit,
            at: hit.at + i * 0.007,
            note,
            side: (i - 1.5) * 0.36,
            random,
          }),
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
      VOICES[voices.bass ?? "bass"](bus.bass, { ...hit, long: hit.long * 0.92, note, random });
    });
    each("brass", (hit, mark, chord) =>
      pitches(mark, chord).forEach((note, i) =>
        brass(bus.chords, { ...hit, level: hit.level * 0.5, note, side: (i - 1.5) * 0.4 }),
      ),
    );
    each("bells", (hit, mark, chord) =>
      pitches(mark, chord).forEach((note) =>
        bells(bus.strings, { ...hit, level: hit.level * 0.4, note: note + 24, side: 0.45 }),
      ),
    );
    each("drone", (hit, mark, chord, at) => {
      const end = at + hit.long / eighth;
      const parts = chords.filter((c) => c.at < end && c.at + c.long > at);
      // 低音没变就接着响，不重新起音。
      parts.forEach(({ low, at: starts }, i) => {
        if (parts[i - 1]?.low === low) return;
        const from = max(at, starts);
        const to = parts.slice(i).find((part) => part.low !== low)?.at ?? end;
        drone(bus.bass, { ...hit, at: secondsAt(from), long: (to - from) * eighth, note: low });
      });
    });

    if (section.crash && bar === section.from)
      KIT.crash(bus.drums, secondsAt(bar * 8), section.crash, random);
    const [groove, level] = section.drums ?? [];
    for (const [drum, pattern] of Object.entries(song.grooves[groove] ?? {}))
      for (const { at, mark } of hits(pattern, bar)) {
        const start = secondsAt(at) + human(drum === "kick" ? 0.002 : 0.004);
        // 段落头上有镲的那一下，底鼓也踩重一点。
        const push =
          drum === "kick" && at === section.from * 8 ? 1 + 0.4 * (section.crash ?? 0) : 1;
        const loud = level * TOUCH[mark] * push * (1 + human(0.07));
        KIT[drum](bus.drums, start, loud, random);
        if (drum === "kick") kicks.push({ at: start, level: loud });
      }
  }
  bus.strings.ring = Infinity;
  for (const { from, who, tune } of song.answers)
    for (const { at, long, note } of readTune(tune, from)) {
      const hit = { at: secondsAt(at) + human(0.005), long: long * eighth, note };
      VOICES[who](bus.strings, { ...hit, level: 0.42 * (1 + human(0.08)), side: -0.3, random });
    }

  const hushes = (song.hush ?? []).map((each) => {
    const [from, to] = [each.from, each.to].map(
      ([bar, at]) => song.first + (bar * 8 + at) * eighth,
    );
    return { ...each, from, to };
  });
  for (const hush of hushes)
    for (const name of hush.only ?? []) hushed([bus[name].left, bus[name].right], hush, rate);

  const duck = duckedBy(kicks, frames, rate);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  const sends = [new Float32Array(frames), new Float32Array(frames)];
  const share = {
    lead: "melody",
    chords: "chords",
    strings: "chords",
    bass: "bass",
    drums: "drums",
  };
  for (const [name, usual] of Object.entries(MIX)) {
    const { level, send, cut, air } = { ...usual, ...song.mix?.[name] };
    const gain = level * (levels[share[name]] ?? 1);
    const fall = 1 - exp((-TAU * cut) / rate);
    const top = 1 - exp((-TAU * 2000) / rate);
    const yields = name !== "drums" && name !== "lead";
    [bus[name].left, bus[name].right].forEach((side, s) => {
      let low = 0;
      let dull = 0;
      for (let i = 0; i < frames; i += 1) {
        low += fall * (side[i] - low);
        // 长时间没声音时，小到这样的数算起来慢几十倍，归零。
        if (low < 1e-30 && low > -1e-30) low = 0;
        const clear = side[i] - low;
        dull += top * (clear - dull);
        if (dull < 1e-30 && dull > -1e-30) dull = 0;
        const x = (clear + air * (clear - dull)) * gain * (yields ? duck[i] : 1);
        out[s][i] += x;
        sends[s][i] += x * send;
      }
    });
  }
  room(sends, out, rate);

  const spans = song.sections.flatMap(({ from, tone }, i) => {
    if (!tone) return [];
    const [low, high, gain = 1] = tone;
    const to = song.sections[i + 1]?.from ?? bars;
    return [{ from: secondsAt(from * 8), to: secondsAt(to * 8), low, high, gain }];
  });
  narrowed(out, spans, rate);
  for (const hush of hushes) if (!hush.only) hushed(out, hush, rate);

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
