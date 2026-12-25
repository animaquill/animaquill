// 手机里的照片：雪、合照、毕业、跨年、聚会。她发的动态、评论旁边的小图、她房间墙上挂的，都是这几张。
// 每张照片都是一个函数 (c, x, y, w, h)：把照片画进左上角在 x, y、宽 w 高 h 的框里。
import { cafeCouplePhoto, still } from "./couple-photo.js";
import { hash, inkLine, paint, poly, rr } from "./draw.js";
import { drawKid } from "./kid.js";
import { INK } from "./look.js";
import { drawPerson, ROOMMATES } from "./people.js";

/** draw 画的东西出了 x, y、宽 w 高 h 的框就裁掉 */
export function clipRect(c, x, y, w, h, draw) {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  draw();
  c.restore();
}

/** 「下雪了」：她从床上拍的窗外。云后面的月亮、对面楼的雪顶和亮着的窗、路灯下的雪，近处是窗框和窗帘的一角 */
export const snowPhoto = (c, x, y, w, h) =>
  clipRect(c, x, y, w, h, () => {
    const s = w / 360;
    const X = (u) => x + u * w,
      Y = (v) => y + v * h;
    const glowAt = (gx, gy, r, col, a) => {
      const g = c.createRadialGradient(gx, gy, 0, gx, gy, r);
      g.addColorStop(0, `rgba(${col},${a})`);
      g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g;
      c.fillRect(gx - r, gy - r, 2 * r, 2 * r);
    };
    // 天，靠近地面的地方被城市照得发紫
    const sky = c.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, "#0b1030");
    sky.addColorStop(0.45, "#232a5e");
    sky.addColorStop(0.7, "#4a3f75");
    sky.addColorStop(1, "#2a2650");
    c.fillStyle = sky;
    c.fillRect(x, y, w, h);
    // 薄云后面的月亮
    glowAt(X(0.3), Y(0.13), 120 * s, "190,205,255", 0.35);
    c.fillStyle = "#f4f1df";
    c.beginPath();
    c.arc(X(0.3), Y(0.13), 17 * s, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(60,66,120,0.55)";
    for (const [u, v, rw, rh] of [
      [0.22, 0.15, 0.32, 0.025],
      [0.5, 0.2, 0.4, 0.02],
      [0.75, 0.09, 0.3, 0.018],
    ]) {
      c.beginPath();
      c.ellipse(X(u), Y(v), rw * w, rh * h, 0, 0, Math.PI * 2);
      c.fill();
    }
    // 远处的楼顶，各有一道雪
    c.fillStyle = "#34346a";
    c.beginPath();
    c.moveTo(x, y + h);
    let fx0 = x;
    for (let i = 0; fx0 < x + w; i++) {
      const bw = (34 + 30 * hash(i * 5.1)) * s,
        top = Y(0.33 + 0.08 * hash(i * 2.3));
      c.lineTo(fx0, top);
      c.lineTo(fx0 + bw, top);
      fx0 += bw;
    }
    c.lineTo(x + w, y + h);
    c.fill();
    fx0 = x;
    for (let i = 0; fx0 < x + w; i++) {
      const bw = (34 + 30 * hash(i * 5.1)) * s,
        top = Y(0.33 + 0.08 * hash(i * 2.3));
      c.fillStyle = "rgba(220,226,255,0.45)";
      c.fillRect(fx0, top - 1.5 * s, bw, 3 * s);
      for (let k = 0; k < 6; k++)
        if (hash(i * 13 + k * 2.7) > 0.72) {
          c.fillStyle = "rgba(255,210,150,0.45)";
          c.fillRect(
            fx0 + (5 + (k % 2) * 14) * s,
            top + (10 + Math.floor(k / 2) * 14) * s,
            5 * s,
            6 * s,
          );
        }
      fx0 += bw;
    }
    // 远近两排楼之间的雾气
    const haze = c.createLinearGradient(0, Y(0.33), 0, Y(0.6));
    haze.addColorStop(0, "rgba(130,118,180,0)");
    haze.addColorStop(1, "rgba(130,118,180,0.4)");
    c.fillStyle = haze;
    c.fillRect(x, Y(0.33), w, 0.27 * h);
    // 街对面的老楼：积雪的尖顶，有的窗户亮着
    const near = [
      [0.1, 0.5, 0.44, 4],
      [0.56, 0.58, 0.3, 3],
    ];
    near.forEach(([u, v, bw, cols], b) => {
      const bx = X(u),
        by = Y(v),
        bwp = bw * w;
      c.fillStyle = b ? "#202350" : "#1b1e46";
      c.fillRect(bx, by, bwp, h);
      // 屋顶
      c.fillStyle = "#15183a";
      c.beginPath();
      c.moveTo(bx - 6 * s, by);
      c.lineTo(bx + bwp * 0.5, by - 26 * s);
      c.lineTo(bx + bwp + 6 * s, by);
      c.fill();
      c.fillStyle = "#eef2ff";
      c.beginPath();
      c.moveTo(bx - 8 * s, by + 2 * s);
      c.lineTo(bx + bwp * 0.5, by - 30 * s);
      c.lineTo(bx + bwp + 8 * s, by + 2 * s);
      c.quadraticCurveTo(bx + bwp * 0.8, by - 4 * s, bx + bwp * 0.5, by - 18 * s);
      c.quadraticCurveTo(bx + bwp * 0.2, by - 4 * s, bx - 8 * s, by + 2 * s);
      c.fill();
      const ww = bwp / cols;
      for (let r = 0; r < 5; r++)
        for (let k = 0; k < cols; k++) {
          const lit = hash(b * 50 + r * 7 + k * 1.9);
          const wx = bx + k * ww + ww * 0.22,
            wy = by + (18 + r * 38) * s,
            wwid = ww * 0.56,
            wh = 24 * s;
          if (lit > 0.4) {
            glowAt(wx + wwid / 2, wy + wh / 2, 30 * s, "255,180,100", 0.22);
            const wg = c.createLinearGradient(0, wy, 0, wy + wh);
            wg.addColorStop(0, lit > 0.75 ? "#ffd998" : "#f6b768");
            wg.addColorStop(1, lit > 0.75 ? "#f4b467" : "#d98b4f");
            c.fillStyle = wg;
          } else c.fillStyle = "#2a2d5a";
          c.fillRect(wx, wy, wwid, wh);
          // 窗户的十字框
          c.fillStyle = "rgba(20,22,50,0.7)";
          c.fillRect(wx + wwid / 2 - 1 * s, wy, 2 * s, wh);
          c.fillRect(wx, wy + wh * 0.45, wwid, 2 * s);
          if (lit > 0.62 && lit < 0.85) {
            // 拉了一半的窗帘
            c.fillStyle = "rgba(180,95,80,0.6)";
            c.fillRect(wx, wy, wwid * 0.35, wh);
          }
          // 窗台上的雪
          c.fillStyle = "rgba(238,242,255,0.9)";
          rr(c, wx - 3 * s, wy + wh, wwid + 6 * s, 3.5 * s, 1.5 * s);
          c.fill();
        }
    });
    // 盖着雪的街，两道车印
    const ground = c.createLinearGradient(0, Y(0.8), 0, y + h);
    ground.addColorStop(0, "#8e93c4");
    ground.addColorStop(1, "#5d6196");
    c.fillStyle = ground;
    c.fillRect(x, Y(0.8), w, 0.2 * h);
    c.strokeStyle = "rgba(60,62,110,0.45)";
    c.lineWidth = 3 * s;
    for (const d of [-0.06, 0.06]) {
      c.beginPath();
      c.moveTo(X(0.45 + d), Y(0.8));
      c.quadraticCurveTo(X(0.5 + d * 2), Y(0.9), X(0.42 + d * 4), y + h);
      c.stroke();
    }
    // 路灯照下来的一束光
    const lx = X(0.8),
      ly = Y(0.5);
    c.strokeStyle = "#141633";
    c.lineWidth = 5 * s;
    c.beginPath();
    c.moveTo(lx + 14 * s, Y(0.84));
    c.lineTo(lx + 14 * s, ly + 4 * s);
    c.quadraticCurveTo(lx + 14 * s, ly - 6 * s, lx + 2 * s, ly - 4 * s);
    c.stroke();
    c.save();
    c.globalCompositeOperation = "lighter";
    const cone = c.createLinearGradient(0, ly, 0, Y(0.86));
    cone.addColorStop(0, "rgba(255,196,120,0.45)");
    cone.addColorStop(1, "rgba(255,196,120,0.04)");
    c.fillStyle = cone;
    c.beginPath();
    c.moveTo(lx - 6 * s, ly);
    c.lineTo(lx + 6 * s, ly);
    c.lineTo(lx + 70 * s, Y(0.86));
    c.lineTo(lx - 80 * s, Y(0.86));
    c.closePath();
    c.fill();
    glowAt(lx, ly, 90 * s, "255,200,130", 0.5);
    glowAt(lx - 5 * s, Y(0.85), 90 * s, "255,200,140", 0.35);
    c.restore();
    c.fillStyle = "#fff0c8";
    c.beginPath();
    c.ellipse(lx, ly, 8 * s, 4 * s, 0, 0, Math.PI * 2);
    c.fill();
    // 院子里光秃秃的树，每根枝上一道雪
    const branch = (bx, by, ang, len, wid, d, sd) => {
      const ex = bx + Math.cos(ang) * len,
        ey = by + Math.sin(ang) * len;
      c.strokeStyle = "#121433";
      c.lineCap = "round";
      c.lineWidth = wid;
      c.beginPath();
      c.moveTo(bx, by);
      c.lineTo(ex, ey);
      c.stroke();
      c.strokeStyle = "rgba(240,244,255,0.92)";
      c.lineWidth = Math.max(1.2 * s, wid * 0.45);
      c.beginPath();
      c.moveTo(bx, by - wid * 0.45);
      c.lineTo(ex, ey - wid * 0.45);
      c.stroke();
      if (d <= 0) return;
      for (const side of [-1, 1])
        branch(
          ex,
          ey,
          ang + side * (0.35 + 0.3 * hash(sd + side)),
          len * (0.62 + 0.15 * hash(sd * 2 + side)),
          wid * 0.62,
          d - 1,
          sd * 3 + side + 7,
        );
    };
    branch(X(0.3), Y(0.97), -Math.PI / 2 + 0.06, 0.2 * h, 9 * s, 5, 11);
    // 雪花：远的又小又密，近的又大又虚，路灯照着的是暖的
    const inCone = (fx, fy) =>
      fy > ly && Math.abs(fx - lx) < 10 * s + ((fy - ly) / (Y(0.86) - ly)) * 75 * s;
    for (let i = 0; i < 130; i++) {
      const fx = X(hash(i * 7.7)),
        fy = Y(hash(i * 3.1));
      const r = (0.8 + hash(i * 1.3) * 2.2) * s;
      c.fillStyle = inCone(fx, fy) ? "rgba(255,236,196,0.95)" : "rgba(235,240,255,0.8)";
      c.beginPath();
      c.arc(fx, fy, r, 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i < 14; i++)
      glowAt(
        X(hash(i * 9.3 + 2)),
        Y(hash(i * 4.9 + 1)),
        (6 + 8 * hash(i * 2.2)) * s,
        "240,244,255",
        0.55,
      );
    // 她的窗户：窗框、角上的霜、窗台上的雪、粉窗帘的边
    c.fillStyle = "#e9e2d6";
    c.fillRect(x, y, w * 0.045, h);
    c.fillRect(x, Y(0.93), w, 0.07 * h);
    c.fillStyle = "rgba(0,0,0,0.18)";
    c.fillRect(X(0.045), y, 3 * s, Y(0.93) - y);
    c.fillStyle = "#f7f9ff";
    c.beginPath();
    c.moveTo(X(0.045), Y(0.93));
    for (let i = 0; i <= 12; i++)
      c.lineTo(
        X(0.045 + (i / 12) * 0.955),
        Y(0.93) - (4 + 9 * Math.sin(i * 0.9) ** 2 + 6 * hash(i * 3.7)) * s,
      );
    c.lineTo(x + w, Y(0.93));
    c.closePath();
    c.fill();
    glowAt(X(0.05), Y(0.92), 70 * s, "235,242,255", 0.5);
    glowAt(x + w, y, 80 * s, "235,242,255", 0.4);
    const cur = c.createLinearGradient(x, 0, X(0.09), 0);
    cur.addColorStop(0, "rgba(150,70,110,0.95)");
    cur.addColorStop(1, "rgba(150,70,110,0)");
    c.fillStyle = cur;
    c.fillRect(x, y, 0.09 * w, h);
    // 手机拍出来的暗角
    const vg = c.createRadialGradient(X(0.55), Y(0.5), 0.2 * w, X(0.55), Y(0.5), 0.85 * h);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(5,6,25,0.45)");
    c.fillStyle = vg;
    c.fillRect(x, y, w, h);
  });

/** 她和男朋友在咖啡馆的合照。people 是场景里建的 { her, him }（person），给了就能在照片上拖他们、换表情；不给就是
 * 一张不动的照片。还能写 down，见 cafeCouplePhoto。 */
export function couplePhoto(people) {
  return (c, x, y, w, h) => cafeCouplePhoto(c, x, y, w, h, people || {});
}

/** 毕业照：她戴着学士帽 */
export const gradPhoto = (c, x, y, w, h) =>
  clipRect(c, x, y, w, h, () => {
    c.fillStyle = "#9fd0f0";
    c.fillRect(x, y, w, h);
    c.fillStyle = "#79b86a";
    c.fillRect(x, y + h * 0.7, w, h * 0.3);
    const s = w / 600;
    drawKid(c, x + w * 0.5, y + h * 0.5, 0.95 * s, {
      who: "girl",
      outfit: "cardigan",
      body: "bust",
      eyes: "happy",
      mouth: "grin",
      seed: 841,
    });
    c.save();
    c.translate(x + w * 0.5, y + h * 0.5 - 150 * s);
    c.scale(s, s);
    poly(
      c,
      [
        [-130, -10],
        [0, -60],
        [130, -10],
        [0, 40],
      ],
      842,
      1,
    );
    paint(c, "#1c1c22", INK, 5);
    inkLine(
      c,
      [
        [60, 10],
        [90, 40],
        [92, 110],
      ],
      843,
      4,
      "#f3c03a",
    );
    c.restore();
  });

/** 跨年夜：她背后是烟花 */
export const nightPhoto = (c, x, y, w, h) =>
  clipRect(c, x, y, w, h, () => {
    c.fillStyle = "#1a1640";
    c.fillRect(x, y, w, h);
    for (let i = 0; i < 4; i++) {
      const fx = x + w * (0.2 + i * 0.22),
        fy = y + h * (0.18 + (i % 2) * 0.1);
      c.strokeStyle = ["#ffd166", "#ff7aa8", "#7ad8ff", "#c9a2ff"][i];
      c.lineWidth = 3;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        c.beginPath();
        c.moveTo(fx + Math.cos(a) * 10, fy + Math.sin(a) * 10);
        c.lineTo(fx + Math.cos(a) * 40, fy + Math.sin(a) * 40);
        c.stroke();
      }
    }
    const s = w / 600;
    drawKid(c, x + w * 0.5, y + h * 0.55, 0.95 * s, {
      who: "girl",
      outfit: "cardigan",
      body: "bust",
      eyes: "happy",
      mouth: "laugh",
      seed: 851,
    });
  });

