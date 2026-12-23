import { blurred } from "../shaders.ts";
import { numberOf, share, shaded, smoothstep, swell } from "./code.ts";

const MIX = `
uniform sampler2D from, to;
uniform float before, after;
void main() { color = before * texture(from, uv) + after * texture(to, uv); }`;

const COPY = `
uniform sampler2D picture;
void main() { color = texture(picture, uv); }`;

/**
 * 模糊过渡: out of focus and back, with one side going over into the other while nothing of either is
 * sharp. A clip comes in out of a blur, and goes out into one. `amount` is the widest blur, as a
 * share of the short side of the picture.
 */
const blur = shaded((run, from, to, { progress, use, values, width, height }) => {
  const p = share(progress);
  const after = use === "join" ? smoothstep(0.2, 0.8, p) : share(use === "exit" ? 0 : p * 1.25);
  const before = use === "join" ? 1 - after : share(use === "exit" ? (1 - p) * 1.25 : 0);
  const much = use === "join" ? swell(p) : use === "enter" ? 1 - p : p;
  const sigma = numberOf(values, "amount", 0.04) * Math.min(width, height) * much;
  const mixed = run.step(MIX, { from, to, before, after }, width, height);
  run.finish(COPY, { picture: blurred(run, mixed, sigma) });
});

export default blur;
