import type { ShaderRun, ShaderTexture } from "../shaders.ts";
import { directionOf, numberOf, share, shaded, smoothstep, swell } from "./code.ts";

/**
 * Transitions that move fast: 推近 and 拉远, 旋转缩放, 甩镜头. What moves is smeared along the way it
 * goes, as a camera does it. A smear takes two steps, a long one and a short one over its result,
 * which fills what the long one left out: as smooth as both numbers of samples multiplied. The long
 * one is the one that takes the two sides, as only they go on past the edges of the picture:
 * mirrored where they reach it, so that no edge shows while they are smaller than the picture, and
 * nothing where they end before it, so that there is one of a cut-out and no more.
 */

const MIRROR = `
vec2 mirrored(vec2 at) { at = mod(at, 2.0); return 1.0 - abs(1.0 - at); }
vec4 endless(sampler2D side, vec2 at) {
  vec4 c = texture(side, mirrored(at));
  vec2 edge = clamp(at, 0.0, 1.0);
  return edge == at ? c : c * texture(side, edge).a;
}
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
    if (shift < 1.0) color += (1.0 - shift) * endless(from, turned(here, before));
    if (shift > 0.0) color += shift * endless(to, turned(here, after));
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

/** The samples of both steps of a smear together reach this much further than the first alone. */
const REACH = 13 / 12;

/**
 * How much larger a picture has to be that turned by up to this angle, either way, for its corners
 * to stay outside. It is most at the angle of the diagonal, and does not go back after that, so
 * that a picture that turns far does not come and go.
 */
export function coverScale(angle: number, width: number, height: number): number {
  const wide = Math.max(width / height, height / width);
  const at = Math.min(Math.abs(angle), Math.atan(wide));
  return Math.cos(at) + wide * Math.sin(at);
}

/**
 * 旋转缩放: both sides turn all the time at one pace, one goes over into the other in the middle, and
 * they come as close as it takes for no corner of them to show.
 */
export const spin = shaded((run, from, to, { progress, values, width, height }) => {
  const p = share(progress);
  const way = values["turn"] === "left" ? -1 : 1;
  const angle = (numberOf(values, "angle", 90) * Math.PI * way) / 180;
  const smear: Move = [angle * 0.5 * swell(p), 0.12 * swell(p)];
  const turnedBy = (by: number): Move => {
    const most = Math.abs(by) + (Math.abs(smear[0]) / 2) * REACH;
    return [by, Math.log(coverScale(most, width, height)) + (smear[1] / 2) * REACH];
  };
  turn(
    run,
    from,
    to,
    [width, height],
    { before: turnedBy(angle * p), after: turnedBy(angle * (p - 1)), smear },
    smoothstep(0.35, 0.65, p),
  );
});

/** How many pictures go by, the first and the last of which are the two sides as they are. */
const PICTURES = 3;

/**
 * A strip of pictures: the side before, mirrored, the side after mirrored, and the side after.
 * `along` goes the other way than the pictures move. The mirrored ones are there where the side
 * reaches the edge that they start at.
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
  if (tile < 1.5) {
    vec4 c = texture(from, uv + along * (in_tile - here));
    return tile < 0.5 ? c : c * texture(from, uv + along * (1.0 - here)).a;
  }
  vec4 c = texture(to, uv + along * (1.0 - in_tile - here));
  return tile > 2.5 ? c : c * texture(to, uv - along * here).a;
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
