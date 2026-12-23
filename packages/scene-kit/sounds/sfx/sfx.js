// Short sound effects, one for each clip: its parameter says which. All have the same peak.
const { sin, exp, min, max, abs, random, PI } = Math;

aq.sound(({ duration, frames, sampleRate: rate, params }) => {
  const out = [1, 2].map(() => new Float32Array(frames));
  let peak = 1e-9;

  /** Adds a sound from a moment on, with how it comes in and dies away. */
  const add = (at, length, level, side, rise, fall, sample) => {
    const from = Math.round(at * rate);
    const end = min(frames, from + length * rate);
    for (let i = from; i < end; i += 1) {
      const t = (i - from) / rate;
      const x = sample(t) * level * min(1, t / rise, 20 - (20 * t) / length) * exp(-t / fall);
      out[0][i] += x * (1 - side);
      out[1][i] += x * (1 + side);
      peak = max(peak, abs(out[0][i]), abs(out[1][i]));
    }
  };
  /** A tone that glides from one pitch to another. */
  const tone = (from, to = from, glide = 1) => {
    let phase = 0;
    return (t) => sin((phase += (2 * PI * (to + (from - to) * exp(-t / glide))) / rate));
  };
  /** Noise around a pitch that changes. */
  const air = (pitch) => {
    let low = 0;
    let band = 0;
    return (t) => {
      const f = 2 * sin((PI * pitch(t)) / rate);
      band += f * (random() - 0.5 - low - band / 2);
      return (low += f * band);
    };
  };
  const bell = (at, pitch, side, fall) =>
    [1, 0.3, 0.1].forEach((level, i) =>
      add(at, fall * 5, level, side, 0.002, fall / (i + 1), tone(pitch * [1, 2.76, 5.4][i])),
    );
  const key = (at, pitch, level) => {
    const tap = air(() => pitch);
    add(at, 0.03, level, 0, 0.001, 0.006, tap);
    add(at, 0.05, level / 3, 0, 0.001, 0.01, tone(pitch / 3));
  };
  const swell = (t) => sin(PI * min(1, t / 0.85)) ** 2;

  const kinds = {
    转场呼啸: () =>
      [-0.7, 0.7].forEach((side) => {
        const gust = air((t) => 200 + 2200 * swell(t));
        add(0.04 + side / 20, 0.85, 1, side, 0.05, 9, (t) => gust(t) * swell(t));
      }),
    弹出: () => add(0, 0.16, 1, 0, 0.003, 0.05, tone(260, 760, 0.03)),
    叮: () => bell(0, 1318, 0, 0.3),
    点击: () => key(0, 3000, 1),
    上升: () => {
      const wind = air((t) => 300 * 9 ** (t / 1.4));
      add(0, 1.4, 1, 0, 1.4, 9, (t) => t * wind(t));
    },
    落地: () => {
      add(0, 0.5, 1, 0, 0.003, 0.12, tone(220, 55, 0.035));
      const thud = air(() => 700);
      add(0, 0.1, 2, 0, 0.002, 0.03, thud);
    },
    闪光: () =>
      [0, 4, 7, 11, 14, 19].forEach((up, i) =>
        bell(i * 0.06, 1047 * 2 ** (up / 12), (i % 2) - 0.5, 0.2),
      ),
    // As long as its clip.
    打字: () => {
      for (let at = 0; at < duration - 0.05; at += 0.08 + random() * 0.08)
        key(at, 2000 + random() * 900, 0.6 + random() * 0.4);
    },
  };
  (kinds[params.kind] ?? kinds.弹出)();
  return out.map((side) => side.map((x, i) => ((x * 0.4) / peak) * min(1, (frames - i) / 240)));
});
