import { blurred, type ShaderTexture } from "../shaders.ts";
import { PLAIN, copy } from "./colors.ts";
import {
  numberOf,
  roomier,
  shadedEffect,
  wordOf,
  type EffectBox,
  type EffectFrame,
  type RoomFrame,
} from "./code.ts";

/**
 * Effects that make something of the picture as a whole: 锐化, 方向模糊, 发光, 颗粒, 像素化, 马赛克, 色差.
 */

const least0 = (value: number) => Math.max(value, 0);
const pixelsOf = (
  { values, pixelRatio }: Pick<EffectFrame, "values" | "pixelRatio">,
  name: string,
): number => least0(numberOf(values, name)) * pixelRatio;

/**
 * Where the picture of the box is on the texture, to its last pixels: what reads past it gets those
 * again, unless something is around the box, which is what is there then.
 */
function edgesOf({ box, grown, width, height }: EffectFrame): readonly number[] {
  const {
    x,
    y,
    width: wide,
    height: high,
  }: EffectBox = grown ? { x: 0, y: 0, width, height } : box;
  return [
    (x + 0.5) / width,
    (y + 0.5) / height,
    (x + wide - 0.5) / width,
    (y + high - 0.5) / height,
  ];
}

const WITHIN = `
uniform vec4 edges;
uniform vec2 size;
vec4 at(sampler2D picture, vec2 where) { return texture(picture, clamp(where, edges.xy, edges.zw)); }
/** How much of a pixel is on what the effect is about: it paints nothing outside of it. */
float within() {
  vec2 half_pixel = 0.51 / size;
  vec2 low = step(edges.xy - half_pixel, uv), high = step(uv, edges.zw + half_pixel);
  return low.x * low.y * high.x * high.y;
}
`;

const SHARPEN = `
uniform sampler2D picture, soft;
uniform float amount;
void main() {
  vec4 c = texture(picture, uv);
  color = vec4(clamp(c.rgb + amount * (c.rgb - texture(soft, uv).rgb), 0.0, c.a), c.a);
}`;

/** 锐化: what a small blur takes away comes on top, which makes edges stand out. */
export const sharpen = shadedEffect((run, picture, frame) => {
  const amount = numberOf(frame.values, "amount");
  if (amount <= 0) return copy(run, picture);
  const soft = blurred(run, picture, Math.max(pixelsOf(frame, "radius"), 0.4));
  run.finish(SHARPEN, { picture, soft, amount });
});

const SMEAR = `${WITHIN}
uniform sampler2D picture;
uniform vec2 smear;
void main() {
  color = vec4(0.0);
  for (int i = 0; i < 16; i += 1)
    color += at(picture, uv + smear * ((float(i) + 0.5) / 16.0 - 0.5));
  color *= within() / 16.0;
}`;

/** 方向模糊: smeared along a line of `distance`, as something that goes by fast. */
export const motionBlur = shadedEffect((run, picture, frame) => {
  const distance = pixelsOf(frame, "distance");
  if (distance <= 0.5) return copy(run, picture);
  const { width, height } = frame;
  const angle = (numberOf(frame.values, "angle") * Math.PI) / 180;
  const smear = [(Math.cos(angle) * distance) / width, (Math.sin(angle) * distance) / height];
  const edges = edgesOf(frame);
  // A short smear first and the long one over it: as smooth as the two numbers of samples together.
  const short = smear.map((part) => part / 16);
  const once = run.step(SMEAR, { picture, edges, smear: short }, width, height);
  run.finish(SMEAR, { picture: once, edges, smear });
});

const BRIGHT = `
uniform sampler2D picture;
uniform float threshold;
void main() {
  vec4 c = texture(picture, uv);
  float light = max(c.r, max(c.g, c.b));
  float much = smoothstep(threshold - 0.12, threshold + 0.18, light);
  color = c * much;
}`;

