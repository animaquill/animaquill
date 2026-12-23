// 画这部片子的共同部分：颜色、山坡、小孩和狗、云、太阳。每个场景从这里引入。
// 坐标都按 1920×1080 写，画布再缩放到实际大小。
export const canvas = document.querySelector("canvas");
export const g = canvas.getContext("2d");
export const W = 1920,
  H = 1080,
  TAU = Math.PI * 2;
export const cl = (x) => Math.max(0, Math.min(1, x));
export const lin = (a, b, p) => a + (b - a) * p;
export const ease = (a, b, t) => {
  const p = cl((t - a) / (b - a));
  return p * p * (3 - 2 * p);
};
export const rnd = (i, k = 0) => {
  const v = Math.sin((i + 1) * 91.713 + k * 73.751) * 43758.5453;
  return v - Math.floor(v);
};
const rgb = (c) =>
  c[0] === "#"
    ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
    : c.match(/\d+/g).map(Number);
export function mix(a, b, p) {
  const x = rgb(a),
    y = rgb(b);
  return `rgb(${x.map((v, i) => Math.round(lin(v, y[i], p))).join(",")})`;
}
const shapeOf = (d) => new Path2D(d);
export function path(d, fill, stroke, w = 1) {
  const p = shapeOf(d);
  if (fill) {
    g.fillStyle = fill;
    g.fill(p);
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = w;
    g.stroke(p);
  }
}
export function oval(x, y, rx, ry, color, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, TAU);
  g.fillStyle = color;
  g.fill();
}
export const dot = (x, y, r, c) => oval(x, y, r, r, c);
export function line(x, y, X, Y, c, w) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(X, Y);
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}
export function alpha(a, f) {
  g.save();
  g.globalAlpha *= cl(a);
  f();
  g.restore();
}
export function gradient(a, b) {
  const p = g.createLinearGradient(0, 0, 0, H);
  p.addColorStop(0, a);
  p.addColorStop(1, b);
  g.fillStyle = p;
  g.fillRect(0, 0, W, H);
}
const paper = document.createElement("canvas");
paper.width = 440;
paper.height = 440;
const pg = paper.getContext("2d"),
  pixels = pg.createImageData(440, 440);
for (let i = 0; i < 440 * 440; i++) {
  const p = i * 4,
    val = rnd(i, 19) > 0.47 ? 255 : 30;
  pixels.data[p] = pixels.data[p + 1] = pixels.data[p + 2] = val;
  pixels.data[p + 3] = Math.round(rnd(i, 4) * 23);
}
pg.putImageData(pixels, 0, 0);

export const ink = "#183c48";
// 主要颜色。场景的参数里有同名颜色时用参数的，见 stage()。
export const pal = {
  sky: "#77bce9",
  cream: "#fff2c9",
  coral: "#e86e5e",
  grass: "#427968",
  blue: "#216bc8",
};
let { sky, cream, coral, grass } = pal;

