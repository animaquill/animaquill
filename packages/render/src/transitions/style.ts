import { numberOf, regionOnPicture, share, shaded, smoothstep, swell } from "./code.ts";

/** Transitions that make something of the picture itself: 像素化, 故障, 漏光. */

const PIXELS = `
uniform sampler2D from, to;
uniform vec2 size;
uniform float cell, before, after;
vec4 both(vec2 at) { return before * texture(from, at) + after * texture(to, at); }
void main() {
  if (cell <= 1.0) { color = both(uv); return; }
  // Cells go out from the middle, so that they stay where they are as they grow.
  vec2 corner = floor((uv * size - 0.5 * size) / cell) * cell + 0.5 * size;
  color = vec4(0.0);
  for (int y = 0; y < 4; y += 1)
    for (int x = 0; x < 4; x += 1)
      color += both((corner + (vec2(x, y) + 0.5) / 4.0 * cell) / size);
  color /= 16.0;
}`;

/** Cells get larger in this many steps, which keeps them still for a few frames each. */
const STEPS = 7;

/**
 * 像素化: the picture falls into cells that get larger until nothing can be told, and out of them
 * comes the side after. `cell` is the largest, as a share of the short side of the picture.
 */
export const pixelate = shaded((run, from, to, { progress, use, values, width, height }) => {
  const p = share(progress);
  const much = use === "join" ? swell(p) : use === "enter" ? 1 - p : p;
  const largest = Math.max(numberOf(values, "cell", 0.08) * Math.min(width, height), 1);
  const step = Math.ceil(much * STEPS - 1e-6) / STEPS;
  const after = use === "join" ? smoothstep(0.35, 0.65, p) : use === "exit" ? 0 : share(p * 2);
  const before = use === "join" ? 1 - after : use === "exit" ? share((1 - p) * 2) : 0;
  run.finish(PIXELS, { from, to, cell: step === 0 ? 1 : largest ** step, before, after });
});

const GLITCH = `
uniform sampler2D from, to;
uniform vec2 size;
uniform float progress, amount, tick, edge, shown;
uniform vec4 box;
float hash(vec2 at) {
  vec3 p = fract(vec3(at.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
vec4 side(vec2 at, float after) {
  return after > 0.5 ? texture(to, at) : texture(from, at);
}
void main() {
  // Bands and blocks are shares of what this works across, and jump as far as it is large.
  vec2 here = (uv - box.xy) / box.zw;
  // Wide bands and thin ones within them, each off to a side for one tick.
  float wide = floor(here.y * 9.0 + 3.0 * hash(vec2(tick, 1.7)));
  float thin = floor(here.y * 54.0);
  float off = 0.0;
  if (hash(vec2(wide, tick)) > 0.45) off += (hash(vec2(wide, tick + 41.0)) - 0.5) * 0.24;
  if (hash(vec2(thin, tick + 7.0)) > 0.72) off += (hash(vec2(thin, tick + 73.0)) - 0.5) * 0.12;
  // A few blocks from somewhere else on the picture.
  vec2 block = floor(here * vec2(8.0, 14.0));
  vec2 jump = vec2(0.0);
  if (hash(block + tick * 3.1) > 0.94)
    jump = (vec2(hash(block + tick), hash(block.yx + tick)) - 0.5) * 0.3;
  vec2 at = fract(uv + (vec2(off, 0.0) + jump) * box.zw * amount);
  // Bands go over to the side after one by one.
  float after = step(0.5, clamp((progress - 0.5) * 1.8 + 0.5, 0.0, 1.0)
    + (hash(vec2(wide * 3.0 + floor(thin / 4.0), tick + 11.0)) - 0.5) * amount * 0.9);
  // A clip on its own shows from the start, more bands of it with every tick, and goes the same way.
  if (edge > 0.0) after = 1.0 - step(shown, hash(vec2(floor(thin / 3.0), tick + 23.0)));
  if (edge > 1.0) after = 1.0 - after;
  float split = (0.004 + 0.016 * hash(vec2(tick, 5.0))) * amount;
  vec4 mid = side(at, after);
  vec4 left = side(at - vec2(split, 0.0), after);
  vec4 right = side(at + vec2(split, 0.0), after);
  color = vec4(left.r, mid.g, right.b, max(mid.a, max(left.a, right.a)));
  // Every other line of an old screen is a little darker.
  float line = mod(floor(uv.y * 270.0), 2.0);
  color.rgb *= 1.0 - 0.16 * amount * line;
}`;

