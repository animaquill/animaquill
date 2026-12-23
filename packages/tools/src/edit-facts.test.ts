import { describe, expect, it } from "vitest";
import { toolsOn } from "./test-support.ts";

/**
 * What aq_edit refuses and says where a model goes wrong without an error otherwise.
 */

describe("aq_edit", () => {
  it("refuses a clip of AI on an asset that the project does not have, naming similar ones", async () => {
    const { call } = toolsOn();
    await call("aq_timeline_read");
    const add = await call("aq_edit", {
      operations: [
        {
          op: "clip.add",
          timeline: "main",
          track: "track_video",
          start: "31",
          duration: "2",
          source: { kind: "image", media: { asset: "logo_typo" } },
        },
      ],
    });
    expect(add.isError).toBe(true);
    expect(add.text).toContain(
      "error not-found in operations[0] (clip.add): There is no asset logo_typo in the project.",
    );
    expect(add.text).toMatch(/similar: logo\b/);
    expect(add.text).toContain("nothing was written");
  });

  it("refuses another source on an asset that the same batch removes", async () => {
    const { call } = toolsOn();
    await call("aq_object_read", { ids: ["clip_idea", "font-sans"] });
    const result = await call("aq_edit", {
      operations: [
        { op: "asset.remove", asset: "font-sans" },
        {
          op: "clip.update",
          timeline: "main",
          clip: "clip_idea",
          changes: { source: { kind: "image", media: { asset: "font-sans" } } },
        },
      ],
    });
    expect(result.text).toMatch(/^error not-found in operations\[1\] \(clip.update\)/);
  });

  it("says the parameters an effect has when one is not", async () => {
    const { call } = toolsOn();
    await call("aq_timeline_read");
    const result = await call("aq_edit", {
      operations: [
        {
          op: "effect.add",
          timeline: "main",
          clip: "clip_logo",
          type: "blur",
          values: { amount: 5 },
        },
      ],
    });
    expect(result.text).toContain("There is no effect parameter amount.");
    expect(result.text).toContain("parameters of blur: radius, edge");
  });

  it("names a value that does not fit once, and says an audio track", async () => {
    const { call, caller } = toolsOn();
    await call("aq_timeline_read");
    const value = await call("aq_edit", {
      operations: [
        {
          op: "property.edit",
          timeline: "main",
          edits: [{ owner: { clip: "clip_title" }, path: "opacity", op: "set", value: 2 }],
        },
      ],
    });
    expect(value.text).toContain("opacity cannot be more than 1.");
    expect(value.text).not.toContain("opacity opacity");
    caller.beginAnswer();
    const effect = await call("aq_edit", {
      operations: [{ op: "effect.add", timeline: "main", clip: "clip_voice", type: "blur" }],
    });
    expect(effect.text).toContain("not on a clip on an audio track;");
  });

  it("gives a join without duration the default length of its transition", async () => {
    const { call } = toolsOn();
    await call("aq_timeline_read");
    await call("aq_edit", {
      operations: [
        {
          op: "join.add",
          timeline: "main",
          id: "join_x",
          from: "clip_interview",
          to: "clip_logo",
          type: "dip",
        },
      ],
    });
    const read = await call("aq_object_read", { ids: ["join_x"] });
    expect(read.text).toContain('"duration":"0.5"');
  });

  it("says where a moved track is, by the track in front of it, not by a number", async () => {
    const { call, caller } = toolsOn();
    await call("aq_timeline_read");
    const behind = await call("aq_edit", {
      operations: [
        { op: "track.move", timeline: "main", track: "track_captions", before: "track_video" },
      ],
    });
    expect(behind.text).toContain(
      'track_captions "字幕": position in front of all→behind track_video',
    );
    expect(behind.text).not.toMatch(/order -?\d/);
    caller.beginAnswer();
    const front = await call("aq_edit", {
      operations: [{ op: "track.move", timeline: "main", track: "track_captions" }],
    });
    expect(front.text).toContain("position behind track_video→in front of all");
  });
});

describe("the page of an operation", () => {
  it("says a parameter once where the manual goes on from the words of the schema", async () => {
    const { call } = toolsOn();
    const page = (await call("aq_guide", { topic: "ops/clip.split" })).text;
    expect(page).toContain(
      "- keep (list of string, optional): Linked clip ids that stay whole and keep their link.",
    );
    expect(page).not.toContain("stay whole. Linked");
  });

  it("says that a dissolve within one take does not show, and nothing of one that does", async () => {
    const { call } = toolsOn();
    await call("aq_timeline_read");
    const take = (id: string, start: string, offset: string) => ({
      op: "clip.add",
      timeline: "main",
      id,
      track: "track_take",
      start,
      duration: "2",
      offset,
      source: { kind: "video", media: { asset: "interview" } },
    });
    const join = (type: string, id: string, from: string, to: string) => ({
      op: "join.add",
      timeline: "main",
      id,
      from,
      to,
      type,
      duration: "0.5",
    });
    const result = await call("aq_edit", {
      operations: [
        { op: "track.add", timeline: "main", id: "track_take", kind: "video" },
        take("one", "0", "1"),
        take("two", "2", "3"),
        take("three", "4", "5"),
        // Some of the take is left out before this one.
        take("four", "6", "9"),
        join("fade", "j_same", "one", "two"),
        join("push", "j_moves", "two", "three"),
        join("fade", "j_jump", "three", "four"),
      ],
    });
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain(
      "join j_same does not show: one and two are one take that goes straight on over the cut at 2",
    );
    expect(result.text).not.toContain("join j_moves does not show");
    expect(result.text).not.toContain("join j_jump does not show");
  });

  it("labels a new audio track with a role, and says that a video track has none", async () => {
    const { call, host } = toolsOn();
    await call("aq_timeline_read");
    const add = (kind: string) =>
      call("aq_edit", {
        operations: [{ op: "track.add", timeline: "main", id: `t_${kind}`, kind, role: "voice" }],
      });
    expect((await add("audio")).isError).toBe(false);
    expect(host.store()?.getState().timelines.main?.tracks.t_audio).toMatchObject({
      role: "voice",
    });
    expect((await add("video")).text).toMatch(/^error invalid-value/);
  });
});

describe("aq_file_edit", () => {
  const path = "code/a.js";
  const wrote = async () => {
    const tools = toolsOn();
    await tools.call("aq_file_write", { path, text: "const a = 1;\n" });
    return tools.call;
  };

  it("shows how a call looks when one does not fit", async () => {
    const call = await wrote();
    const wrong = await call("aq_file_edit", { path, edits: "a = 1 -> a = 2" });
    expect(wrong.text).toMatch(/^error invalid-params/);
    expect(wrong.text).toContain('{"path":"scenes/title/main.js","edits":[{"old_text":');
    // A failed change holds back those after it, so this one is for another caller.
    const again = await wrote();
    const same = await again("aq_file_edit", {
      path,
      edits: [{ old_text: "a = 1", new_text: "a = 1" }],
    });
    expect(same.text).toMatch(/^error no-change/);
    expect(same.text).toContain('{"path":"scenes/title/main.js","edits":[{"old_text":');
  });

  it("takes one replacement without the list around it", async () => {
    const call = await wrote();
    const one = await call("aq_file_edit", { path, old_text: "a = 1", new_text: "a = 2" });
    expect(one.isError, one.text).toBe(false);
  });
});