export function cloud(x, y, s, t, c, op) {
  g.save();
  g.translate(x + t * 5, y);
  g.scale(s, s);
  alpha(op, () =>
    path(
      "M-153 26 C-158 4 -137 -12 -110 -11 C-98 -36 -70 -43 -45 -33 C-26 -66 36 -64 53 -23 C81 -29 110 -13 115 3 C155 2 172 31 153 43 C124 56 -112 55 -142 45 Q-155 40 -153 26Z",
      c,
    ),
  );
  g.restore();
}
function sprig(x, y, s, tilt, c, tip) {
  g.save();
  g.translate(x, y);
  g.rotate(tilt);
  g.scale(s, s);
  path("M0 0 Q-8 -27 -4 -59 M0 -4 Q8 -28 22 -40 M-2 -5 Q-14 -20 -28 -23", null, c, 3);
  if (tip) {
    oval(-7, -49, 6, 12, tip, -0.36);
    oval(23, -41, 5, 9, tip, 0.6);
  }
  g.restore();
}
function flower(x, y, s, color, t, i) {
  g.save();
  g.translate(x, y);
  g.rotate(0.11 * Math.sin(t * 1.5 + i));
  g.scale(s, s);
  path(
    "M0 0 Q-7 -30 0 -53 M-2 -18 Q-7 -35 -20 -33 Q-22 -22 -2 -17 M-1 -28 Q8 -42 19 -40 Q19 -30 -1 -27",
    "#6c9f76",
    "#396c62",
    2.5,
  );
  for (let j = 0; j < 5; j++) {
    const a = (j * TAU) / 5;
    oval(Math.cos(a) * 8, -55 + Math.sin(a) * 8, 7.4, 5, color, a);
  }
  dot(0, -55, 4.4, "#dfaa57");
  g.restore();
}
function child(t, late, look) {
  const X = 601,
    Y = 786;
  g.save();
  g.translate(X, Y);
  const jacket = mix(coral, "#bd5453", late * 0.45),
    skin = mix("#f3b58a", "#e5997e", late * 0.47);
  alpha(0.26, () => oval(12, 17, 118, 16, "#203f49"));
  path(
    "M-61 -17 Q-27 -40 30 -23 Q64 -36 86 -21 Q111 -7 104 7 Q88 23 55 17 L-25 18 Q-59 15 -61 -17Z",
    "#294953",
  );
  path("M70 -7 Q103 -6 114 2 Q123 11 111 19 L72 19 Q64 14 70 -7Z", "#efe3b3");
  path("M70 17 Q96 21 114 16", null, "#b29377", 3);
  path(
    "M-64 -80 Q-59 -112 -28 -125 L11 -124 Q35 -114 41 -76 L55 -47 Q50 -30 34 -36 L15 -58 L25 -9 Q-17 10 -58 -8 Q-71 -36 -64 -80 Z",
    jacket,
  );
  path("M-58 -78 Q-54 -41 -40 -20 M-38 -9 Q-2 -3 22 -13", null, "#7e484b", 3.5);
  path("M-64 -81 Q-75 -53 -64 -24 Q-60 -15 -52 -20 L-47 -28 Q-60 -50 -46 -74", jacket);
  path("M-65 -25 Q-70 -23 -65 -13 Q-58 -6 -51 -18 L-52 -24Z", skin);
  path(
    "M-47 -102 Q-36 -107 -27 -99 Q-14 -82 -27 -49 Q-31 -42 -37 -49 Q-29 -75 -37 -91Z",
    "#eaa767",
  );
  path("M-23 -137 L-23 -113 Q-6 -101 12 -118 L9 -144Z", skin);
  g.save();
  g.translate(-2, -155);
  g.rotate(-0.12 - 0.09 * look + 0.018 * Math.sin(t * 1.75));
  path(
    "M-44 -24 Q-24 -53 8 -42 Q31 -38 40 -20 L38 -11 L51 -2 Q52 4 41 6 L40 19 Q35 35 16 34 Q-12 32 -32 18Z",
    skin,
  );
  path(
    "M-51 -4 Q-58 -29 -39 -45 Q-25 -56 4 -52 Q29 -51 44 -32 Q42 -21 23 -22 Q20 -6 8 4 Q-4 4 -5 16 Q-24 32 -42 15Z",
    "#353e46",
  );
  path("M-42 -33 Q-26 -48 -6 -45 M-32 -30 Q-25 -35 -14 -36", null, "#606050", 3);
  oval(13, 6, 7, 9, skin, 0.22);
  path("M14 3 Q9 5 13 9", null, "#bc755e", 1.8);
  dot(37, -10, 2.9, "#203e49");
  g.restore();
  g.restore();
}
function dog(t, late) {
  g.save();
  g.translate(801, 804);
  const fur = mix(cream, "#e6a977", late * 0.48);
  alpha(0.24, () => oval(4, 12, 70, 11, "#203f49"));
  g.save();
  g.translate(-29, -14);
  g.rotate(0.13 * Math.sin(t * 5));
  path("M3 4 Q-34 13 -53 -8 Q-62 -19 -49 -17 Q-23 -7 -9 -19Z", fur);
  g.restore();
  path(
    "M-43 -7 Q-50 -34 -31 -46 Q-20 -59 -3 -49 Q6 -58 12 -73 Q25 -92 46 -85 Q57 -82 67 -68 L79 -64 Q82 -58 74 -52 L59 -52 Q56 -40 47 -34 L50 1 Q62 5 58 13 L35 14 Q26 9 29 -9 Q18 0 9 5 Q15 12 6 15 L-28 15 Q-44 11 -43 -7Z",
    fur,
  );
  path("M24 -84 Q36 -96 43 -82 Q43 -64 28 -55 Q11 -56 24 -84Z", "#a85f4f");
  path("M42 -37 L56 -43", null, coral, 6);
  dot(76, -63, 3.4, "#423e45");
  dot(59, -69, 2.6, "#423e45");
  g.restore();
}

// 镜头抬头看天时，近处的地面往下退这么多，远处的山退得少。
export const UP = 520;

// d 是傍晚的程度，0 是白天、1 是太阳落到山边。中间经过一段淡紫，不直接从蓝混到红。
export function skyAt(d, top, bottom) {
  const early = Math.min(1, d * 2),
    late = Math.max(0, d * 2 - 1);
  gradient(
    mix(mix(top ?? sky, "#a58cc0", early), mix(coral, "#dd8078", 0.3), late),
    mix(mix(bottom ?? "#dcf0e5", "#ffdcae", early), "#ffd39b", late),
  );
}

// white 是阳光显得多白：讲光的几个场景里天是暖色的，太阳要更亮。
export function sun(x, y, r, t, d = 0, white = 0) {
  alpha(0.24 + 0.5 * white, () =>
    dot(x, y, r * 1.31, mix(mix(cream, "#ffd36e", white), "#ffb879", d)),
  );
  if (d < 0.35)
    alpha((0.35 - d) * 2.4, () => {
      for (let i = 0; i < 12; i++) {
        const a = (i * TAU) / 12 + t * 0.06;
        line(
          x + Math.cos(a) * r * 1.52,
          y + Math.sin(a) * r * 1.52,
          x + Math.cos(a) * r * 1.72,
          y + Math.sin(a) * r * 1.72,
          mix(cream, "#ffc65a", white),
          6,
        );
      }
    });
  dot(x, y, r, mix(mix(cream, "#fffdf4", white), "#ffcf79", d));
}

