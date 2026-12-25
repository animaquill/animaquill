// 盖在全片上面的一层胶片质感：细颗粒和四角的暗。片段的混合模式是“叠加”，所以中灰等于什么都不变。
import { seeded } from "../../code/math.js";

/** 一张颗粒图的边长，铺满画面时一张接一张 */
const TILE = 240;

/** 颗粒图放大几倍来画，越大颗粒越粗 */
const SIZE = 1.5;

/** 颗粒每秒换几次 */
const TIMES = 24;

/** 颗粒的随机数，种子固定，每次播放都一样 */
const random = seeded(2024);

/** 几张不一样的颗粒，轮着用 */
const tiles = Array.from({ length: 6 }, () => {
  const tile = document.createElement("canvas");
  tile.width = tile.height = TILE;
  const g = tile.getContext("2d");
  const image = g.createImageData(TILE, TILE);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = 128 + (random() + random() + random() - 1.5) * 70;
    image.data.set([v, v, v, 255], i);
  }
  g.putImageData(image, 0, 0);
  return tile;
});

const { width, height, pixelRatio } = aq.view;

const canvas = document.createElement("canvas");

canvas.width = Math.round(width * pixelRatio);

canvas.height = Math.round(height * pixelRatio);

document.body.append(canvas);

const ctx = canvas.getContext("2d");

aq.frame((seconds) => {
  const dark = aq.param("dark");
  const grain = aq.param("grain");
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.globalAlpha = 1;
  const middle = [width / 2, height / 2];
  const edge = ctx.createRadialGradient(...middle, height * 0.48, ...middle, height * 1.28);
  const at = (from, to) => Math.round(from + (to - from) * dark);
  edge.addColorStop(0, "rgb(128,128,128)");
  edge.addColorStop(1, `rgb(${at(128, 52)},${at(128, 52)},${at(128, 56)})`);
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, width, height);
  const f = Math.floor(seconds * TIMES + 1e-6);
  ctx.globalAlpha = grain;
  ctx.translate(-((f * 97) % TILE), -((f * 61) % TILE));
  ctx.scale(SIZE, SIZE);
  ctx.fillStyle = ctx.createPattern(tiles[f % tiles.length], "repeat");
  ctx.fillRect(0, 0, width, height);
});
