// 从她的窗户飞到他的岗亭：她住的楼、夜里的地图、两座城的灯。前后分两段，journey 把它们接起来：
// 先从她的窗户往外退，退到看见整面楼（facade、pullOut）；楼化成从天上看的地图，一路飞到他的岗亭顶上（mapRoute）。
// 地图上的单位都是米，她家在 0, 0。灯和房子的位置都由固定的种子算出来，每次打开都一样。
import { easeIn, fillBg, filtered, glow, H, hash, smearV, vgrad, W, zoomBlur } from "./draw.js";
import { snow } from "./her-bedroom.js";
import { clamp, phase } from "./math.js";
import { EV } from "./timing.js";

/** 她的窗户在楼面上的中心 */
const HER_WINDOW = [540, 760];

/** 窗户里的画面缩到这么小 */
const WINDOW_SCALE = 0.11;

/** 雪夜里她住的那面楼：贴瓷砖的老楼、积雪的窗台、空调外机、防盗窗，几家亮着灯。inside 画她窗户里看见的东西，按整张
 * 画面画，会缩进窗户里；deco 是她窗户的框、窗帘和彩灯出来了多少。 */
function facade(c, abs, inside, deco = 1) {
  // 每扇窗户的宽高，隔多远一列、一层
  const ww = W * WINDOW_SCALE,
    wh = H * WINDOW_SCALE;
  const COLUMN = 190,
    FLOOR = 290;
  const ROOF = HER_WINDOW[1] - 4 * FLOOR - wh / 2 - 150;
  // 楼顶上面的天和星星
  fillBg(
    c,
    vgrad(c, ROOF - 1500, ROOF, [
      [0, "#05071a"],
      [1, "#141a3a"],
    ]),
  );
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(255,255,255,${(0.3 + 0.5 * hash(i * 7.7)).toFixed(2)})`;
    c.fillRect(-300 + hash(i * 3.1) * (W + 600), ROOF - 1500 + hash(i * 5.9) * 1400, 3, 3);
  }
  // 墙，瓷砖被楼下的路灯照得微微亮
  c.fillStyle = vgrad(c, ROOF, HER_WINDOW[1] + 5 * FLOOR, [
    [0, "#1d2036"],
    [1, "#2c2c40"],
  ]);
  c.fillRect(-400, ROOF, W + 800, 3000);
  c.strokeStyle = "rgba(0,0,0,0.12)";
  c.lineWidth = 2;
  for (let y = ROOF + 40; y < HER_WINDOW[1] + 5 * FLOOR; y += 40) {
    c.beginPath();
    c.moveTo(-400, y);
    c.lineTo(W + 400, y);
    c.stroke();
  }
  // 两列窗户之间的墙垛
  for (let gx = -4; gx <= 4; gx += 2) {
    const x = HER_WINDOW[0] + (gx + 0.5) * COLUMN - 14;
    c.fillStyle = "#24263b";
    c.fillRect(x, ROOF, 28, 3000);
  }
  // 每层的楼板，上面一道雪
  for (let gy = -4; gy <= 5; gy++) {
    const y = HER_WINDOW[1] + gy * FLOOR + wh / 2 + 34;
    c.fillStyle = "#34364e";
    c.fillRect(-400, y, W + 800, 16);
    c.fillStyle = "rgba(235,240,255,0.8)";
    c.fillRect(-400, y - 5, W + 800, 6);
  }
  for (let gx = -3; gx <= 3; gx++)
    for (let gy = -4; gy <= 4; gy++) {
      if (gx === 0 && gy === 0) continue;
      const x = HER_WINDOW[0] + gx * COLUMN - ww / 2,
        y = HER_WINDOW[1] + gy * FLOOR - wh / 2;
      const r = hash(gx * 7.1 + gy * 3.3);
      const kind = r > 0.8 ? "warm" : r > 0.74 ? "tv" : "dark";
      if (kind === "warm") {
        c.fillStyle = vgrad(c, y, y + wh, [
          [0, "#ffd79a"],
          [1, "#f0a860"],
        ]);
        c.fillRect(x, y, ww, wh);
        // 拉了一半的窗帘
        c.fillStyle = hash(r * 91) > 0.5 ? "rgba(214,120,96,0.85)" : "rgba(230,200,150,0.85)";
        c.fillRect(x, y, ww * 0.28, wh);
        c.fillRect(x + ww * 0.78, y, ww * 0.22, wh);
      } else if (kind === "tv") {
        // 关着灯看电视的一家：换画面时光跳一下
        const fl =
          0.45 + 0.55 * hash(Math.floor(abs * 6 + hash(gx * 5.3 + gy) * 6) + gx * 31 + gy * 17);
        c.fillStyle = `rgb(${Math.round(60 + 40 * fl)},${Math.round(90 + 50 * fl)},${Math.round(170 + 60 * fl)})`;
        c.fillRect(x, y, ww, wh);
      } else {
        c.fillStyle = "#0e1228";
        c.fillRect(x, y, ww, wh);
        // 暗着的玻璃上，一道月光
        c.fillStyle = "rgba(140,160,230,0.12)";
        c.beginPath();
        c.moveTo(x + ww * 0.15, y + wh);
        c.lineTo(x + ww * 0.45, y + wh);
        c.lineTo(x + ww * 0.85, y);
        c.lineTo(x + ww * 0.55, y);
        c.closePath();
        c.fill();
      }
      // 铝合金窗框和中间那一竖
      c.strokeStyle = "#8a90a6";
      c.lineWidth = 4;
      c.strokeRect(x, y, ww, wh);
      c.beginPath();
      c.moveTo(x + ww / 2, y);
      c.lineTo(x + ww / 2, y + wh);
      c.stroke();
      if (kind === "warm") glow(c, x + ww / 2, y + wh / 2, 170, "rgba(255,190,110,0.22)");
      // 有几家装了防盗窗
      if (hash(r * 37) > 0.78) {
        c.strokeStyle = "#565c70";
        c.lineWidth = 3;
        for (let k = 0; k <= 6; k++) {
          c.beginPath();
          c.moveTo(x - 10 + (k * (ww + 20)) / 6, y - 12);
          c.lineTo(x - 10 + (k * (ww + 20)) / 6, y + wh + 12);
          c.stroke();
        }
        c.strokeRect(x - 10, y - 12, ww + 20, wh + 24);
        c.fillStyle = "rgba(235,240,255,0.85)";
        c.fillRect(x - 14, y - 18, ww + 28, 7);
      }
      // 窗台上的雪
      c.fillStyle = "#3a3d55";
      c.fillRect(x - 8, y + wh, ww + 16, 10);
      c.fillStyle = "rgba(240,244,255,0.9)";
      c.beginPath();
      c.ellipse(x + ww / 2, y + wh - 1, ww / 2 + 8, 6, 0, Math.PI, 0);
      c.fill();
      // 空调外机，盖着雪
      if (hash(r * 53) > 0.45) {
        const ax = x + ww + 14,
          ay = y + wh - 70;
        c.fillStyle = "#c9ccd6";
        c.fillRect(ax, ay, 46, 54);
        c.strokeStyle = "#5b6072";
        c.lineWidth = 2;
        c.strokeRect(ax, ay, 46, 54);
        c.beginPath();
        c.arc(ax + 23, ay + 27, 16, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = "rgba(245,248,255,0.95)";
        c.fillRect(ax - 2, ay - 6, 50, 7);
      }
    }
  // 她的窗户
  const x = HER_WINDOW[0] - ww / 2,
    y = HER_WINDOW[1] - wh / 2;
  c.save();
  c.beginPath();
  c.rect(x, y, ww, wh);
  c.clip();
  c.translate(x, y);
  c.scale(WINDOW_SCALE, WINDOW_SCALE);
  inside(c);
  c.restore();
  // 窗框、窗帘、一串彩灯、窗台：一开始窗户就是整个画面，往后退了它们才出来
  c.save();
  c.globalAlpha = deco;
  c.strokeStyle = "#8a90a6";
  c.lineWidth = 4;
  c.strokeRect(x, y, ww, wh);
  c.fillStyle = "rgba(240,170,195,0.9)";
  c.beginPath();
  c.moveTo(x - 2, y);
  c.quadraticCurveTo(x + 18, y + wh * 0.5, x - 2, y + wh);
  c.fill();
  c.beginPath();
  c.moveTo(x + ww + 2, y);
  c.quadraticCurveTo(x + ww - 18, y + wh * 0.5, x + ww + 2, y + wh);
  c.fill();
  for (let k = 0; k < 7; k++) {
    const bx = x + 8 + (k * (ww - 16)) / 6,
      by = y + 8 + Math.sin(k * 1.4) * 3;
    glow(c, bx, by, 14, k % 3 === 0 ? "rgba(255,170,200,0.9)" : "rgba(255,220,150,0.9)");
  }
  c.fillStyle = "#3a3d55";
  c.fillRect(x - 8, y + wh, ww + 16, 10);
  c.fillStyle = "rgba(240,244,255,0.9)";
  c.beginPath();
  c.ellipse(x + ww / 2, y + wh - 1, ww / 2 + 8, 6, 0, Math.PI, 0);
  c.fill();
  glow(c, HER_WINDOW[0], HER_WINDOW[1], 260, "rgba(150,180,255,0.3)");
  c.restore();
  // 楼顶：女儿墙、水箱、天线
  c.fillStyle = "#16182a";
  c.fillRect(-400, ROOF - 40, W + 800, 40);
  c.fillStyle = "rgba(240,244,255,0.9)";
  c.fillRect(-400, ROOF - 50, W + 800, 12);
  c.fillStyle = "#16182a";
  c.fillRect(170, ROOF - 210, 150, 170);
  c.fillStyle = "rgba(240,244,255,0.85)";
  c.fillRect(162, ROOF - 220, 166, 14);
  c.strokeStyle = "#16182a";
  c.lineWidth = 6;
  c.beginPath();
  c.moveTo(820, ROOF - 40);
  c.lineTo(820, ROOF - 330);
  c.moveTo(770, ROOF - 280);
  c.lineTo(870, ROOF - 280);
  c.moveTo(785, ROOF - 230);
  c.lineTo(855, ROOF - 230);
  c.stroke();
}

/** 从她的窗户里退出来，t0 到 t1 越退越快 */
function pullOut(c, abs, t0, t1, inside) {
  const e = easeIn(phase(abs, t0, t1));
  const Z = Math.pow(1 / WINDOW_SCALE, 1 - e);
  const sx = 540,
    sy = 960 + (HER_WINDOW[1] - 960) * e;
  zoomBlur(
    c,
    (k) => {
      k.save();
      k.translate(sx, sy);
      k.scale(Z, Z);
      k.translate(-HER_WINDOW[0], -HER_WINDOW[1]);
      facade(k, abs, inside, clamp(e * 4));
      k.restore();
    },
    sx,
    sy,
    0.22 * e * e,
    "pull",
  );
  // 窗户远了，镜头前面的雪才出来
  snow(c, abs, { n: 120, seed: 61, speed: 180, size: 4.5, alpha: 0.85 * e, drift: 20 });
}

// ---------------------------------------------------------------- 飞过地图

/** 她家的楼 */
const HOME = [0, 0];

/** 他的岗亭，离她家九十公里 */
const HIS_BOOTH = [38000, -82000];

/** 离她家、离岗亭这么远（米）以内的街道是一条一条画的，两座城的灯光不画到里面来 */
const NEARBY = 760;

/** 从她家去岗亭是哪个方向 */
const HEADING = Math.atan2(HIS_BOOTH[1] - HOME[1], HIS_BOOTH[0] - HOME[0]);

/** 地图转这么多，他的岗亭就在画面正上方 */
const FACING_BOOTH = -Math.PI / 2 - HEADING;

/** 画面横着看得见多少米地面：起飞时是她家那条街，落下时只剩岗亭和厂门 */
const SEEN_FIRST = 300,
  SEEN_LAST = 44;

/** 起步和停下都很柔的 0 到 1 */
const smoother = (u) => {
  const v = clamp(u);
  return v * v * v * (v * (v * 6 - 15) + 10);
};

/** 从她家到岗亭的飞法：先升高、再平飞、再落下，看着最稳的那条路线（van Wijk 和 Nuij 的公式）。
 * 走了 t（0 到 1）时返回 [地图上的 x, y, 画面横着看得见多少米]。 */
const flightPath = (() => {
  const R = Math.SQRT2;
  const [ux0, uy0] = HOME,
    [ux1, uy1] = HIS_BOOTH;
  const dx = ux1 - ux0,
    dy = uy1 - uy0,
    d1 = Math.hypot(dx, dy);
  const b0 =
      (SEEN_LAST * SEEN_LAST - SEEN_FIRST * SEEN_FIRST + 4 * d1 * d1) / (2 * SEEN_FIRST * 2 * d1),
    b1 = (SEEN_LAST * SEEN_LAST - SEEN_FIRST * SEEN_FIRST - 4 * d1 * d1) / (2 * SEEN_LAST * 2 * d1);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0),
    r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
  const S = (r1 - r0) / R;
  return (t) => {
    const s = clamp(t) * S;
    const u = (SEEN_FIRST / (2 * d1)) * (Math.cosh(r0) * Math.tanh(R * s + r0) - Math.sinh(r0));
    return [ux0 + u * dx, uy0 + u * dy, (SEEN_FIRST * Math.cosh(r0)) / Math.cosh(R * s + r0)];
  };
})();

/** 这一刻从天上看：画面中心在地图的 x, y，横着看得见 w 米，地图转了 yaw */
function mapView(abs) {
  // 接过来时已经在动，快到时慢下来
  const u = phase(abs, EV.fly, EV.crash);
  const [x, y, w] = flightPath(0.3 * u + 0.7 * smoother(u));
  return { x, y, w, yaw: FACING_BOOTH + 0.35 * (1 - smoother(phase(abs, EV.fly, EV.fly + 0.7))) };
}

/** 这一刻飞得多快，画面就糊多少：zoom 是升降时往中心糊，pan 是平飞时顺着路糊 */
function routeBlur(abs) {
  const d = 0.008;
  const a = mapView(abs - d),
    b = mapView(abs + d);
  const zoom = Math.abs(Math.log(b.w / a.w)) / (2 * d);
  const pan = (Math.hypot(b.x - a.x, b.y - a.y) / (2 * d)) * (W / mapView(abs).w);
  return { zoom: Math.min(0.022, zoom * 0.0035), pan: Math.min(14, pan / 200) };
}

/** 她在的城：中心、半径（米）、街道朝哪边斜 */
const HER_CITY = { x: 2200, y: 2600, r: 15000, rot: 0.32 };

/** 他在的城，比她的小 */
const HIS_CITY = { x: HIS_BOOTH[0] - 2600, y: HIS_BOOTH[1] - 2000, r: 7000, rot: -0.2 };

/** 灯的颜色：路灯的橙、窗户的暖白、冷白 */
const LAMP_COLORS = ["255,168,88", "255,214,160", "232,240,255"];

/** 地图上的东西算好以后放在这里 */
let mapReady = null;

/** 一座城从天上看的灯，加进 dots：从中心出去的大路和三圈环路是橙的，中间一格一格的小区是白的，越往外越稀。
 * patches 是有多少个小区。返回画一个小区的函数，城外的街区也用它。 */
function townLights(city, seed, dots, patches) {
  const random = (i) => hash(seed * 17.3 + i * 1.731);
  const at = (d, a) => [city.x + Math.cos(a) * d, city.y + Math.sin(a) * d];
  for (let a = 0; a < 10; a++) {
    const ang = (a / 10) * Math.PI * 2 + (random(a) - 0.5) * 0.5;
    for (let t = 0.03; t < 1.15; t += 0.005) {
      const p = at(t * city.r, ang + 0.12 * Math.sin(t * 5 + a));
      if (random(a * 1000 + t * 900) > 0.15)
        dots.push({ x: p[0], y: p[1], s: 10, c: 0, b: 1 - 0.4 * t });
    }
  }
  for (const ring of [0.2, 0.42, 0.68]) {
    const n = Math.round(Math.PI * 2 * ring * 200);
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * Math.PI * 2;
      const p = at(ring * city.r * (1 + 0.04 * Math.sin(th * 5 + seed)), th);
      if (random(ring * 5000 + i) > 0.15)
        dots.push({ x: p[0], y: p[1], s: 10, c: 0, b: 0.95 - 0.3 * ring });
    }
  }
  const patch = (px, py, size, gap, rot, k0, bright) => {
    const cr = Math.cos(rot),
      sr = Math.sin(rot);
    const n = Math.round(size / gap);
    for (let i = -n; i <= n; i++)
      for (let dir = 0; dir < 2; dir++)
        for (let j = -n * 2; j <= n * 2; j++) {
          if (hash(k0 + i * 31.7 + j * 3.3 + dir * 77) < 0.25) continue;
          const u = i * gap,
            v = (j * gap) / 2;
          if (Math.hypot(u, v) > size) continue;
          const [lx, ly] = dir ? [v, u] : [u, v];
          const x = px + lx * cr - ly * sr,
            y = py + lx * sr + ly * cr;
          const fall = 1 - Math.hypot(x - city.x, y - city.y) / (city.r * 1.15);
          if (fall <= 0) continue;
          dots.push({
            x,
            y,
            s: 6,
            c: hash(k0 + i * 5.1 + j * 7.9) > 0.55 ? 2 : 1,
            b: bright * (0.5 + 0.5 * fall) * (1 - 0.45 * (Math.hypot(u, v) / size)),
          });
        }
  };
  for (let i = 0; i < patches; i++) {
    const d = city.r * Math.pow(random(100 + i), 0.7) * 0.95,
      a = random(200 + i) * Math.PI * 2;
    const [px, py] = at(d, a);
    const size = city.r * (0.025 + 0.045 * random(300 + i));
    patch(
      px,
      py,
      size,
      size / 3,
      city.rot + (random(400 + i) - 0.5) * 0.6,
      seed * 1000 + i * 50,
      0.8,
    );
  }
  for (let i = 0; i < 700; i++) {
    const d = city.r * 0.15 * Math.sqrt(random(600 + i)),
      a = random(700 + i) * Math.PI * 2;
    const [x, y] = at(d, a);
    dots.push({ x, y, s: 10, c: random(800 + i) > 0.5 ? 1 : 2, b: 1 });
  }
  for (let i = 0; i < 1100; i++) {
    const d = city.r * Math.pow(random(900 + i), 0.6) * 1.15,
      a = random(1900 + i) * Math.PI * 2;
    const [x, y] = at(d, a);
    dots.push({
      x,
      y,
      s: 6,
      c: random(2900 + i) > 0.4 ? 1 : 0,
      b: 0.4 + 0.45 * (1 - d / (city.r * 1.15)),
    });
  }
  return patch;
}

/** 地图上的所有东西，第一次用时算好，后面都用这一份 */
function wholeMap() {
  if (mapReady) return mapReady;
  const all = [];
  const patchA = townLights(HER_CITY, 1, all, 170);
  const patchB = townLights(HIS_CITY, 2, all, 90);
  // 两头街区的外面再铺一圈小区，升起和落下时四周都是城
  for (const [patch, [cx, cy], n, far, rot, k0] of [
    [patchA, HOME, 52, 3200, HER_CITY.rot, 95000],
    [patchB, HIS_BOOTH, 48, 2400, HIS_CITY.rot, 96000],
  ])
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 * 1.618 + hash(k0 + i) * 0.6,
        d = NEARBY * 0.9 + hash(k0 + i * 3.7) * (far - NEARBY * 0.9);
      const size = 260 + hash(k0 + i * 5.3) * 340;
      patch(
        cx + Math.cos(a) * d,
        cy + Math.sin(a) * d,
        size,
        size / 3,
        rot + (hash(k0 + i * 7.1) - 0.5) * 0.4,
        k0 + i * 40,
        0.85,
      );
    }
  // 每盏灯：x, y 在哪里，s 有多大（米），c 是 LAMP_COLORS 里第几种颜色，b 多亮；pool 的低处看是一圈光
  const dots = all.filter(
    (d) =>
      Math.hypot(d.x - HOME[0], d.y - HOME[1]) > NEARBY &&
      Math.hypot(d.x - HIS_BOOTH[0], d.y - HIS_BOOTH[1]) > NEARBY,
  );
  const locals = [homeStreets(), gateStreets()];
  // 两头街区的路灯，沿着街左一盏右一盏
  for (const area of locals) {
    const cr = Math.cos(area.rot),
      sr = Math.sin(area.rot);
    for (const [[u0, v0], [u1, v1]] of area.streets) {
      const len = Math.hypot(u1 - u0, v1 - v0);
      const nu = -(v1 - v0) / len,
        nv = (u1 - u0) / len;
      for (let d = 10, i = 0; d < len; d += 34, i++) {
        const side = i % 2 ? 6.5 : -6.5;
        const u = u0 + ((u1 - u0) * d) / len + nu * side,
          v = v0 + ((v1 - v0) * d) / len + nv * side;
        const away = Math.hypot(u, v);
        if (away > NEARBY - 120) continue;
        // 越靠边越暗，和外面城里的灯接上
        dots.push({
          x: area.at[0] + u * cr - v * sr,
          y: area.at[1] + u * sr + v * cr,
          s: 15,
          c: hash(u * 0.37 + v * 0.71) > 0.85 ? 2 : 1,
          b: 1 - 0.45 * clamp((away - 380) / 260),
          pool: true,
        });
      }
    }
  }
  const len = Math.hypot(HIS_BOOTH[0] - HOME[0], HIS_BOOTH[1] - HOME[1]);
  const ux = (HIS_BOOTH[0] - HOME[0]) / len,
    uy = (HIS_BOOTH[1] - HOME[1]) / len;
  const at = (t, off) => [HOME[0] + ux * len * t - uy * off, HOME[1] + uy * len * t + ux * off];
  const road = Array.from({ length: 161 }, (_, i) => {
    const t = i / 160;
    return at(t, 4600 * Math.sin(Math.PI * t * 2.6) * Math.sin(Math.PI * t));
  });
  const river = Array.from({ length: 81 }, (_, i) => {
    const s = i / 80 - 0.5;
    return at(0.5 + 0.05 * Math.sin(s * 9) + 0.015 * Math.sin(s * 31), s * 110000);
  });
  const villages = [0.2, 0.29, 0.38, 0.47, 0.58, 0.67, 0.76, 0.33, 0.43, 0.62, 0.8, 0.25, 0.55].map(
    (t, i) => {
      const off =
        i < 7
          ? 4600 * Math.sin(Math.PI * t * 2.6) * Math.sin(Math.PI * t) +
            (hash(i * 3.3) - 0.5) * 2400
          : (hash(i * 5.1) > 0.5 ? 1 : -1) * (8000 + hash(i * 2.7) * 14000);
      const [x, y] = at(t, off);
      return { x, y, r: 600 + hash(i * 7.9) * 900, n: 18 + Math.floor(hash(i * 4.4) * 22) };
    },
  );
  // 飞得最高时脚下的几缕薄云，躲开两座城
  const clouds = [];
  for (let i = 0; clouds.length < 12 && i < 200; i++) {
    const [x, y] = at(0.12 + hash(i * 1.37) * 0.76, (hash(i * 2.91) - 0.5) * 70000);
    if (
      Math.hypot(x - HER_CITY.x, y - HER_CITY.y) < 16000 ||
      Math.hypot(x - HIS_CITY.x, y - HIS_CITY.y) < 10000
    )
      continue;
    clouds.push({
      x,
      y,
      rx: 5000 + hash(i * 3.71) * 7000,
      ry: 700 + hash(i * 6.1) * 900,
      a: 0.035 + hash(i * 5.17) * 0.05,
      rot: HEADING + (hash(i * 8.3) - 0.5) * 0.5,
    });
  }
  mapReady = { dots, road, river, villages, clouds, locals };
  return mapReady;
}

/** 她家附近：她的楼在中间，每 90 米一条街，一格里两三栋楼，有的是小公园。u、v 是离她家多少米，跟着城的街道斜过来 */
function homeStreets() {
  const streets = [];
  const edge = 560;
  for (let i = -6; i <= 6; i++) {
    const u = i * 90 + 45;
    if (Math.abs(u) < edge)
      streets.push([
        [u, -edge],
        [u, edge],
      ]);
  }
  for (let j = -6; j <= 6; j++) {
    const v = j * 90 + 45;
    if (Math.abs(v) < edge)
      streets.push([
        [-edge, v],
        [edge, v],
      ]);
  }
  // 屋顶：中心 u, v，宽 w 长 h，t 是深浅，ridge 是尖顶；树：[u, v, 半径]
  const roofs = [],
    trees = [];
  for (let i = -6; i <= 5; i++)
    for (let j = -6; j <= 5; j++) {
      const cu = i * 90,
        cv = j * 90;
      if (Math.hypot(cu, cv) > edge - 40) continue;
      if (i === 0 && j === 0) {
        roofs.push({ u: 0, v: 0, w: 26, h: 72, t: 1 });
        roofs.push({ u: 26, v: -14, w: 18, h: 44, t: 0.4 });
        continue;
      }
      const t = hash(i * 7.3 + j * 13.1);
      const jit = (k) => (hash(t * 97 + k) - 0.5) * 6;
      if (t < 0.12) {
        // 小公园，几棵树
        for (let k = 0; k < 7; k++)
          trees.push([
            cu + (hash(k + t * 50) - 0.5) * 60,
            cv + (hash(k * 2.3 + t * 70) - 0.5) * 60,
            4 + hash(k * 3.1 + t) * 3,
          ]);
        continue;
      }
      const kind = Math.floor(hash(t * 13) * 4);
      if (kind === 0) {
        // 两栋并排的楼
        roofs.push({ u: cu - 16 + jit(1), v: cv + jit(2), w: 22 + jit(3), h: 62, t: hash(t * 31) });
        roofs.push({ u: cu + 17 + jit(4), v: cv + jit(5), w: 20 + jit(6), h: 56, t: hash(t * 47) });
      } else if (kind === 1) {
        // 拐角的楼围着一个院子，院里一棵树
        roofs.push({ u: cu + jit(1), v: cv - 20, w: 62, h: 20, t: hash(t * 31) });
        roofs.push({ u: cu - 21, v: cv + 10, w: 20, h: 42, t: hash(t * 31) });
        trees.push([cu + 12, cv + 14, 5]);
      } else if (kind === 2) {
        // 四座尖顶的老房子
        for (let k = 0; k < 4; k++)
          roofs.push({
            u: cu - 18 + (k % 2) * 36 + jit(k),
            v: cv - 16 + Math.floor(k / 2) * 32 + jit(k + 5),
            w: 16 + jit(k + 9),
            h: 22,
            t: hash(t * 31 + k),
            ridge: true,
          });
      } else {
        // 一栋横着的长楼
        roofs.push({ u: cu + jit(1), v: cv + jit(2), w: 60, h: 26 + jit(3), t: hash(t * 31) });
        trees.push([cu - 22, cv + 26, 4.5], [cu + 20, cv - 26, 4]);
      }
    }
  return { at: HOME, rot: HER_CITY.rot, streets, roofs, trees };
}

/** 岗亭附近：岗亭在中间，门前一条路穿过厂门，围墙里是大厂房，外面是宿舍区和一条大路。u、v 是离岗亭多少米 */
function gateStreets() {
  const streets = [
    [
      [-13, -260],
      [-13, 720],
    ],
    [
      [-700, 560],
      [700, 560],
    ],
    [
      [-700, -230],
      [-30, -230],
    ],
    // 厂外宿舍区的小路
    [
      [-330, 60],
      [-330, 540],
    ],
    [
      [-190, 60],
      [-190, 540],
    ],
    [
      [170, 60],
      [170, 540],
    ],
    [
      [320, 60],
      [320, 540],
    ],
    [
      [-600, 200],
      [-40, 200],
    ],
    [
      [20, 200],
      [600, 200],
    ],
    [
      [-600, 380],
      [-40, 380],
    ],
    [
      [20, 380],
      [600, 380],
    ],
  ];
  const roofs = [
    { u: -110, v: -110, w: 150, h: 120, t: 0.3 },
    { u: 90, v: -120, w: 130, h: 140, t: 0.6 },
    { u: -120, v: -330, w: 160, h: 90, t: 0.5 },
    { u: 110, v: -330, w: 120, h: 100, t: 0.2 },
  ];
  for (let i = 0; i < 8; i++) {
    const v = 120 + i * 55;
    roofs.push({ u: -60 - (i % 2) * 8, v, w: 22, h: 30, t: hash(i * 3.3), ridge: true });
    roofs.push({ u: 40 + (i % 2) * 6, v: v + 20, w: 20, h: 28, t: hash(i * 5.7), ridge: true });
  }
  for (const bu of [-400, -260, -120, 90, 245, 390])
    for (const bv of [130, 290, 470]) {
      const t = hash(bu * 0.13 + bv * 0.07);
      if (t < 0.15) continue;
      roofs.push({ u: bu - 22, v: bv + (t - 0.5) * 10, w: 20, h: 34, t, ridge: t > 0.5 });
      roofs.push({
        u: bu + 22,
        v: bv - (t - 0.5) * 10,
        w: 22,
        h: 30,
        t: hash(t * 9),
        ridge: t > 0.5,
      });
    }
  const trees = [];
  for (let i = 0; i < 16; i++)
    trees.push([i % 2 ? 2 : -28, 30 + i * 32 + hash(i) * 8, 3.5 + hash(i * 2.1) * 2]);
  return { at: HIS_BOOTH, rot: HIS_CITY.rot, streets, roofs, trees };
}

/** 从正上方看的一片街区，雪夜。near 是画出来多少，飞高了就淡掉；gate 是不是岗亭这一头 */
function neighbourhood(c, area, near, gate, abs) {
  c.save();
  c.globalAlpha = near;
  c.translate(area.at[0], area.at[1]);
  c.rotate(area.rot);
  // 月光照着的雪地，到边上淡进黑里
  const g = c.createRadialGradient(0, 0, 0, 0, 0, NEARBY);
  g.addColorStop(0, "rgba(40,47,82,1)");
  g.addColorStop(0.75, "rgba(32,38,68,0.9)");
  g.addColorStop(1, "rgba(22,27,50,0)");
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, NEARBY, 0, Math.PI * 2);
  c.fill();
  // 街道铲过雪，两边堆着
  c.lineCap = "butt";
  for (const [[u0, v0], [u1, v1]] of area.streets) {
    c.strokeStyle = "rgba(170,182,222,0.22)";
    c.lineWidth = 15;
    c.beginPath();
    c.moveTo(u0, v0);
    c.lineTo(u1, v1);
    c.stroke();
    c.strokeStyle = "#141827";
    c.lineWidth = 11;
    c.stroke();
  }
  // 树，头上顶着雪
  for (const [u, v, r] of area.trees) {
    c.fillStyle = "rgba(8,10,22,0.5)";
    c.beginPath();
    c.arc(u + 1.2, v + 1.2, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#161c30";
    c.beginPath();
    c.arc(u, v, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(170,182,224,0.55)";
    c.beginPath();
    c.arc(u - r * 0.25, v - r * 0.25, r * 0.6, 0, Math.PI * 2);
    c.fill();
  }
  // 盖着雪的屋顶，影子落在雪地上
  for (const roof of area.roofs) {
    c.fillStyle = "rgba(6,8,18,0.45)";
    c.fillRect(roof.u - roof.w / 2 + 2.5, roof.v - roof.h / 2 + 3, roof.w, roof.h);
    c.fillStyle = "#1a1f33";
    c.fillRect(roof.u - roof.w / 2, roof.v - roof.h / 2, roof.w, roof.h);
    if (roof.ridge) {
      c.fillStyle = `rgba(${172 + Math.round(roof.t * 30)},${182 + Math.round(roof.t * 24)},226,0.9)`;
      c.fillRect(
        roof.u - roof.w / 2 + 0.6,
        roof.v - roof.h / 2 + 0.6,
        roof.w / 2 - 0.6,
        roof.h - 1.2,
      );
      c.fillStyle = "rgba(112,124,172,0.9)";
      c.fillRect(roof.u, roof.v - roof.h / 2 + 0.6, roof.w / 2 - 0.6, roof.h - 1.2);
    } else {
      const big = roof.w * roof.h > 6000;
      c.fillStyle = big
        ? `rgba(${92 + Math.round(roof.t * 24)},${102 + Math.round(roof.t * 22)},${150 + Math.round(roof.t * 20)},0.8)`
        : `rgba(${132 + Math.round(roof.t * 40)},${142 + Math.round(roof.t * 36)},${196 + Math.round(roof.t * 24)},0.82)`;
      c.fillRect(roof.u - roof.w / 2 + 1.4, roof.v - roof.h / 2 + 1.4, roof.w - 2.8, roof.h - 2.8);
      // 平顶上的水箱
      c.fillStyle = "#2a2f4a";
      c.fillRect(
        roof.u - roof.w / 4,
        roof.v - roof.h / 4,
        Math.min(6, roof.w / 5),
        Math.min(6, roof.h / 6),
      );
    }
  }
  if (gate) {
    // 工厂的围墙，和横在路上的伸缩门
    for (const [u0, u1] of [
      [-700, -19],
      [-7, 700],
    ]) {
      c.fillStyle = "#2a2f4a";
      c.fillRect(u0, -12, u1 - u0, 2.4);
      c.fillStyle = "rgba(200,210,240,0.55)";
      c.fillRect(u0, -12.5, u1 - u0, 0.9);
    }
    c.strokeStyle = "rgba(150,160,190,0.85)";
    c.lineWidth = 0.3;
    c.beginPath();
    for (let u = -19; u <= -7; u += 1) {
      c.moveTo(u, -12);
      c.lineTo(u, -10.6);
    }
    c.stroke();
    gatehouse(c, abs);
  }
  c.restore();
}

/** 沿着 pts 连一条折线，先不描 */
function polyline(c, pts) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
}

/** 沿着折线走了 t（0 到 1）时在哪里 */
function along(pts, t) {
  const f = clamp(t) * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(f));
  const u = f - i;
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u];
}

/** 从正上方看她住的楼：屋顶的雪、水箱、天线 */
function homeRoof(c) {
  c.save();
  c.translate(HOME[0], HOME[1]);
  c.rotate(HER_CITY.rot);
  c.fillStyle = "#151829";
  c.fillRect(-15, -38, 30, 76);
  c.fillStyle = "rgba(228,234,252,0.9)";
  c.fillRect(-13, -36, 26, 72);
  c.fillStyle = "#2a2e48";
  c.fillRect(-9, -30, 8, 9);
  c.fillStyle = "rgba(240,244,255,0.95)";
  c.fillRect(-9, -30, 8, 2);
  c.strokeStyle = "#2a2e48";
  c.lineWidth = 0.8;
  c.beginPath();
  c.moveTo(6, 20);
  c.lineTo(6, 30);
  c.moveTo(3, 24);
  c.lineTo(9, 24);
  c.stroke();
  c.restore();
}

/** 从正上方看他的岗亭：窗里的灯光铺到雪地和路上，两面坡的屋顶盖着雪，烟囱冒一点烟 */
function gatehouse(c, abs) {
  glow(c, -5, 0, 20, "rgba(255,184,104,0.6)");
  c.fillStyle = "rgba(255,200,120,0.3)";
  c.beginPath();
  c.moveTo(-3, -1.8);
  c.lineTo(-3, 1.8);
  c.lineTo(-11, 4.5);
  c.lineTo(-11, -4.5);
  c.closePath();
  c.fill();
  c.fillStyle = "rgba(4,6,14,0.5)";
  c.fillRect(-2.2, -3.2, 6.4, 8.4);
  c.fillStyle = "#1c2034";
  c.fillRect(-3.2, -4.2, 6.4, 8.4);
  c.fillStyle = "rgba(238,242,253,0.96)";
  c.fillRect(-3, -4, 3, 8);
  c.fillStyle = "rgba(190,200,234,0.92)";
  c.fillRect(0, -4, 3, 8);
  c.strokeStyle = "#3a3f5c";
  c.lineWidth = 0.16;
  c.beginPath();
  c.moveTo(0, -4);
  c.lineTo(0, 4);
  c.stroke();
  // 朝着路的窗户，亮着
  c.fillStyle = "#ffd894";
  c.fillRect(-3.45, -1.2, 0.3, 2.4);
  c.fillStyle = "#2b2f48";
  c.fillRect(1, -2.2, 0.7, 0.7);
  for (let i = 0; i < 4; i++) {
    const u = (abs * 0.6 + i * 0.25) % 1;
    c.fillStyle = `rgba(200,208,232,${(0.28 * (1 - u)).toFixed(3)})`;
    c.beginPath();
    c.arc(1.4 + u * 3.5, -1.9 - u * 1.4, 0.35 + u * 1.1, 0, Math.PI * 2);
    c.fill();
  }
}

/** 从天上看的雪夜，这一刻飞到哪里就看见哪里 */
function mapRoute(c, abs) {
  const seen = mapView(abs);
  const scale = W / seen.w;
  const reach = Math.hypot(W, H) / 2 / scale + 40;
  const map = wholeMap();
  fillBg(c, "#121730");
  c.save();
  c.translate(W / 2, H / 2);
  c.rotate(seen.yaw);
  c.scale(scale, scale);
  c.translate(-seen.x, -seen.y);
  // 河，水面上一丝月光
  c.lineCap = "round";
  c.lineJoin = "round";
  polyline(c, map.river);
  c.strokeStyle = "#090c1c";
  c.lineWidth = Math.max(2.5 / scale, 380);
  c.stroke();
  c.strokeStyle = "rgba(170,190,255,0.25)";
  c.lineWidth = Math.max(0.8 / scale, 60);
  c.stroke();
  // 两座城的地面，比四周暗
  for (const city of [HER_CITY, HIS_CITY])
    if (Math.hypot(seen.x - city.x, seen.y - city.y) < reach + city.r * 1.3)
      glow(c, city.x, city.y, city.r * 1.1, "rgba(6,7,16,0.6)");
  // 飞得低时，两头的街区
  const near = clamp((2300 - seen.w) / 1100);
  if (near > 0) {
    const [home, gate] = map.locals;
    if (Math.hypot(seen.x - HOME[0], seen.y - HOME[1]) < reach + NEARBY) {
      neighbourhood(c, home, near, false, abs);
      c.save();
      c.globalAlpha = near;
      homeRoof(c);
      c.restore();
    }
    if (Math.hypot(seen.x - HIS_BOOTH[0], seen.y - HIS_BOOTH[1]) < reach + NEARBY)
      neighbourhood(c, gate, near, true, abs);
  }
  // 灯光叠在一起越密越亮：两座城的光晕、公路和车、路边的村子、每一盏路灯
  c.globalCompositeOperation = "lighter";
  const haze = clamp((seen.w - 4000) / 10000);
  if (haze > 0) {
    glow(c, HER_CITY.x, HER_CITY.y, HER_CITY.r * 1.5, "rgba(255,138,56,0.48)", haze);
    glow(c, HIS_CITY.x, HIS_CITY.y, HIS_CITY.r * 1.6, "rgba(255,138,56,0.55)", haze);
  }
  polyline(c, map.road);
  c.strokeStyle = `rgba(255,178,104,${(0.75 * clamp((seen.w - 1500) / 6000)).toFixed(3)})`;
  c.lineWidth = Math.max(2 / scale, 24);
  c.stroke();
  const carR = Math.max(1.1 / scale, 2.5);
  for (let i = 0; i < 160; i++) {
    const back = i % 2 === 1;
    const t = (hash(i * 4.7) + (back ? -1 : 1) * abs * 0.006 + 2) % 1;
    const [x, y] = along(map.road, t);
    if (Math.abs(x - seen.x) > reach || Math.abs(y - seen.y) > reach) continue;
    c.fillStyle = back ? "rgba(255,84,70,0.95)" : "rgba(255,250,232,0.95)";
    c.fillRect(x - carR, y - carR, carR * 2, carR * 2);
  }
  for (const v of map.villages) {
    if (Math.hypot(v.x - seen.x, v.y - seen.y) > reach + v.r * 2) continue;
    glow(c, v.x, v.y, v.r * 2.2, "rgba(255,150,70,0.22)");
    const sz = Math.max(1.8 / scale, 5);
    for (let j = 0; j < v.n; j++) {
      const a = hash(j * 3.9 + v.r) * Math.PI * 2,
        d = Math.sqrt(hash(j * 6.1 + v.r)) * v.r;
      c.fillStyle = hash(j * 2.3) > 0.3 ? "rgba(255,206,140,0.95)" : "rgba(235,240,255,0.9)";
      c.fillRect(v.x + Math.cos(a) * d - sz / 2, v.y + Math.sin(a) * d - sz / 2, sz, sz);
    }
  }
  // 路灯：高处看是一个亮点，低处看是雪地上的一圈光
  const point = 2.6 / scale;
  for (const d of map.dots) {
    if (Math.abs(d.x - seen.x) > reach || Math.abs(d.y - seen.y) > reach) continue;
    const sz = d.s * scale;
    if (!d.pool || sz < 5) {
      const q = Math.max(point, d.pool ? d.s * 0.3 : 0);
      c.fillStyle = `rgba(${LAMP_COLORS[d.c]},${Math.min(1, d.b * (d.pool ? 1 : 1.35)).toFixed(3)})`;
      c.fillRect(d.x - q / 2, d.y - q / 2, q, q);
    } else {
      glow(
        c,
        d.x,
        d.y,
        d.s,
        d.c === 2
          ? `rgba(215,228,255,${(0.42 * d.b).toFixed(3)})`
          : `rgba(255,186,108,${(0.62 * d.b).toFixed(3)})`,
      );
      c.fillStyle = `rgba(255,246,226,${(0.95 * d.b).toFixed(3)})`;
      c.beginPath();
      c.arc(d.x, d.y, Math.max(1.3 / scale, 0.7), 0, Math.PI * 2);
      c.fill();
    }
  }
  // 他窗户的灯光，从一开始就看得见，一直朝着它飞；飞近了由岗亭自己画
  const far = clamp((seen.w - 300) / 1200);
  glow(c, HIS_BOOTH[0], HIS_BOOTH[1], Math.max(14 / scale, 30), "rgba(255,196,120,0.6)", far);
  glow(c, HIS_BOOTH[0], HIS_BOOTH[1], Math.max(4 / scale, 6), "rgba(255,238,200,0.9)", far);
  c.globalCompositeOperation = "source-over";
  // 薄云比地面近，滑得快一点
  const high = clamp((seen.w - 9000) / 20000);
  if (high > 0) {
    for (const cloud of map.clouds) {
      const kx = 1.22;
      const x = seen.x + (cloud.x - seen.x) * kx,
        y = seen.y + (cloud.y - seen.y) * kx;
      if (Math.hypot(x - seen.x, y - seen.y) > reach + cloud.rx * kx) continue;
      c.save();
      c.translate(x, y);
      c.rotate(cloud.rot);
      c.scale(1, cloud.ry / cloud.rx);
      glow(c, 0, 0, cloud.rx * kx, `rgba(190,200,240,${(cloud.a * high).toFixed(3)})`);
      c.restore();
    }
  }
  c.restore();
  // 贴近地面时，镜头前面飘着雪
  const low = clamp(1 - seen.w / 900);
  if (low > 0) snow(c, abs, { n: 50, seed: 71, speed: 240, size: 4, alpha: 0.6 * low, drift: 12 });
  const v = c.createRadialGradient(540, 960, 420, 540, 960, 1250);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, `rgba(0,0,8,${(0.45 + 0.2 * clamp(seen.w / 40000)).toFixed(3)})`);
  c.fillStyle = v;
  c.fillRect(-60, -60, W + 120, H + 120);
}

/** 从她的窗户退出来，一直飞到岗亭顶上（EV.pullOut 到 EV.crash）。inside 画她窗户里看见的东西 */
export function journey(c, abs, inside) {
  if (abs < EV.fly) {
    pullOut(c, abs, EV.pullOut, EV.aboveMap, inside);
    return;
  }
  // 还没退完，楼就慢慢化成她家正上方的地图，地图已经在升高
  if (abs < EV.aboveMap) {
    pullOut(c, abs, EV.pullOut, EV.aboveMap, inside);
    filtered(
      c,
      "none",
      (k) => mapRoute(k, abs),
      "map over",
      smoother(phase(abs, EV.fly, EV.aboveMap)),
    );
    return;
  }
  const b = routeBlur(abs);
  zoomBlur(
    c,
    (k) => smearV(k, (q) => mapRoute(q, abs), b.pan, "map pan"),
    BOOTH_AT[0],
    BOOTH_AT[1],
    b.zoom + 0.3 * phase(abs, EV.crash - 0.1, EV.crash),
    "map zoom",
  );
}

/** 飞到最后，岗亭的灯光在画面的这里，下一个镜头从这里冲出来 */
export const BOOTH_AT = [W / 2, H / 2];