export function clouds(t, d, down = 0) {
  const c = mix("#fff8dc", "#ffe4bb", d);
  g.save();
  g.translate(0, down * 0.12);
  cloud(1190 - 60 * d, 150, 0.6, t, c, 0.8);
  cloud(1135, 448, 1.02, t, c, 0.8);
  cloud(1730, 420, 0.82, t, c, 0.78);
  cloud(70 - 60 * d, 562, 0.6, t, c, 0.7);
  g.restore();
}

// 山坡。look 是小孩抬头的程度，down 是地面往下退了多少。
export function ground(t, d, look = 0, down = 0) {
  g.save();
  alpha(0.5, () => {
    g.translate(0, down * 0.5);
    for (let i = 0; i < 4; i++) {
      const x = 1120 + i * 85 + 17 * Math.sin(i * 2) + t * 9,
        y = 549 + i * 9;
      path(`M${x - 11} ${y} q6 -5 11 2 q6 -6 11 -2`, null, mix("#377a85", "#985c63", d), 2.4);
    }
  });
  g.save();
  g.translate(0, down * 0.56);
  path(
    "M0 624 C211 579 326 663 524 649 C743 639 817 549 1037 571 C1263 590 1328 684 1519 643 C1720 598 1797 593 1920 614 L1920 1080H0Z",
    mix("#a5c9a0", "#b98e8b", d),
  );
  g.restore();
  g.save();
  g.translate(0, down * 0.68);
  path(
    "M0 689 C167 643 239 711 402 734 C607 765 790 674 1035 686 C1235 701 1302 790 1504 753 C1661 726 1767 658 1920 706V1080H0Z",
    mix("#77a98a", "#8b777d", d),
  );
  g.restore();
  g.translate(0, down);
  path(
    "M0 760 C282 669 385 755 550 780 C690 799 835 788 1009 837 C1260 919 1450 890 1625 819 Q1746 769 1920 797V1080H0Z",
    mix(grass, "#625969", d),
  );
  path(
    "M0 909 C231 843 355 852 534 906 S907 1018 1169 980 C1448 935 1649 932 1920 881V1080H0Z",
    mix("#396e64", "#514e61", d),
  );
  path(
    "M0 839 C205 774 345 790 496 828 M902 868 Q1250 970 1507 897 M1363 987 Q1660 951 1873 925",
    null,
    mix("#62967c", "#877480", d),
    3,
  );
  for (let i = 0; i < 110; i++) {
    const x = rnd(i, 3) * W,
      y = 822 + rnd(i, 5) * 252;
    if (x > 355 && x < 1550 && y > 945) continue;
    const s = 0.22 + rnd(i, 8) * 0.44;
    alpha(0.51, () =>
      sprig(
        x,
        y,
        s,
        Math.sin(t * 1.9 + i) * 0.16,
        mix("#a2bd8d", "#b79b95", d),
        i % 7 === 0 ? mix(cream, "#ffd38d", d) : null,
      ),
    );
  }
  for (let i = 0; i < 22; i++) {
    const x = i < 12 ? 24 + rnd(i, 6) * 286 : 1510 + rnd(i, 6) * 394;
    const y = 903 + rnd(i, 12) * 198;
    flower(x, y, 0.46 + rnd(i, 2) * 0.59, [cream, coral, "#f0bd6d"][i % 3], t, i);
  }
  for (let i = 0; i < 12; i++) {
    const x = i % 2 ? 35 + i * 22 : 1670 + i * 21;
    sprig(
      x,
      1076 + rnd(i, 2) * 23,
      0.8 + rnd(i, 5) * 0.96,
      Math.sin(t * 1.36 + i) * 0.14 + (i % 2 ? 0.13 : -0.14),
      mix("#99b685", "#9c8286", d),
      i % 3 === 0 ? cream : null,
    );
  }

  child(t, d, look);
  dog(t, d);
  g.restore();
}

export function stage(draw, colors = Object.keys(pal)) {
  aq.frame((t) => {
    const r = Math.min(1.5, aq.view.pixelRatio || 1);
    const cw = Math.round(aq.view.width * r),
      ch = Math.round(aq.view.height * r);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    g.setTransform(cw / W, 0, 0, ch / H, 0, 0);
    g.globalAlpha = 1;
    g.lineCap = g.lineJoin = "round";
    for (const id of colors) pal[id] = aq.param(id, t);
    ({ sky, cream, coral, grass } = pal);
    draw(t);
    // 纸的纹理。
    g.fillStyle = g.createPattern(paper, "repeat");
    alpha(0.69, () => g.fillRect(0, 0, W, H));
  });
}
