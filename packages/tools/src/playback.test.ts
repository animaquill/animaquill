import { ProblemSet, withId } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { ADVICE, testHost, toolsOn } from "./test-support.ts";
import type { PlaybackFacts, ToolHost } from "./types.ts";

const checking = (facts: PlaybackFacts | undefined) => {
  const host: ToolHost = { ...testHost(), playback: () => facts };
  return toolsOn(host).call;
};

const FACTS: PlaybackFacts = {
  timeline: "main",
  stretches: [
    {
      from: 12,
      to: 18,
      frames: { drawn: 12, asked: 30 },
      causes: [
        { kind: "scene", scene: "star-sky", clip: "clip_sky", drawn: 21, wanted: 30 },
        { kind: "decode", asset: "sky", clip: "clip_video" },
        { kind: "draw", clip: "clip_text" },
        { kind: "draw" },
      ],
    },
    {
      from: 20.5,
      to: 24,
      causes: [
        { kind: "missing", asset: "song", clip: "clip_song" },
        { kind: "undecodable", asset: "old", clip: "clip_old" },
        { kind: "stopped", scene: "title", clip: "clip_title" },
      ],
    },
  ],
  unplayed: [
    { from: 18, to: 20 },
    { from: 24, to: 40 },
  ],
  unclear: [{ from: 0, to: 1 }],
};

const playbackOf = (text: string) => {
  const lines = text.split("\n");
  const at = lines.findIndex((line) => line.startsWith("playback of"));
  return at < 0 ? [] : lines.slice(at);
};

describe("how the timeline played, in aq_check_run", () => {
  it("names what is to blame for each stretch, and what nobody played yet", async () => {
    const { text } = await checking(FACTS)("aq_check_run");
    const lines = playbackOf(text);
    expect(lines).toEqual([
      "playback of timeline main in the preview:",
      "  12-18 s: scene star-sky drew 21 of 30 frames a second in the preview (clip clip_sky)",
      "  12-18 s: the preview showed 12 of 30 frames a second: decoding asset sky is too slow (clip clip_video)",
      "  12-18 s: the preview showed 12 of 30 frames a second: drawing clip clip_text is too slow",
      "  12-18 s: the preview showed 12 of 30 frames a second: drawing the picture is too slow, with no single clip behind it",
      "  20.5-24 s: asset song does not play: its file is missing (clip clip_song)",
      "  20.5-24 s: asset old does not play: this browser cannot decode its file (clip clip_old)",
      "  20.5-24 s: scene title stopped running (clip clip_title)",
      "  not played yet: 18-20 s, 24-40 s",
      "  played but not measured (playing had just started, or the editor was held up): 0-1 s",
      '  what costs time in a scene: aq_guide topic "howto/scene-performance"',
    ]);
    for (const advice of ADVICE) expect(lines.join("\n")).not.toMatch(advice);
  });

  it("does not say again what the problems say of a scene that stopped", async () => {
    const problems = new ProblemSet({ reports: ["runtime"] });
    const threw = withId({
      source: "runtime",
      severity: "error",
      code: "scene-error",
      params: {},
      subject: { kind: "scene", id: "title" },
      file: "scenes/title/index.html",
      detail: "TypeError: x is not a function",
    });
    problems.report("runtime", "scenes", [threw]);
    const [, stopped] = FACTS.stretches;
    const only = stopped?.causes.filter(({ kind }) => kind === "stopped") ?? [];
    const facts = {
      ...FACTS,
      stretches: [{ from: 20.5, to: 24, causes: only }],
      unplayed: [],
      unclear: [],
    };
    const host: ToolHost = { ...testHost(), problems: () => problems, playback: () => facts };
    const { text } = await toolsOn(host).call("aq_check_run");
    expect(text).toContain("scene-error");
    expect(playbackOf(text)).toEqual([
      "playback of timeline main in the preview: no dropped frames seen besides the scenes that stopped, listed above",
    ]);
  });

  it("says when nothing went wrong", async () => {
    const { text } = await checking({
      timeline: "main",
      stretches: [],
      unplayed: [],
      unclear: [],
    })("aq_check_run");
    expect(playbackOf(text)).toEqual([
      "playback of timeline main in the preview: no dropped frames seen",
    ]);
  });

  it("keeps long lists short", async () => {
    const stretches = Array.from({ length: 25 }, (_, at) => ({
      from: at * 2,
      to: at * 2 + 1,
      causes: [{ kind: "draw" as const }],
    }));
    const facts = { timeline: "main", stretches, unplayed: [], unclear: [] };
    const { text } = await checking(facts)("aq_check_run");
    const lines = playbackOf(text);
    expect(lines).toHaveLength(22);
    expect(lines.at(-1)).toBe("  5 more stretches after 39 s");
  });

  it("is left out where only some problems are asked for, and where nothing plays", async () => {
    const call = checking(FACTS);
    for (const args of [
      { subject: "clip_logo" },
      { severity: ["error"] },
      { checks: ["format"] },
    ]) {
      expect(playbackOf((await call("aq_check_run", args)).text)).toEqual([]);
    }
    expect(playbackOf((await checking(undefined)("aq_check_run")).text)).toEqual([]);
    expect(playbackOf((await toolsOn().call("aq_check_run")).text)).toEqual([]);
  });
});
