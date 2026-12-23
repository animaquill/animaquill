import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The colours of the two themes (theme/tokens.css): every colour the light theme needs has a value
 * there, and words are readable on what they are on, as WCAG asks: a contrast of 4.5:1, or 3:1 for
 * large words.
 */

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

function block(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No ${selector} in tokens.css`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const values = new Map<string, string>();
  for (const [, name, value] of body.matchAll(/(--aq-[\w-]+):\s*([^;]+);/g))
    values.set(name as string, (value as string).trim());
  return values;
}

const dark = block(":root");
const light = new Map([...dark, ...block(':root[data-theme="light"]')]);
const THEMES = { dark, light } as const;

/**
 * What is the same in both themes on purpose: the size of words, and what goes on pictures and on
 * colours of their own, which are the same whatever the theme.
 */
const SAME_IN_BOTH =
  /^--aq-(font|size-scale|radius-|on-picture|shade|picture-|cover-(text|shine|backdrop|\d)|tool-|overlay-|timeline-unsynced$)/;

type Rgba = readonly [number, number, number, number];

function parse(value: string): Rgba {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value)?.[1];
  if (!hex) throw new Error(`Not a colour this test reads: ${value}`);
  const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;
  const [r, g, b, a = 255] = (full.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16));
  return [r as number, g as number, b as number, a / 255];
}

/** A colour that lets through some of what is under it, over that. */
function over(top: Rgba, under: Rgba): Rgba {
  const [r, g, b, a] = top;
  const mix = (index: 0 | 1 | 2) => (top[index] ?? 0) * a + (under[index] ?? 0) * (1 - a);
  return a === 1 ? [r, g, b, 1] : [mix(0), mix(1), mix(2), 1];
}

function luminance([r, g, b]: Rgba): number {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: Rgba, b: Rgba): number {
  const [high, low] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** A background: a token, or one over another, as the colour under the pointer over a panel. */
type Surface = string | readonly [top: string, under: string];

function colorOf(theme: Map<string, string>, surface: Surface): Rgba {
  const read = (name: string) => {
    const value = theme.get(`--aq-${name}`);
    if (!value) throw new Error(`No --aq-${name}`);
    return parse(value);
  };
  if (typeof surface === "string") return read(surface);
  const [top, under] = surface;
  return over(read(top), read(under));
}

/** The seven kinds of clips: the bar with the name, the bed under it, the ink of what is on that. */
const CLIPS = ["video", "scene", "image", "text", "voice", "music", "sfx"].map(
  (kind) => `clip-${kind}`,
);

/** Where words of the editor are: its surfaces, and those under the pointer. */
const SURFACES: readonly Surface[] = [
  "bg-chrome",
  "bg-panel",
  "bg-menu",
  "bg-input",
  "bg-raised",
  ["bg-hover", "bg-chrome"],
  ["bg-hover", "bg-panel"],
  ["bg-hover", "bg-menu"],
];

/** The colours words are in, on any of the surfaces. */
const TEXTS = [
  "text",
  "text-strong",
  "text-muted",
  "link",
  "match",
  "warning",
  "warning-text",
  "trial",
  "danger-text",
  "success",
  "local",
  "ai",
];

/** Words on a colour of their own. */
const PAIRS: readonly { text: string; on: Surface; large?: true }[] = [
  { text: "on-accent", on: "accent" },
  { text: "on-accent", on: "accent-hover" },
  { text: "on-accent", on: "accent-active" },
  { text: "on-highlight", on: "highlight" },
  // The other main button, which sets AI to work.
  { text: "on-ai", on: "ai-fill" },
  { text: "on-ai", on: "ai-fill-hover" },
  { text: "on-ai", on: "ai-fill-active" },
  { text: "on-danger", on: "danger" },
  { text: "on-danger", on: "danger-hover" },
  { text: "on-danger", on: "danger-active" },
  // The time at the playhead, and on it.
  { text: "now", on: "bg-panel" },
  { text: "on-now", on: "now" },
  // What is pressed, chosen or open is neutral, with strong words on it.
  { text: "text-strong", on: "bg-control" },
  { text: "text-strong", on: "bg-control-hover" },
  { text: "text-strong", on: "bg-control-active" },
  { text: "text-strong", on: "bg-selected" },
  { text: "text-strong", on: "bg-segment" },
  { text: "text", on: "bg-control" },
  // The words a search found, on the option of the palette that is chosen.
  { text: "on-highlight", on: ["match-chosen", "highlight"] },
  { text: "on-knob", on: "on" },
  { text: "tip-text", on: "tip" },
  { text: "tip-muted", on: "tip" },
  { text: "text-strong", on: ["danger-soft", "bg-panel"] },
  // AI says what it does in its own colour, which has to be as readable as words.
  { text: "ai", on: "bg-panel" },
  { text: "ai", on: "bg-raised" },
  { text: "ai", on: "bg-chrome" },
  { text: "ai", on: ["ai-soft", "bg-panel"] },
  { text: "ai", on: ["ai-soft", "bg-raised"] },
  ...CLIPS.map((clip) => ({ text: "on-clip", on: clip })),
  { text: "on-trial", on: "trial" },
  { text: "on-alert", on: "alert" },
  { text: "on-muted", on: "muted" },
  { text: "on-ai", on: "overlay-ai" },
  { text: "on-solo", on: "solo" },
  { text: "found-text", on: "star" },
  { text: "chip-text", on: ["bg-chip", "bg-input"] },
  { text: "chip-text", on: ["bg-chip", "bg-panel"] },
  { text: "chip-text", on: ["bg-chip", "bg-raised"] },
  { text: "text", on: ["you-soft", "bg-panel"] },
  { text: "text", on: ["warning-soft", "bg-panel"] },
  { text: "timeline-label", on: "timeline-lane" },
  { text: "timeline-label", on: "timeline-background" },
  { text: "timeline-label", on: "timeline-ruler" },
  { text: "timeline-section-text", on: "timeline-section" },
  { text: "timeline-section-text", on: "timeline-section-alt" },
  { text: "on-picture", on: "timeline-unsynced" },
];

const nameOf = (surface: Surface) =>
  typeof surface === "string" ? surface : `${surface[0]} over ${surface[1]}`;

function belowIn(theme: Map<string, string>): string[] {
  const all = [
    ...TEXTS.flatMap((text) => SURFACES.map((on) => ({ text, on, large: false }))),
    ...PAIRS.map((pair) => ({ ...pair, large: pair.large === true })),
  ];
  const below: string[] = [];
  for (const { text, on, large } of all) {
    const background = colorOf(theme, on);
    const ratio = contrast(over(colorOf(theme, text), background), background);
    if (ratio < (large ? 3 : 4.5)) below.push(`${text} on ${nameOf(on)}: ${ratio.toFixed(2)}`);
  }
  return below;
}

/** Everything a line of people, of AI or of the playhead goes over. */
const GROUNDS = [
  "bg-bed",
  "bg-chrome",
  "bg-panel",
  "bg-stage",
  "bg-menu",
  "bg-raised",
  "bg-input",
  "bg-control",
  "bg-selected",
  "bg-segment",
  "timeline-lane",
  "timeline-lane-locked",
  "timeline-ruler",
  "timeline-background",
  ...CLIPS.flatMap((clip) => [clip, `${clip}-bed`]),
];

/**
 * What is no word but has to be seen at once, as WCAG asks of parts of an interface (3:1): the
 * frame around what records automatic keys, on the panels it goes around and on the picture, the
 * meters of the mixer, and the marks of people and of AI.
 */
const MARKS: readonly { mark: string; on: Surface }[] = [
  { mark: "recording", on: "bg-panel" },
  { mark: "recording", on: "bg-chrome" },
  { mark: "recording", on: "timeline-background" },
  { mark: "recording", on: "picture-backdrop" },
  { mark: "on-recording", on: "recording" },
  // The dark line inside it, on the frame itself and on a picture as red as the frame.
  { mark: "recording-edge", on: "recording" },
  // The meters of the mixer, green, yellow and red, and the clip light, on their bed.
  { mark: "meter-low", on: "meter-bed" },
  { mark: "meter-mid", on: "meter-bed" },
  { mark: "meter-high", on: "meter-bed" },
  // The frame around what people chose and the ring of the focus, and the lines of AI, on all of it.
  ...["you", "ai"].flatMap((mark) => GROUNDS.map((on) => ({ mark, on }))),
  // The two main buttons say where they are: the one that sets AI to work, by its edge.
  { mark: "accent", on: "bg-panel" },
  { mark: "accent", on: "bg-menu" },
  // Waveforms and lines on clips.
  ...CLIPS.map((clip) => ({ mark: `${clip}-ink`, on: `${clip}-bed` })),
  { mark: "on", on: "bg-panel" },
  { mark: "on", on: "off" },
  { mark: "switch-knob", on: "off" },
  { mark: "border-strong", on: "bg-panel" },
  { mark: "timeline-key", on: "timeline-lane" },
  { mark: "timeline-curve", on: "timeline-lane" },
  { mark: "timeline-marked", on: "timeline-ruler" },
];

function unclearIn(theme: Map<string, string>): string[] {
  return MARKS.flatMap(({ mark, on }) => {
    const background = colorOf(theme, on);
    const ratio = contrast(over(colorOf(theme, mark), background), background);
    return ratio < 3 ? [`${mark} on ${nameOf(on)}: ${ratio.toFixed(2)}`] : [];
  });
}

/** Lines that have one more colour along them, where one of the two has to be clear. */
const EDGED: readonly { mark: string; edge: string; on: readonly string[] }[] = [
  { mark: "now", edge: "now-edge", on: GROUNDS },
  { mark: "ai-fill", edge: "ai-edge", on: ["bg-panel", "bg-menu", "bg-raised", "bg-input"] },
];

function lostIn(theme: Map<string, string>): string[] {
  return EDGED.flatMap(({ mark, edge, on }) =>
    on.flatMap((surface) => {
      const background = colorOf(theme, surface);
      const best = Math.max(
        ...[mark, edge].map((name) => contrast(over(colorOf(theme, name), background), background)),
      );
      return best < 3 ? [`${mark} on ${surface}: ${best.toFixed(2)}`] : [];
    }),
  );
}

describe("the themes", () => {
  it("give every colour of the editor a value of its own in the light theme", () => {
    const own = block(':root[data-theme="light"]');
    const missing = [...dark.keys()].filter((name) => !SAME_IN_BOTH.test(name) && !own.has(name));
    expect(missing).toEqual([]);
    // And nothing there that the dark theme does not have, which would be a typo.
    expect([...own.keys()].filter((name) => !dark.has(name))).toEqual([]);
  });

  for (const [name, theme] of Object.entries(THEMES))
    it(`keep words readable in the ${name} theme`, () => {
      expect(belowIn(theme)).toEqual([]);
    });

  for (const [name, theme] of Object.entries(THEMES))
    it(`make frames, meters and the marks of people and AI clear in the ${name} theme`, () => {
      expect(unclearIn(theme)).toEqual([]);
      expect(lostIn(theme)).toEqual([]);
      // The playhead against its own dark edge, which is what is always beside it.
      expect(contrast(colorOf(theme, "now"), colorOf(theme, "now-edge"))).toBeGreaterThan(3);
    });

  it("has no colour in the greys of the editor", () => {
    const greys = /^--aq-(bg-|border|text|you|accent|on$|off$|tip|scale|control)/;
    for (const theme of Object.values(THEMES))
      for (const [name, value] of theme) {
        if (!greys.test(name) || !value.startsWith("#")) continue;
        const [r, g, b] = parse(value);
        expect([name, r === g && g === b]).toEqual([name, true]);
      }
  });
});
