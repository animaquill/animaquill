aq.sound(({ frames, sampleRate: r, params }) => {
  const L = new Float32Array(frames),
    R = new Float32Array(frames),
    pi = Math.PI;
  let seed = 42;
  const rnd = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function ch(at, hz, l, v, p, gl = 1) {
    let a = 0;
    for (let i = Math.round(at * r), s = i; i < Math.min(frames, s + l * r); i++) {
      const t = (i - s) / r;
      a += (hz * (1 + (gl - 1) * Math.exp(-t * 35)) * 2 * pi) / r;
      const q =
        v *
        (Math.sin(a) + 0.16 * Math.sin(a * 2.74)) *
        Math.min(1, t * 170, (l - t) * 35) *
        Math.exp(-t / (l * 0.28));
      L[i] += q * (1 - p);
      R[i] += q * (1 + p);
    }
  }
  function breeze(at, l, v, fall) {
    let lo = 0,
      high = 0;
    for (let i = Math.round(at * r), s = i; i < Math.min(frames, s + l * r); i++) {
      const t = (i - s) / r,
        k = t / l;
      const x = rnd() - 0.5;
      lo += (x - lo) * (0.087 + 0.11 * k);
      high += (lo - high) * 0.028;
      const q = (lo - high) * Math.sin(k * pi) ** 2 * v;
      L[i] += q * (0.79 + fall * k);
      R[i] += q * (0.95 - fall * k);
    }
  }
  switch (params.kind) {
    case "折光":
      breeze(0, 0.9, 0.6, 0.45);
      [660, 784, 880, 988, 1175].forEach((h, i) =>
        ch(0.22 + i * 0.081, h, 0.44, 0.11, i * 0.17 - 0.33),
      );
      break;
    case "散开":
      for (let i = 0; i < 17; i++)
        ch(
          0.07 + i * 0.064 + rnd() * 0.065,
          390 + rnd() * 720,
          0.14,
          0.056 + rnd() * 0.057,
          rnd() * 1.32 - 0.66,
          0.61,
        );
      break;
    case "特写":
      ch(0.05, 988, 0.71, 0.22, -0.09);
      ch(0.19, 1480, 0.76, 0.124, 0.29);
      break;
    case "汇入眼睛":
      breeze(0, 0.9, 0.43, -0.21);
      [660, 880, 990].forEach((h, i) => ch(0.26 + i * 0.16, h, 0.51, 0.115, 0.4 - i * 0.32));
      break;
    case "日落":
      breeze(0.01, 1.55, 0.39, -0.18);
      [523, 440, 392].forEach((h, i) => ch(0.35 + i * 0.21, h, 0.77, 0.074, 0.3 - i * 0.24));
      break;
  }
  return [L, R];
});