/** 聚会照片里的三个人，手柄的框到这里为止，再往下照片就裁掉了（到头的中心下面多远，单位和画他们时一样） */
const HER_TO_EDGE = 340,
  ROOMMATE_TO_EDGE = 360;

/**
 * 她离家第一个冬天的聚会：晚上在街上和两个室友自拍，背后是一串串彩灯和一棵亮着的大圣诞树，下着雪。
 * people 可以不给：{ her, qi, ya } 是场景里建的她（person）、阿琪和小雅（classmate），给了就能在照片上拖她们、换表情。
 */
export const partyPhoto = (c, x, y, w, h, { her = still, qi = still, ya = still } = {}) =>
  clipRect(c, x, y, w, h, () => {
    const s = w / 600;
    const X = (u) => x + u * w,
      Y = (v) => y + v * h;
    const glowAt = (gx, gy, r, col, a) => {
      const gg = c.createRadialGradient(gx, gy, 0, gx, gy, r);
      gg.addColorStop(0, `rgba(${col},${a})`);
      gg.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = gg;
      c.fillRect(gx - r, gy - r, 2 * r, 2 * r);
    };
    // 夜空，越往下越被街上的灯照暖
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#1a1840");
    g.addColorStop(0.55, "#4a2a62");
    g.addColorStop(1, "#7a3a5e");
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    // 街边虚掉的橱窗
    for (let i = 0; i < 7; i++) {
      const bx = X(-0.05 + i * 0.17),
        by = Y(0.42 + 0.06 * hash(i * 2.2));
      c.fillStyle = `rgba(${i % 2 ? "255,190,120" : "255,150,170"},0.18)`;
      rr(c, bx, by, 70 * s, 110 * s, 10 * s);
      c.fill();
    }
    // 她背后的大树，挂满小灯，顶上一颗星
    const tx = X(0.72),
      ty = Y(0.08);
    glowAt(tx, Y(0.35), 220 * s, "255,200,120", 0.35);
    c.fillStyle = "rgba(30,80,60,0.85)";
    c.beginPath();
    c.moveTo(tx, ty + 20 * s);
    c.lineTo(tx + 150 * s, Y(0.7));
    c.lineTo(tx - 150 * s, Y(0.7));
    c.closePath();
    c.fill();
    for (let i = 0; i < 26; i++) {
      const v = hash(i * 3.9),
        hw = (20 + 130 * v) * s;
      const lx = tx + (hash(i * 6.1) * 2 - 1) * hw,
        ly = ty + 20 * s + v * (Y(0.7) - ty - 20 * s);
      glowAt(lx, ly, 14 * s, ["255,214,120", "255,140,160", "160,220,255"][i % 3], 0.9);
    }
    c.save();
    c.translate(tx, ty + 14 * s);
    c.fillStyle = "#ffe08a";
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = (k % 2 ? 8 : 20) * s,
        a = -Math.PI / 2 + (k * Math.PI) / 5;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
    c.restore();
    glowAt(tx, ty + 14 * s, 50 * s, "255,230,150", 0.7);
    // 街灯虚成的光斑
    for (let i = 0; i < 14; i++) {
      const bx = X(hash(i * 3.7)),
        by = Y(0.05 + 0.6 * hash(i * 1.9));
      const r = (26 + 40 * hash(i * 5.3)) * s;
      glowAt(bx, by, r, ["255,206,120", "140,200,255", "255,140,200", "255,170,110"][i % 4], 0.35);
      c.strokeStyle = "rgba(255,240,220,0.12)";
      c.lineWidth = 2 * s;
      c.beginPath();
      c.arc(bx, by, r * 0.7, 0, Math.PI * 2);
      c.stroke();
    }
    // 头顶上一串灯
    const bulbs = [];
    c.strokeStyle = "rgba(20,16,30,0.8)";
    c.lineWidth = 2.5 * s;
    c.beginPath();
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const py = Y(0.12 + 0.12 * Math.sin(Math.PI * ((u * 2) % 1)));
      if (i === 0) c.moveTo(X(u), py);
      else c.lineTo(X(u), py);
      if (i % 2) bulbs.push([X(u), py + 8 * s]);
    }
    c.stroke();
    bulbs.forEach(([bx, by], i) => {
      glowAt(bx, by, 22 * s, i % 2 ? "255,214,140" : "255,160,180", 0.75);
      c.fillStyle = i % 2 ? "#fff1c4" : "#ffd0dc";
      c.beginPath();
      c.ellipse(bx, by, 5 * s, 7 * s, 0, 0, Math.PI * 2);
      c.fill();
    });
    // 三个人挤在一起自拍，平时照片只拍到半身；谁被挪开了，就画全身
    const bodyOf = (who) => (who.moved() ? "full" : "bust");
    const roommate = (who, u, pose) => {
      const at = [X(u), Y(0.52)],
        size = 0.75 * s;
      const draw = (k) => drawPerson(k, ...at, size, who.mood({ ...pose, body: bodyOf(who) }));
      who(c, at, size, draw, ROOMMATE_TO_EDGE);
    };
    roommate(qi, 0.2, { ...ROOMMATES.qi, face: "laugh", seed: 861 });
    roommate(ya, 0.8, { ...ROOMMATES.ya, face: "smile", seed: 862 });
    const herAt = [X(0.5), Y(0.5)],
      herSize = 0.86 * s;
    const herPose = her.mood({
      who: "girl",
      outfit: "uniform",
      body: bodyOf(her),
      eyes: "happy",
      mouth: "grin",
      tilt: 0.08,
      seed: 863,
    });
    her(c, herAt, herSize, (k) => drawKid(k, ...herAt, herSize, herPose), HER_TO_EDGE);
    // 飘在她们前面的雪，几片离镜头很近
    c.fillStyle = "rgba(255,255,255,0.85)";
    for (let i = 0; i < 50; i++) {
      c.beginPath();
      c.arc(X(hash(i * 7.3)), Y(hash(i * 2.7)), (1.5 + 3 * hash(i * 1.1)) * s, 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i < 6; i++)
      glowAt(
        X(hash(i * 9.1 + 3)),
        Y(hash(i * 4.4 + 2)),
        (10 + 10 * hash(i)) * s,
        "255,255,255",
        0.5,
      );
    // 手机的闪光灯照在她们脸上
    c.save();
    c.globalCompositeOperation = "lighter";
    glowAt(X(0.5), Y(0.5), 0.5 * w, "255,210,170", 0.14);
    c.restore();
    const vg = c.createRadialGradient(X(0.5), Y(0.5), 0.3 * w, X(0.5), Y(0.5), 0.75 * w);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(20,8,30,0.4)");
    c.fillStyle = vg;
    c.fillRect(x, y, w, h);
  });

/** 照片的名字，story.js 里每条评论的 photo 写的就是它。加一张照片：上面写一个画它的函数，这里起个名字 */
export const PHOTOS = {
  snow: snowPhoto, // 窗外的雪
  couple: couplePhoto(), // 和男朋友的合照
  grad: gradPhoto, // 毕业
  night: nightPhoto, // 跨年
  party: partyPhoto, // 和室友聚会
};
