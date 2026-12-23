const PI = Math.PI;
aq.sound(({ duration, frames, sampleRate: r }) => {
  const L = new Float32Array(frames),
    R = new Float32Array(frames),
    beat = duration / 64;
  function note(at, midi, len, v, pan, kind) {
    const hz = 440 * 2 ** ((midi - 69) / 12),
      start = Math.round(at * r),
      N = Math.min(frames - start, Math.round(len * r));
    for (let i = 0; i < N; i++) {
      const t = i / r,
        a = t * hz * 2 * PI,
        env = Math.min(1, t * (kind === 2 ? 22 : 140), (N - i) / (r * 0.075));
      const tone =
        kind === 0
          ? Math.sin(a) * Math.exp(-t * 6) +
            0.25 * Math.sin(a * 2.002) * Math.exp(-t * 14) +
            0.15 * Math.sin(a * 3.98) * Math.exp(-t * 32)
          : kind === 1
            ? (Math.sin(a) + 0.21 * Math.sin(2 * a)) * Math.exp(-t * 4.6)
            : (0.75 * Math.sin(a) + 0.18 * Math.sin(a * 2 + 0.22 * Math.sin(2 * PI * 4 * t))) *
              Math.exp(-t * 2.3);
      const s = v * tone * env;
      L[start + i] += s * (1 - pan);
      R[start + i] += s * (1 + pan);
    }
  }
  const chords = [
    [48, 55, 64, 67],
    [50, 57, 65, 69],
    [47, 55, 62, 67],
    [48, 55, 64, 72],
    [45, 52, 60, 67],
    [53, 60, 64, 69],
    [50, 57, 65, 69],
    [43, 55, 62, 67],
    [48, 55, 64, 67],
    [52, 59, 67, 71],
    [53, 60, 65, 69],
    [43, 55, 65, 71],
    [45, 52, 60, 64],
    [53, 60, 64, 69],
    [43, 55, 62, 71],
    [48, 55, 64, 72],
  ];
  const tune = [
    [72, 76, 79, -1, 81, 79, -1, 76],
    [74, -1, 77, 81, 84, -1, 81, -1],
    [79, 74, -1, 76, 79, -1, 83, 81],
    [79, -1, 76, -1, 72, -1, -1, -1],
    [76, -1, 81, 84, 83, 81, -1, 79],
    [77, 81, -1, 84, 86, -1, 84, 81],
    [77, 74, -1, 77, 81, -1, 84, -1],
    [83, -1, 81, 79, 74, -1, -1, -1],
    [84, 79, 76, -1, 79, 84, -1, 86],
    [83, 79, 76, 74, -1, 76, 79, -1],
    [81, -1, 84, 81, 77, -1, 79, 81],
    [83, 79, 77, -1, 74, -1, 71, -1],
    [72, -1, -1, 76, 79, -1, 81, -1],
    [77, -1, 76, -1, 72, -1, 69, -1],
    [71, -1, 74, -1, 79, -1, 77, -1],
    [76, -1, 74, -1, 72, -1, -1, -1],
  ];
  for (let b = 0; b < 16; b++) {
    const at = b * 4 * beat,
      c = chords[b],
      quiet = b >= 12 ? 0.78 : 1;
    note(at, c[0], beat * 2.5, 0.16 * quiet, -0.03, 1);
    if (b < 15) note(at + beat * 2, c[1] - 12, beat * 1.5, 0.106 * quiet, -0.09, 1);
    for (let j = 0; j < 4; j++)
      note(at + (j * 0.68 + 0.19) * beat, c[j], beat * 2.1, 0.049 * quiet, j % 2 ? 0.39 : -0.35, 2);
    for (let j = 0; j < 8; j++)
      if (tune[b][j] > 0) {
        const time = at + j * 0.5 * beat + (j % 2 ? 0.018 : 0);
        note(time, tune[b][j], beat * 1.4, (j % 2 ? 0.087 : 0.125) * quiet, 0.13, 0);
        note(time + 0.129, tune[b][j], 0.45, 0.019 * quiet, -0.54, 0);
      }
    if (b > 1 && b < 12) {
      note(at + beat, 84, 0.06, 0.029, -0.55, 0);
      note(at + 3 * beat, 86, 0.06, 0.024, 0.41, 0);
    }
  }
  for (let i = 0; i < frames; i++) {
    const env = Math.min(1, i / r / 0.15, (frames - i) / r / 0.89);
    L[i] = Math.tanh(L[i] * 1.64) * env;
    R[i] = Math.tanh(R[i] * 1.64) * env;
  }
  return [L, R];
});