const GLOW = `${WITHIN}
uniform sampler2D picture, near, far;
uniform vec2 near_sigma, far_sigma;
uniform float amount;
/** How much of what a blur gathers at a place comes from the box, along both sides of it. */
float gathered(vec2 at, vec2 sigma) {
  vec2 low = 1.0 / (1.0 + exp(-1.7 * (at - edges.xy) / sigma));
  vec2 high = 1.0 / (1.0 + exp(-1.7 * (edges.zw - at) / sigma));
  vec2 both = low + high - 1.0;
  return both.x * both.y;
}
void main() {
  vec4 c = texture(picture, uv);
  // Where the picture goes on to the edge of its box, only half as much light would come to the
  // edge as anywhere else, and a clip that fills the frame would look framed: there it counts as
  // if the picture went on. How far that is so goes by the edge around here.
  vec2 here = clamp(uv, edges.xy, edges.zw);
  float solid = 0.0;
  for (int i = 0; i < 8; i += 1)
    solid += at(picture, here + far_sigma * ((float(i) + 0.5) / 4.0 - 1.0) * 1.5).a / 8.0;
  vec4 light = texture(near, uv) * 0.6 / mix(1.0, max(gathered(here, near_sigma), 0.2), solid);
  light += texture(far, uv) * 0.7 / mix(1.0, max(gathered(here, far_sigma), 0.2), solid);
  light *= amount;
  light = 1.0 - exp(-light);
  color = 1.0 - (1.0 - c) * (1.0 - light);
  color.a = max(color.a, max(color.r, max(color.g, color.b)));
}`;

/** How much wider the far light of a glow is than the near one. */
const FAR = 2.6;

/**
 * 发光: what is brighter than `threshold` shines onto what is around it, near and far, also outside
 * the clip box.
 */
export const glow = shadedEffect(
  (run, picture, frame) => {
    const amount = numberOf(frame.values, "amount");
    const radius = pixelsOf(frame, "radius");
    if (amount <= 0 || radius <= 0) return copy(run, picture);
    const { width, height } = frame;
    const threshold = numberOf(frame.values, "threshold", 0.6);
    const bright = run.step(BRIGHT, { picture, threshold }, width / 2, height / 2, true);
    const near = blurred(run, bright, radius / 2 / FAR);
    const far = blurred(run, bright, radius / 2);
    const sigma = (share: number) => [(radius * share) / width, (radius * share) / height];
    run.finish(GLOW, {
      picture,
      near,
      far,
      amount,
      edges: edgesOf({ ...frame, grown: false }),
      near_sigma: sigma(1 / FAR),
      far_sigma: sigma(1),
    });
  },
  (frame: RoomFrame) =>
    numberOf(frame.values, "amount") > 0
      ? roomier(frame.before, Math.ceil(pixelsOf(frame, "radius") * 2.5))
      : frame.before,
);

const GRAIN = `${PLAIN}
uniform sampler2D picture;
uniform vec2 size, start;
uniform float amount, grain, seed;
float hash(vec2 at) {
  vec3 p = fract(vec3(at.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec2 at) {
  vec2 cell = floor(at), in_cell = fract(at);
  in_cell = in_cell * in_cell * (3.0 - 2.0 * in_cell);
  vec2 off = vec2(seed * 17.0, seed * 59.0);
  return mix(mix(hash(cell + off), hash(cell + off + vec2(1, 0)), in_cell.x),
    mix(hash(cell + off + vec2(0, 1)), hash(cell + off + vec2(1, 1)), in_cell.x), in_cell.y);
}
void main() {
  vec4 c = texture(picture, uv);
  vec3 here = plain(c);
  // From the middle of the box, so that the grain is the same however large its picture is.
  vec2 place = (uv * size - start) / grain;
  float film = noise(place) * 0.65 + noise(place * 2.03 + 7.7) * 0.35 - 0.5;
  float light = dot(here, vec3(0.299, 0.587, 0.114));
  // Most in the middle tones, as on film, and little in black and white.
  here += film * amount * (0.25 + 0.75 * 4.0 * light * (1.0 - light)) * 0.9;
  color = vec4(clamp(here, 0.0, 1.0) * c.a, c.a);
}`;

/** How many times a second the grain changes, as film does. */
const GRAINS = 24;

/** 颗粒: the grain of film, another one 24 times a second on the clock of the clip. */
export const grain = shadedEffect((run, picture, frame) => {
  const { values, time, box, pixelRatio } = frame;
  const amount = numberOf(values, "amount");
  if (amount <= 0) return copy(run, picture);
  run.finish(GRAIN, {
    picture,
    amount,
    // Finer than a pixel of a small preview would only be a gray one.
    grain: Math.max(numberOf(values, "size", 2) * pixelRatio, 1),
    start: [box.x + box.width / 2, box.y + box.height / 2],
    // Hashes lose what is behind the point in large numbers, so the seeds go around after a while.
    seed: ((Math.floor(time * GRAINS + 1e-6) % 997) + 997) % 997,
  });
});

