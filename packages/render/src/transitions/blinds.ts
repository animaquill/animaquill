import { directionOf, numberOf, regionOnPicture, share, shaded } from "./code.ts";

/** Each slat starts a little after the one before, as a share of the time all of them take. */
const FRAGMENT = `
uniform sampler2D from, to;
uniform vec2 size, start, along;
uniform float progress, slats, slat;
const float LATER = 0.5;
void main() {
  // What a clip paints outside its box, such as a shadow, goes with the slat next to it.
  float place = clamp(dot(uv * size - start, along) / slat, 0.0, slats);
  float which = clamp(floor(place), 0.0, slats - 1.0);
  float open = clamp(progress * (1.0 + LATER) - LATER * which / max(slats - 1.0, 1.0), 0.0, 1.0);
  // The edge of a slat is soft over a pixel, and it closes and opens fully.
  float edge = open * (slat + 1.0);
  float after = clamp(edge - (place - which) * slat, 0.0, 1.0);
  color = mix(texture(from, uv), texture(to, uv), after);
}`;

/** 百叶窗: slats turn over to the side after, one shortly after the other, the way they say. */
const blinds = shaded((run, from, to, frame) => {
  const { progress, values } = frame;
  const box = regionOnPicture(frame);
  const [x, y] = directionOf(values["direction"]);
  const slats = Math.max(Math.round(numberOf(values, "count", 8)), 1);
  run.finish(FRAGMENT, {
    from,
    to,
    along: [x, y],
    // Where the first slat starts: the side the way comes from.
    start: [x < 0 ? box.x + box.width : box.x, y < 0 ? box.y + box.height : box.y],
    slats,
    slat: (x !== 0 ? box.width : box.height) / slats,
    progress: share(progress),
  });
});

export default blinds;
