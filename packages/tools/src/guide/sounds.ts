/**
 * The two programs of howto/make-sound, which AI copies as they stand into sound.add. They are short
 * because each is read and written as a whole, and have single quotes and one space a level because
 * they travel in JSON.
 */

/**
 * Background music as long as its clip: chords, a tune on them, bass and a light beat. Whole bars
 * fill the clip, so the last one, on the home chord, ends with it.
 */
export const MUSIC = `// scale, chords (4 for 8 bars, 4 for the next 8), busy, beat, bright
const MOODS = {
 平静: ['024579b', '05343425', 4, 0, .3],
 明亮: ['024579b', '04533045', 6, 1, .8],
 好奇: ['024679b', '01254152', 5, .6, .6],
 紧张: ['023578a', '05345603', 7, 1.3, .5],
};
const { max, min, round, random, PI } = Math;
const wave = dull => Float32Array.from({ length: 32768 }, (_, i) =>
 [1, 2, 3, 4, 5, 6].reduce((sum, n) => sum + Math.sin(n * i * PI / 16384) / n ** dull, 0));
const RICH = wave(1.1), ROUND = wave(1.9), HISS = RICH.map(() => random() - .5);
aq.sound(({ duration, frames, sampleRate: rate, params }) => {
 const [scale, chords, busy, beat, bright] = MOODS[params.mood];
 const bars = max(2, round(duration * params.tempo / 240)), bar = duration / bars, step = bar / 8;
 const [out, wet] = [1, 2].map(() => [1, 2].map(() => new Float32Array(frames)));
 const pitch = (degree, top) => {
  let note = 60 + 'C D EF G A B'.indexOf(params.key) + parseInt(scale[degree % 7], 12);
  while (note > top) note -= 12;
  return note;
 };
 const play = (bus, wave, note, at, length, level, side, rise, fall) => {
  const from = round(at * rate), count = min(length * rate, frames - from);
  const speed = 2 ** ((note - 69) / 12) * 440 * 32768 / rate;
  for (let i = 0; i < count; i++) {
   const x = wave[i * speed & 32767] * level * min(1, i / rise / rate, 4 - 4 * i / count);
   level *= 1 - 1 / fall / rate;
   bus[0][from + i] += x * (1 - side);
   bus[1][from + i] += x * (1 + side);
  }
 };
 let figure, walk = 2;
 for (let n = 0; n < bars; n++) {
  const left = bars - 1 - n, root = [0, 4][left] ?? +chords[(n & 8) / 2 + n % 4];
  if (n % 8 < 1) figure = Array.from({ length: 16 }, (_, i) => {
   walk = max(0, min(4, walk + round(random() * 4 - 2)));
   return i % 8 && random() * 8 > busy ? 9 : walk;
  });
  for (let i = 0; i < 8; i++) {
   const at = n * bar + i * step, odd = i % 2, up = left ? figure[n % 2 * 8 + i] : i;
   play(wet, RICH, (i < 6 ? pitch(root + i - odd, 69) : pitch(2, 81)) + odd / 12, n * bar, bar * 1.35, .045, odd - .5, bar * .3, 99);
   if (up < 5) {
    const note = pitch(root + up % 3 * 2, 74) + (up > 2 ? 24 : 12), level = .17 - odd * .05 + random() * .05;
    play(wet, ROUND, note, at, 1.8, level, .2, .003, .45);
    play(wet, RICH, note, at, .5, level * bright, .2, .002, .08);
   }
   if (left ? i % (beat > 1 ? 2 : 5) < 1 : !i) play(out, ROUND, pitch(root, 48), at, step * (left ? 3 : 8), .24, 0, .01, .7);
   if (!left || n < min(4, bars / 4)) continue;
   if (i % 4 < 1) play(out, ROUND, 33, at, .25, beat / 4, 0, .004, .07);
   play(out, HISS, -43, at, .1, beat * (.05 + odd * .07), .3, .004, .03);
  }
 }
 [1423, 1693, 1951, 2237, 2539, 2833, 3121, 3469, 3 * step * rate, 4 * step * rate].map(round).forEach((size, i) => {
  const line = new Float32Array(size), [back, level] = i < 8 ? [.82, .12] : [.3, .3];
  for (let t = 0, soft = 0; t < frames; t++) {
   soft += (line[t % size] - soft) / 2;
   line[t % size] = wet[i % 2][t] + soft * back;
   out[i % 2][t] += soft * level;
  }
 });
 let power = 1e-9;
 out.forEach((side, c) => side.forEach((_, t) => power += (side[t] += wet[c][t]) ** 2 / frames));
 return out.map(side => side.map((x, t) =>
  .8 * Math.tanh(x / 4 / power ** .5) * min(1, t / 2e4, (frames - t) / rate / bar * 1.4)));
});
`;