const CELLS = `${WITHIN}
uniform sampler2D picture, soft;
uniform vec4 part;
uniform float cell, oval, blurs;
void main() {
  vec4 c = texture(picture, uv);
  vec2 here = uv * size;
  vec2 middle = part.xy, reach = part.zw;
  vec2 off = (here - middle) / max(reach, 0.0001);
  float inside;
  if (oval > 0.5) {
    float far = length(off);
    inside = clamp(0.5 - (far - 1.0) * min(reach.x, reach.y), 0.0, 1.0);
  } else {
    vec2 edge = clamp(0.5 - (abs(here - middle) - reach), 0.0, 1.0);
    inside = edge.x * edge.y;
  }
  vec4 hidden;
  if (blurs > 0.5) hidden = texture(soft, uv);
  else {
    vec2 corner = floor((here - middle) / cell) * cell + middle;
    hidden = vec4(0.0);
    for (int y = 0; y < 4; y += 1)
      for (int x = 0; x < 4; x += 1)
        hidden += at(picture, (corner + (vec2(x, y) + 0.5) / 4.0 * cell) / size);
    hidden *= within() / 16.0;
  }
  color = mix(c, hidden, inside);
}`;

/** The whole picture of the box, or the part of it that a mosaic covers, in cells. */
const cells = (wholeBox: boolean) =>
  shadedEffect((run, picture, frame) => {
    const { values, box } = frame;
    const cell = pixelsOf(frame, "size");
    if (cell <= 1) return copy(run, picture);
    const blurs = !wholeBox && wordOf(values, "style", "cells") === "blur";
    const part = wholeBox
      ? [box.x + box.width / 2, box.y + box.height / 2, box.width, box.height]
      : [
          box.x + numberOf(values, "centerX", 0.5) * box.width,
          box.y + numberOf(values, "centerY", 0.5) * box.height,
          (numberOf(values, "width", 1) * box.width) / 2,
          (numberOf(values, "height", 1) * box.height) / 2,
        ];
    const soft: ShaderTexture = blurs ? blurred(run, picture, cell * 0.8) : picture;
    run.finish(CELLS, {
      picture,
      soft,
      edges: edgesOf(frame),
      part,
      cell,
      oval: !wholeBox && wordOf(values, "shape", "box") === "oval" ? 1 : 0,
      blurs: blurs ? 1 : 0,
    });
  });

/** 像素化: the whole clip in large cells, each one color. */
export const pixelate = cells(true);

/** 马赛克: a part of the clip in cells or out of focus, so that nobody can tell what is there. */
export const mosaic = cells(false);

const ABERRATION = `${WITHIN}
uniform sampler2D picture;
uniform vec2 shift, middle;
uniform float outwards;
void main() {
  vec2 by = outwards > 0.5 ? (uv - middle) * shift : shift;
  vec4 c = at(picture, uv);
  vec4 red = at(picture, uv - by), blue = at(picture, uv + by);
  color = vec4(red.r, c.g, blue.b, max(c.a, max(red.a, blue.a))) * within();
}`;

/** 色差: red and blue come apart, to the sides or from the middle outwards, as in a cheap lens. */
export const aberration = shadedEffect((run, picture, frame) => {
  const { values, box, width, height } = frame;
  const amount = pixelsOf(frame, "amount");
  if (amount <= 0) return copy(run, picture);
  const outwards = wordOf(values, "way", "side") === "out";
  const angle = (numberOf(values, "angle") * Math.PI) / 180;
  // Outwards it is `amount` at the corners of the box.
  const corner = Math.hypot(box.width, box.height) / 2;
  run.finish(ABERRATION, {
    picture,
    edges: edgesOf(frame),
    outwards: outwards ? 1 : 0,
    middle: [(box.x + box.width / 2) / width, (box.y + box.height / 2) / height],
    shift: outwards
      ? [amount / corner, amount / corner]
      : [(Math.cos(angle) * amount) / width, (Math.sin(angle) * amount) / height],
  });
});
