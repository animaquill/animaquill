import type { Cube } from "@animaquill/core";
import type { ShaderRun, ShaderTexture } from "../shaders.ts";
import { colorOf, filterEffect, numberOf, shadedEffect } from "./code.ts";

/** Effects on the colors of a clip, pixel by pixel: 色相, 高光阴影, 滤镜, 抠绿幕. */

/** 色相: every color goes around the color wheel, as CSS `hue-rotate()`. */
export const hue = filterEffect((values) => `hue-rotate(${numberOf(values, "hue")}deg)`);

/** Colors without their transparency, and with it again: shaders work on the ones without. */
export const PLAIN = `
vec3 plain(vec4 c) { return c.a > 0.0 ? min(c.rgb / c.a, 1.0) : vec3(0.0); }
`;

const TONES = `${PLAIN}
uniform sampler2D picture;
uniform float highlights, midtones, shadows;
void main() {
  vec4 c = texture(picture, uv);
  vec3 x = pow(plain(c), vec3(exp2(-midtones)));
  // Each lifts its end of the tones and leaves both black and white where they are. How much is as
  // far as it can go with darker staying darker.
  x += shadows * (shadows > 0.0 ? 2.0 : 1.0) * x * (1.0 - x) * (1.0 - x);
  x += highlights * (highlights < 0.0 ? 2.0 : 1.0) * x * x * (1.0 - x);
  color = vec4(clamp(x, 0.0, 1.0) * c.a, c.a);
}`;

/** 高光阴影: the bright, the middle and the dark tones, each brighter or darker on its own. */
export const tones = shadedEffect((run, picture, { values }) =>
  run.finish(TONES, {
    picture,
    highlights: numberOf(values, "highlights"),
    midtones: numberOf(values, "midtones"),
    shadows: numberOf(values, "shadows"),
  }),
);

const TABLE = `${PLAIN}
uniform sampler2D picture, table;
uniform vec3 low, high;
uniform vec2 sheet;
uniform float count, across, strength;
vec3 cell(float slice, vec2 at) {
  vec2 corner = vec2(mod(slice, across), floor(slice / across)) * count;
  return texture(table, (corner + at + 0.5) / sheet).rgb;
}
void main() {
  vec4 c = texture(picture, uv);
  vec3 here = plain(c);
  vec3 at = clamp((here - low) / (high - low), 0.0, 1.0) * (count - 1.0);
  float slice = min(floor(at.b), count - 2.0);
  vec3 there = mix(cell(slice, at.rg), cell(slice + 1.0, at.rg), at.b - slice);
  color = vec4(clamp(mix(here, there, strength), 0.0, 1.0) * c.a, c.a);
}`;

const CURVES = `${PLAIN}
uniform sampler2D picture, table;
uniform vec3 low, high;
uniform vec2 sheet;
uniform float count, strength;
float entry(float index, int channel) {
  float place = min(index, count - 1.0);
  vec2 at = vec2(mod(place, sheet.x), floor(place / sheet.x));
  return texelFetch(table, ivec2(at), 0)[channel];
}
float channel(float at, int which) {
  float before = floor(at);
  return mix(entry(before, which), entry(before + 1.0, which), at - before);
}
void main() {
  vec4 c = texture(picture, uv);
  vec3 here = plain(c);
  vec3 at = clamp((here - low) / (high - low), 0.0, 1.0) * (count - 1.0);
  vec3 there = vec3(channel(at.r, 0), channel(at.g, 1), channel(at.b, 2));
  color = vec4(clamp(mix(here, there, strength), 0.0, 1.0) * c.a, c.a);
}`;

/** A color table laid out on a texture, which has to be wide and high enough for it. */
interface Sheet {
  readonly data: Float32Array;
  readonly width: number;
  readonly height: number;
  /** How many slices of blue are next to each other. */
  readonly across: number;
}

const sheets = new WeakMap<Cube, Sheet>();
/** As wide as every WebGL 2 takes a texture. */
const WIDEST = 2048;

/** The table as a picture: a square of red and green for each blue, next to each other, in rows. */
export function sheetOf(cube: Cube): Sheet {
  const known = sheets.get(cube);
  if (known) return known;
  const { kind, size, table } = cube;
  let sheet: Sheet;
  if (kind === "1d") {
    const width = Math.min(size, WIDEST);
    const height = Math.ceil(size / width);
    const data = new Float32Array(width * height * 4);
    data.set(table);
    sheet = { data, width, height, across: 1 };
  } else {
    const across = Math.ceil(Math.sqrt(size));
    const width = across * size;
    const height = Math.ceil(size / across) * size;
    const data = new Float32Array(width * height * 4);
    for (let blue = 0; blue < size; blue += 1) {
      const left = (blue % across) * size;
      const top = Math.floor(blue / across) * size;
      for (let green = 0; green < size; green += 1) {
        const from = (blue * size + green) * size * 4;
        data.set(table.subarray(from, from + size * 4), ((top + green) * width + left) * 4);
      }
    }
    sheet = { data, width, height, across };
  }
  sheets.set(cube, sheet);
  return sheet;
}

