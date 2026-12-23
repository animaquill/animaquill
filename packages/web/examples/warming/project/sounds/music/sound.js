// scale, chords (4 for 8 bars, 4 for the next 8), busy, beat, bright
const MOODS = {
  平静: ["024579b", "05343425", 4, 0, 0.3],
  明亮: ["024579b", "04533045", 6, 1, 0.8],
  好奇: ["024679b", "01254152", 5, 0.6, 0.6],
  紧张: ["023578a", "05345603", 7, 1.3, 0.5],
};
const { max, min, round, random, PI } = Math;
const wave = (dull) =>
  Float32Array.from({ length: 32768 }, (_, i) =>
    [1, 2, 3, 4, 5, 6].reduce((sum, n) => sum + Math.sin((n * i * PI) / 16384) / n ** dull, 0),
  );
const RICH = wave(1.1),
  ROUND = wave(1.9),
  HISS = RICH.map(() => random() - 0.5);
aq.sound(({ duration, frames, sampleRate: rate, params }) => {
  const [scale, chords, busy, beat, bright] = MOODS[params.mood];
  const bars = max(2, round((duration * params.tempo) / 240)),
    bar = duration / bars,
    step = bar / 8;
  const [out, wet] = [1, 2].map(() => [1, 2].map(() => new Float32Array(frames)));
  const pitch = (degree, top) => {
    let note = 60 + "C D EF G A B".indexOf(params.key) + parseInt(scale[degree % 7], 12);
    while (note > top) note -= 12;
    return note;
  };
  const play = (bus, table, note, at, length, level, side, rise, fall) => {
    const from = round(at * rate),
      count = min(length * rate, frames - from);
    const speed = (2 ** ((note - 69) / 12) * 440 * 32768) / rate;
    for (let i = 0; i < count; i++) {
      const x = table[(i * speed) & 32767] * level * min(1, i / rise / rate, 4 - (4 * i) / count);
      level *= 1 - 1 / fall / rate;
      bus[0][from + i] += x * (1 - side);
      bus[1][from + i] += x * (1 + side);
    }
  };
  let figure,
    walk = 2;
  for (let n = 0; n < bars; n++) {
    const left = bars - 1 - n,
      root = [0, 4][left] ?? +chords[(n & 8) / 2 + (n % 4)];
    if (n % 8 < 1)
      figure = Array.from({ length: 16 }, (_, i) => {
        walk = max(0, min(4, walk + round(random() * 4 - 2)));
        return i % 8 && random() * 8 > busy ? 9 : walk;
      });
    for (let i = 0; i < 8; i++) {
      const at = n * bar + i * step,
        odd = i % 2,
        up = left ? figure[(n % 2) * 8 + i] : i;
      play(
        wet,
        RICH,
        (i < 6 ? pitch(root + i - odd, 69) : pitch(2, 81)) + odd / 12,
        n * bar,
        bar * 1.35,
        0.045,
        odd - 0.5,
        bar * 0.3,
        99,
      );
      if (up < 5) {
        const note = pitch(root + (up % 3) * 2, 74) + (up > 2 ? 24 : 12),
          level = 0.17 - odd * 0.05 + random() * 0.05;
        play(wet, ROUND, note, at, 1.8, level, 0.2, 0.003, 0.45);
        play(wet, RICH, note, at, 0.5, level * bright, 0.2, 0.002, 0.08);
      }
      if (left ? i % (beat > 1 ? 2 : 5) < 1 : !i)
        play(out, ROUND, pitch(root, 48), at, step * (left ? 3 : 8), 0.24, 0, 0.01, 0.7);
      if (!left || n < min(4, bars / 4)) continue;
      if (i % 4 < 1) play(out, ROUND, 33, at, 0.25, beat / 4, 0, 0.004, 0.07);
      play(out, HISS, -43, at, 0.1, beat * (0.05 + odd * 0.07), 0.3, 0.004, 0.03);
    }
  }
  [1423, 1693, 1951, 2237, 2539, 2833, 3121, 3469, 3 * step * rate, 4 * step * rate]
    .map(round)
    .forEach((size, i) => {
      const line = new Float32Array(size),
        [back, level] = i < 8 ? [0.82, 0.12] : [0.3, 0.3];
      for (let t = 0, soft = 0; t < frames; t++) {
        soft += (line[t % size] - soft) / 2;
        line[t % size] = wet[i % 2][t] + soft * back;
        out[i % 2][t] += soft * level;
      }
    });
  let power = 1e-9;
  out.forEach((side, c) => side.forEach((_, t) => (power += (side[t] += wet[c][t]) ** 2 / frames)));
  return out.map((side) =>
    side.map(
      (x, t) =>
        0.8 * Math.tanh(x / 4 / power ** 0.5) * min(1, t / 2e4, ((frames - t) / rate / bar) * 1.4),
    ),
  );
});
