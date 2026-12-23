import type { ShaderRun, ShaderTexture } from "../shaders.ts";
import { directionOf, numberOf, share, shaded, smoothstep, swell } from "./code.ts";

/**
 * Transitions that move fast: 推近 and 拉远, 旋转缩放, 甩镜头. What moves is smeared along the way it
 * goes, as a camera does it. A smear takes two steps, a long one and a short one over its result,
 * which fills what the long one left out: as smooth as both numbers of samples multiplied. The long
 * one is the one that takes the two sides, as only they go on past the edges of the picture:
 * mirrored, so that no edge shows while they turn or are smaller than the picture.
 */

const MIRROR = `
vec2 mirrored(vec2 at) { at = mod(at, 2.0); return 1.0 - abs(1.0 - at); }
`;

/** Turned and scaled around the middle: by an angle, and by a scale that is given as a logarithm. */
const TURN = `${MIRROR}
uniform vec2 size;
vec2 turned(vec2 at, vec2 move) {
  vec2 off = (at - 0.5) * size;
  float c = cos(move.x), s = sin(move.x);
  off = vec2(c * off.x + s * off.y, c * off.y - s * off.x) * exp(-move.y);
  return 0.5 + off / size;
}
`;

const TURN_BOTH = `${TURN}
uniform sampler2D from, to;
uniform float shift;
uniform vec2 before, after, smear;
void main() {
  color = vec4(0.0);
  for (int at = 0; at < 12; at += 1) {
    vec2 here = turned(uv, smear * ((float(at) + 0.5) / 12.0 - 0.5));
    if (shift < 1.0) color += (1.0 - shift) * texture(from, mirrored(turned(here, before)));
    if (shift > 0.0) color += shift * texture(to, mirrored(turned(here, after)));
  }
  color /= 12.0;
}`;

const TURN_SMEAR = `${TURN}
uniform sampler2D picture;
uniform vec2 smear;
void main() {
  color = vec4(0.0);
  for (int at = 0; at < 12; at += 1)
    color += texture(picture, mirrored(turned(uv, smear * ((float(at) + 0.5) / 12.0 - 0.5) / 12.0)));
  color /= 12.0;
}`;

type Move = readonly [angle: number, scale: number];

function turn(
  run: ShaderRun,
  from: ShaderTexture,
  to: ShaderTexture,
  size: readonly [number, number],
  moves: { readonly before: Move; readonly after: Move; readonly smear: Move },
  shift: number,
): void {
  const both = run.step(TURN_BOTH, { from, to, ...moves, shift }, ...size);
  run.finish(TURN_SMEAR, { picture: both, smear: moves.smear });
}

/** How much larger the side that goes gets, all the way, at an amount of 1. */
const MOST_ZOOM = 5;

/**
 * 推近, 拉远: into the side before until the side after comes out of it, or away from it. Both grow or
 * shrink all the time at one pace, and one goes over into the other in the middle, where it is
 * fastest.
 */
export const zoom = shaded((run, from, to, { progress, values, width, height }) => {
  const p = share(progress);
  const way = values["way"] === "out" ? -1 : 1;
  const amount = Math.log(1 + (MOST_ZOOM - 1) * numberOf(values, "amount", 0.4)) * way;
  const smear: Move = [0, amount * 0.45 * swell(p)];
  turn(
    run,
    from,
    to,
    [width, height],
    { before: [0, amount * p], after: [0, amount * (p - 1)], smear },
    smoothstep(0.3, 0.7, p),
  );
});

/**
 * 旋转缩放: both sides turn all the time at one pace, and come closer in the middle, where one goes
 * over into the other.
 */
export const spin = shaded((run, from, to, { progress, values, width, height }) => {
  const p = share(progress);
  const way = values["turn"] === "left" ? -1 : 1;
  const angle = (numberOf(values, "angle", 90) * Math.PI * way) / 180;
  const closer = 0.45 * swell(p);
  const smear: Move = [angle * 0.35 * swell(p), 0.12 * swell(p)];
  turn(
    run,
    from,
    to,
    [width, height],
    { before: [angle * p, closer], after: [angle * (p - 1), closer], smear },
    smoothstep(0.35, 0.65, p),
  );
});

/** How many pictures go by, the first and the last of which are the two sides as they are. */
const PICTURES = 3;

/**
 * A strip of pictures: the side before, mirrored, the side after mirrored, and the side after.
 * `along` goes the other way than the pictures move.
 */
const STRIP = `
uniform sampler2D from, to;
uniform vec2 along;
uniform float travel, smear;
vec4 strip(float shift) {
  float here = dot(uv - 0.5, along) + 0.5;
  float place = here + travel + shift;
  float tile = floor(place);
  float in_tile = place - tile;
  if (mod(tile, 2.0) > 0.5) in_tile = 1.0 - in_tile;
  if (tile < 1.5) return texture(from, uv + along * (in_tile - here));
  return texture(to, uv + along * (1.0 - in_tile - here));
}
void main() {
  color = vec4(0.0);
  for (int at = 0; at < 16; at += 1) color += strip(smear * ((float(at) + 0.5) / 16.0 - 0.5));
  color /= 16.0;
}`;

const STRIP_SMEAR = `${MIRROR}
uniform sampler2D picture;
uniform vec2 smear;
void main() {
  color = vec4(0.0);
  for (int at = 0; at < 16; at += 1)
    color += texture(picture, mirrored(uv + smear * ((float(at) + 0.5) / 16.0 - 0.5) / 16.0));
  color /= 16.0;
}`;

/** 甩镜头: the camera whips from one side to the other, so fast that everything between is a smear. */
export const whip = shaded((run, from, to, { progress, values, width, height }) => {
  const p = share(progress);
  const [x, y] = directionOf(values["direction"]);
  const along = [-x, -y] as const;
  const length = 0.55 * swell(p);
  const travel = PICTURES * p;
  const strip = run.step(STRIP, { from, to, along, travel, smear: length }, width, height);
  run.finish(STRIP_SMEAR, { picture: strip, smear: [along[0] * length, along[1] * length] });
});
