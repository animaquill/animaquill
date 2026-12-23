/**
 * What a clip shows, written wrong: the error names the field and what that kind of source takes, or
 * the kinds there are, and a kind that nothing plays is not written at all.
 */
import { describe, expect, it } from "vitest";
import { openSample, testHost, toolsOn } from "./test-support.ts";

const at = { timeline: "main", track: "track_music", start: "40", duration: "1" };
const add = (source: unknown) => ({ operations: [{ op: "clip.add", id: "new", ...at, source }] });
const KINDS = '"video", "image", "audio", "scene", "sound", "timeline", "color", "text"';

describe("the source of a clip that does not fit", () => {
  it.each([
    [
      "a field too many",
      { kind: "sound", sound: "impacts", duration: "3" },
      'source: unknown parameter "duration", which goes next to source, not in it. With kind "sound" it takes: kind, sound, output?.',
    ],
    [
      "a field mistyped",
      { kind: "scene", scene: "title", scene_id: "x" },
      'source: unknown parameter "scene_id"; did you mean "scene"? With kind "scene" it takes: kind, scene.',
    ],
    [
      "a field too few",
      { kind: "sound" },
      'source.sound: missing. With kind "sound" it takes: kind, sound, output?.',
    ],
    ["a field of the wrong type", { kind: "sound", sound: 3 }, "source.sound: expected string"],
    ["no kind", { sound: "impacts" }, `source.kind: missing; one of ${KINDS}`],
    [
      "a kind mistyped",
      { kind: "sounds", sound: "impacts" },
      `source.kind: expected one of ${KINDS}, got the string "sounds"; did you mean "sound"?`,
    ],
    [
      "a kind as those of plugins are",
      { kind: "sound.music", sound: "impacts" },
      `source.kind: expected one of ${KINDS}, got the string "sound.music"; did you mean "sound"?`,
    ],
  ])("%s: %j", async (_what, source, says) => {
    const { call, host } = toolsOn();
    await call("aq_timeline_read", { timeline: "main" });
    const result = await call("aq_edit", add(source));
    expect(result.isError).toBe(true);
    expect(result.text).toContain(`\n  ${says}`);
    expect(result.text).toContain("nothing was written");
    expect(host.store()?.getState().timelines["main"]?.clips["new"]).toBeUndefined();
  });

  it("says the same of a clip that gets another source", async () => {
    const { call } = toolsOn();
    await call("aq_object_read", { ids: ["clip_ding"] });
    const change = (source: unknown) => ({
      operations: [{ op: "clip.update", timeline: "main", clip: "clip_ding", changes: { source } }],
    });
    const strange = await call("aq_edit", change({ kind: "audio.music", media: "x" }));
    expect(strange.text).toContain("changes.source.kind: expected one of");
    const more = await call("aq_edit", change({ kind: "sound", sound: "impacts", volume: 1 }));
    expect(more.text).toContain('changes.source: unknown parameter "volume". With kind "sound"');
  });

  it("is an error of the check where it came in from the folder", async () => {
    const store = openSample();
    const source = { kind: "sound.music", sound: "impacts" };
    const added = store.execute({ type: "clip.add", params: { id: "strange", ...at, source } });
    expect(added.ok).toBe(true);
    const { call } = toolsOn(testHost(store));
    const { text } = await call("aq_check_run", { run: "none" });
    expect(text).toMatch(/E unsupported-clip-kind [^\n]*strange/);
  });
});