/** How many times a second a glitch changes. */
const TICKS = 14;

/**
 * 故障: bands and blocks jump aside and colors come apart, while one band after the other shows the
 * side after. A clip that comes in or goes out shows in more and more bands of it, until half way,
 * and is itself from then on, less and less off. It changes a few times a second, whatever the
 * frames are, and always the same way.
 */
export const glitch = shaded((run, from, to, frame) => {
  const { progress, time, use, values, width, height } = frame;
  const box = regionOnPicture(frame);
  const p = share(progress);
  const much = use === "join" ? swell(p) ** 0.6 : use === "enter" ? 1 - p : p;
  const amount = numberOf(values, "amount", 0.6) * 1.6 * much;
  run.finish(GLITCH, {
    from,
    to,
    progress: p,
    amount,
    tick: Math.floor(time * TICKS + 1e-6) + 1,
    edge: use === "join" ? 0 : use === "enter" ? 1 : 2,
    shown: share(2 * (use === "exit" ? 1 - p : p)) ** 0.7,
    box: [box.x / width, box.y / height, box.width / width, box.height / height],
  });
});

const LEAK = `
uniform sampler2D from, to;
uniform vec2 size;
uniform float progress, much, after;
uniform vec3 light;
float blob(vec2 at, vec2 where, float wide) {
  vec2 off = (at - where) / wide;
  return exp(-dot(off, off));
}
void main() {
  vec4 base = mix(texture(from, uv), texture(to, uv), after);
  vec2 at = vec2(uv.x * size.x / size.y, uv.y);
  float across = size.x / size.y;
  // Three soft lights, which cross the picture at different paces.
  float glow = blob(at, vec2(across * (-0.35 + 1.5 * progress), 0.25 + 0.2 * progress), 0.62);
  glow += 0.8 * blob(at, vec2(across * (1.3 - 1.25 * progress), 0.95 - 0.35 * progress), 0.5);
  glow += 0.65 * blob(at, vec2(across * (0.1 + 0.75 * progress), 1.1 - 0.9 * progress), 0.42);
  glow = glow * much * 1.15 + pow(much, 3.0) * 0.55;
  // Weak light has the color, and strong light goes over yellow to white, as film does it.
  vec3 hot = light * glow * 1.3 + vec3(1.0, 0.82, 0.45) * pow(glow, 2.2) * 0.75;
  hot = 1.0 - exp(-hot * 1.35);
  vec3 picture = base.rgb;
  float strongest = max(hot.r, max(hot.g, hot.b));
  color = vec4(1.0 - (1.0 - picture) * (1.0 - hot), base.a + (1.0 - base.a) * strongest);
}`;

/** The three parts of a color from 0 to 1. */
export function partsOf(value: unknown, fallback: readonly [number, number, number]) {
  const digits = typeof value === "string" ? /^#([0-9a-f]{6})/i.exec(value)?.[1] : undefined;
  if (!digits) return fallback;
  const number = Number.parseInt(digits, 16);
  return [(number >> 16) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255] as const;
}

/**
 * 漏光: light falls on the film, bright enough in the middle to hide how one side goes over into the
 * other.
 */
export const leak = shaded((run, from, to, { progress, values }) => {
  const p = share(progress);
  run.finish(LEAK, {
    from,
    to,
    progress: p,
    much: swell(p),
    after: smoothstep(0.38, 0.62, p),
    light: partsOf(values["color"], [1, 0.42, 0.1]),
  });
});