/** 滤镜 LUT: the colors that a table says, between its entries by how close they are. */
export const lut = shadedEffect((run, picture, { values }) => {
  const cube = values["file"] as Cube | undefined;
  const strength = numberOf(values, "strength", 1);
  if (!cube || strength <= 0) {
    copy(run, picture);
    return;
  }
  const { data, width, height, across } = sheetOf(cube);
  const { low, high, size: count } = cube;
  const table = run.table(data, width, height, cube);
  const sheet = [width, height];
  const all = { picture, table, low, high, sheet, count, strength };
  if (cube.kind === "1d") run.finish(CURVES, all);
  else run.finish(TABLE, { ...all, across });
});

const KEY = `${PLAIN}
uniform sampler2D picture;
uniform vec2 size;
uniform vec3 key;
uniform float tolerance, softness, spill;
vec2 chromaOf(vec3 c) {
  return vec2(dot(c, vec3(-0.168736, -0.331264, 0.5)), dot(c, vec3(0.5, -0.418688, -0.081312)));
}
void main() {
  vec4 c = texture(picture, uv);
  vec3 here = plain(c);
  // Video has fewer pixels for colors than for light, so the ones around count as well.
  vec2 chroma = vec2(0.0);
  for (int y = -1; y <= 1; y += 1)
    for (int x = -1; x <= 1; x += 1)
      chroma += chromaOf(plain(texture(picture, uv + vec2(x, y) / size)));
  chroma /= 9.0;
  vec2 wanted = chromaOf(key);
  vec2 way = wanted / max(length(wanted), 0.0001);
  // How far it is from the screen, as a share of how far gray is: that is always 1, however pale the
  // screen, so gray, white and black are never part of one. More of the same color, as where more
  // light falls on the screen, is no further away.
  float reach = max(length(wanted), 0.05);
  vec2 apart = chroma - wanted;
  float beyond = max(dot(apart, way), 0.0);
  float off = length(apart - way * beyond) / (reach + beyond);
  float left = smoothstep(tolerance, tolerance + softness, off);
  // What light of the screen fell on the rest goes: the part of its color that is the color of the
  // screen, more than it has across from it.
  vec2 own = chromaOf(here);
  float along = dot(own, way);
  float across = abs(own.x * way.y - own.y * way.x);
  vec2 gone = way * max(along - across * 0.6, 0.0) * spill;
  here += vec3(-1.402 * gone.y, 0.344136 * gone.x + 0.714136 * gone.y, -1.772 * gone.x);
  color = vec4(clamp(here, 0.0, 1.0) * c.a * left, c.a * left);
}`;

/**
 * From how far off the color of the screen something starts to show, and over how much further it
 * comes to be there, in shares of how far gray is. A shaded or creased part of a screen is up to
 * about 0.45 off what people picked on it, which a tolerance of 0.35 takes along. Gray is always
 * there, whatever people set.
 */
export function keyRange(tolerance: number, softness: number) {
  const gone = 0.9 * (1 - (1 - Math.min(Math.max(tolerance, 0), 1)) ** 1.75);
  const soft = Math.sqrt(Math.min(Math.max(softness, 0), 1));
  return { tolerance: gone, softness: Math.max((1 - gone) * soft, 0.01) };
}

/**
 * 抠绿幕: what is near a color goes, whatever its brightness, so that folds and shade of the screen go
 * as well. `softness` is how far the edge goes over from gone to there, and `spill` how much of the
 * light of the screen comes off the rest.
 */
export const chromaKey = shadedEffect((run, picture, { values }) => {
  const tolerance = numberOf(values, "tolerance");
  if (tolerance <= 0) {
    copy(run, picture);
    return;
  }
  run.finish(KEY, {
    picture,
    key: colorOf(values, "color", [0, 0.69, 0.25]),
    ...keyRange(tolerance, numberOf(values, "softness", 0.2)),
    spill: numberOf(values, "spill", 0.6),
  });
});

const COPY = `
uniform sampler2D picture;
void main() { color = texture(picture, uv); }`;

/** The picture as it is. */
export const copy = (run: ShaderRun, picture: ShaderTexture): void => run.finish(COPY, { picture });