/** Short sound effects, one for each clip: param.kind says which. All have the same peak. */
export const EFFECTS = `const { sin, exp, min, max, abs, random, PI } = Math;
aq.sound(({ duration, frames, sampleRate: rate, params }) => {
 const out = [1, 2].map(() => new Float32Array(frames));
 let peak = 0;
 const add = (at, length, level, side, rise, fall, sample) => {
  const from = Math.round(at * rate), end = min(frames, from + length * rate);
  for (let i = from; i < end; i++) {
   const t = (i - from) / rate, x = sample(t) * level * min(1, t / rise, 20 - 20 * t / length) * exp(-t / fall);
   out[0][i] += x * (1 - side);
   out[1][i] += x * (1 + side);
   peak = max(peak, abs(out[0][i]), abs(out[1][i]));
  }
 };
 const tone = (from, to = from, glide = 1) => {
  let phase = 0;
  return t => sin(phase += 2 * PI * (to + (from - to) * exp(-t / glide)) / rate);
 };
 const air = pitch => {
  let low = 0, band = 0;
  return t => {
   const f = 2 * sin(PI * pitch(t) / rate);
   band += f * (random() - .5 - low - band / 2);
   return low += f * band;
  };
 };
 const bell = (at, pitch, side, fall) => [1, .3, .1].forEach((level, i) =>
  add(at, fall * 5, level, side, .002, fall / (i + 1), tone(pitch * [1, 2.76, 5.4][i])));
 const key = (at, pitch, level) => {
  add(at, .03, level, 0, .001, .006, air(() => pitch));
  add(at, .05, level / 3, 0, .001, .01, tone(pitch / 3));
 };
 const swell = t => sin(PI * min(1, t / .85)) ** 2;
 ({
  转场呼啸: () => [-.7, .7].forEach(side => {
   const gust = air(t => 200 + 2200 * swell(t));
   add(.04 + side / 20, .85, 1, side, .05, 9, t => gust(t) * swell(t));
  }),
  弹出: () => add(0, .16, 1, 0, .003, .05, tone(260, 760, .03)),
  叮: () => bell(0, 1318, 0, .3),
  点击: () => key(0, 3000, 1),
  上升: () => {
   const wind = air(t => 300 * 9 ** (t / 1.4));
   add(0, 1.4, 1, 0, 1.4, 9, t => t * wind(t));
  },
  落地: () => {
   add(0, .5, 1, 0, .003, .12, tone(220, 55, .035));
   add(0, .1, 2, 0, .002, .03, air(() => 700));
  },
  闪光: () => [0, 4, 7, 11, 14, 19].forEach((up, i) => bell(i * .06, 1047 * 2 ** (up / 12), i % 2 - .5, .2)),
  打字: () => {
   for (let at = 0; at < duration - .05; at += .08 + random() * .08) key(at, 2000 + random() * 900, .6 + random() * .4);
  },
 })[params.kind]();
 return out.map(side => side.map((x, i) => x * .4 / peak * min(1, (frames - i) / 240)));
});
`;
