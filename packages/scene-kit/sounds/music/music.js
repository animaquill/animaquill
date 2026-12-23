// Background music as long as its clip: chords, a tune on them, bass and a light beat. Whole bars
// fill the clip, so the last one, on the home chord, ends with it.

// How fast, in beats a minute; the seven notes of the scale; the chords of 8 bars, then of the next
// 8; how much the tune plays, how loud the beat is, how bright it all sounds.
const MOODS = {
  平静: { bpm: 70, scale: "024579b", chords: "05343425", busy: 4, beat: 0, bright: 0.3 },
  明亮: { bpm: 100, scale: "024579b", chords: "04533045", busy: 6, beat: 1, bright: 0.8 },
  好奇: { bpm: 90, scale: "024679b", chords: "01254152", busy: 5, beat: 0.6, bright: 0.6 },
  紧张: { bpm: 110, scale: "023578a", chords: "05345603", busy: 7, beat: 1.3, bright: 0.5 },
};
const { max, min, round, random, PI } = Math;

/** One turn of a tone and its overtones, which are the quieter the duller it is. */
const wave = (dull) =>
  Float32Array.from({ length: 32768 }, (_, i) =>
    [1, 2, 3, 4, 5, 6].reduce((sum, n) => sum + Math.sin((n * i * PI) / 16384) / n ** dull, 0),
  );
const RICH = wave(1.1);
const ROUND = wave(1.9);
const HISS = RICH.map(() => random() - 0.5);

aq.sound(({ duration, frames, sampleRate: rate, params }) => {
  const { bpm, scale, chords, busy, beat, bright } = MOODS[params.mood] ?? MOODS.平静;
  const bars = max(2, round((duration * bpm * (params.tempo ?? 1)) / 240));
  const bar = duration / bars;
  const step = bar / 8;
  // What stays dry, and what the room and the echo get too.
  const [out, wet] = [1, 2].map(() => [1, 2].map(() => new Float32Array(frames)));

  /** A note of the scale, by its number in the key, no higher than `top`. */
  const pitch = (degree, top) => {
    let note = 60 + max(0, "C D EF G A B".indexOf(params.key)) + parseInt(scale[degree % 7], 12);
    while (note > top) note -= 12;
    return note;
  };
  const play = (bus, shape, note, at, length, level, side, rise, fall) => {
    const from = round(at * rate);
    const count = min(length * rate, frames - from);
    const speed = (2 ** ((note - 69) / 12) * 440 * 32768) / rate;
    for (let i = 0; i < count; i += 1) {
      const x = shape[(i * speed) & 32767] * level * min(1, i / rise / rate, 4 - (4 * i) / count);
      level *= 1 - 1 / fall / rate;
      bus[0][from + i] += x * (1 - side);
      bus[1][from + i] += x * (1 + side);
    }
  };

  let figure;
  let walk = 2;
  for (let n = 0; n < bars; n += 1) {
    const left = bars - 1 - n;
    // The last two bars lead home.
    const root = [0, 4][left] ?? Number(chords[(n & 8) / 2 + (n % 4)]);
    // A new tune of two bars every eight: it wanders over the notes of the chord.
    if (n % 8 === 0)
      figure = Array.from({ length: 16 }, (_, i) => {
        walk = max(0, min(4, walk + round(random() * 4 - 2)));
        return i % 8 && random() * 8 > busy ? 9 : walk;
      });
    for (let i = 0; i < 8; i += 1) {
      const at = n * bar + i * step;
      const odd = i % 2;
      const up = left ? figure[(n % 2) * 8 + i] : i;
      // The chord, each note twice and a little apart.
      const chord = (i < 6 ? pitch(root + i - odd, 69) : pitch(2, 81)) + odd / 12;
      play(wet, RICH, chord, n * bar, bar * 1.35, 0.045, odd - 0.5, bar * 0.3, 99);
      if (up < 5) {
        const note = pitch(root + (up % 3) * 2, 74) + (up > 2 ? 24 : 12);
        const level = 0.17 - odd * 0.05 + random() * 0.05;
        play(wet, ROUND, note, at, 1.8, level, 0.2, 0.003, 0.45);
        play(wet, RICH, note, at, 0.5, level * bright, 0.2, 0.002, 0.08);
      }
      if (left ? i % (beat > 1 ? 2 : 5) === 0 : i === 0)
        play(out, ROUND, pitch(root, 48), at, step * (left ? 3 : 8), 0.24, 0, 0.01, 0.7);
      // The beat comes in after a while, and not in the last bar.
      if (!left || n < min(4, bars / 4)) continue;
      if (i % 4 === 0) play(out, ROUND, 33, at, 0.25, beat / 4, 0, 0.004, 0.07);
      play(out, HISS, -43, at, 0.1, beat * (0.05 + odd * 0.07), 0.3, 0.004, 0.03);
    }
  }

  // A room, of lines that feed back, and two echoes in time with the bars.
  const lines = [1423, 1693, 1951, 2237, 2539, 2833, 3121, 3469, 3 * step * rate, 4 * step * rate];
  lines.map(round).forEach((size, i) => {
    const line = new Float32Array(size);
    const [back, level] = i < 8 ? [0.82, 0.12] : [0.3, 0.3];
    for (let t = 0, soft = 0; t < frames; t += 1) {
      soft += (line[t % size] - soft) / 2;
      line[t % size] = wet[i % 2][t] + soft * back;
      out[i % 2][t] += soft * level;
    }
  });

  // The same loudness whatever plays, no sharp peaks, and a way in and out.
  let power = 1e-9;
  out.forEach((side, c) =>
    side.forEach((_, t) => {
      side[t] += wet[c][t];
      power += side[t] ** 2 / frames;
    }),
  );
  return out.map((side) =>
    side.map(
      (x, t) =>
        0.8 * Math.tanh(x / 4 / power ** 0.5) * min(1, t / 2e4, ((frames - t) / rate / bar) * 1.4),
    ),
  );
});
