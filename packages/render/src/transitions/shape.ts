import { numberOf, regionOf, share, shaded } from "./code.ts";

/** Which number each shape has in the shader. */
const SHAPES: Readonly<Record<string, number>> = { circle: 0, heart: 1, star: 2, diamond: 3 };

/**
 * How far a pixel is from the edge of a shape that holds a circle of `radius`, less than 0 inside.
 * The heart and the star after Inigo Quilez (MIT), https://iquilezles.org/articles/distfunctions2d/
 */
const FRAGMENT = `
uniform sampler2D from, to;
uniform vec2 size, center;
uniform vec4 box;
uniform float shape, radius, soft, inverse;
float dot2(vec2 v) { return dot(v, v); }
float heart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot2(p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
  return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float star(vec2 p, float inner) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= 1.0;
  vec2 ba = inner * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, 1.0);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float distanceTo(vec2 off) {
  if (shape < 0.5) return length(off) - radius;
  if (radius <= 0.0) return length(off);
  // The y of these goes up. The number is how large a circle fits in each.
  if (shape < 1.5) return heart(vec2(off.x, -off.y) * 0.38 / radius + vec2(0.0, 0.55)) * radius / 0.38;
  if (shape < 2.5) return star(vec2(off.x, -off.y) * 0.42 / radius, 0.45) * radius / 0.42;
  return (abs(off.x) + abs(off.y)) / sqrt(2.0) - radius;
}
void main() {
  // What a clip paints outside its box, such as a shadow, goes with the edge of the box next to it.
  vec2 at = clamp(uv * size, box.xy, box.zw);
  float inside = clamp(0.5 - distanceTo(at - center) / soft, 0.0, 1.0);
  if (radius <= 0.0) inside = 0.0;
  float after = inverse > 0.5 ? 1.0 - inside : inside;
  color = mix(texture(from, uv), texture(to, uv), after);
}`;

/**
 * 形状展开: the side after shows in a shape that grows from a point until it holds everything, and a
 * clip that goes out is left in one that gets smaller. The point is a share of the picture, and at
 * the edge of a clip one of its box.
 */
const shape = shaded((run, from, to, frame) => {
  const { progress, use, values, width, height } = frame;
  const box = regionOf(frame);
  const center = [
    box.x + numberOf(values, "centerX", 0.5) * box.width,
    box.y + numberOf(values, "centerY", 0.5) * box.height,
  ] as const;
  const soft = Math.max(numberOf(values, "softness", 0.01) * Math.min(width, height), 1.5);
  const left = Math.max(Math.abs(center[0] - box.x), Math.abs(box.x + box.width - center[0]));
  const high = Math.max(Math.abs(center[1] - box.y), Math.abs(box.y + box.height - center[1]));
  const p = share(use === "exit" ? 1 - progress : progress);
  run.finish(FRAGMENT, {
    from,
    to,
    center,
    box: [box.x, box.y, box.x + box.width, box.y + box.height],
    shape: SHAPES[String(values["shape"])] ?? 0,
    radius: p <= 0 ? 0 : p * (Math.hypot(left, high) + soft) - soft / 2,
    soft,
    inverse: use === "exit" ? 1 : 0,
  });
});

export default shape;
