import { BUILT_IN_PROPERTIES, EFFECT_TYPES } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { OTHER_NAMES, meantOperation, meantParameter, meantProperty } from "./other-names.ts";
import { AI_OPERATIONS } from "./schema.ts";
import { toolsOn } from "./test-support.ts";

const NAMES = AI_OPERATIONS.map(({ name }) => name);

describe("names of other tools", () => {
  it.each([
    ["text.fontSize", "text.size"],
    ["fontSize", "text.size"],
    ["style.fontSize", "text.size"],
    ["text.fontFamily", "text.font"],
    ["text.fontWeight", "text.weight"],
    ["text.lineHeight ", "text.lineHeight"],
    ["text.letterSpacing", "text.spacing"],
    ["text.textAlign", "text.align"],
    ["text.strokeWidth", "text.stroke.width"],
    ["text.backgroundColor", "text.background.color"],
    ["text.shadowBlur", "text.shadow.blur"],
    ["text.position", "text.place"],
    ["x", "transform.x"],
    ["position.x", "transform.x"],
    ["transform.left", "transform.x"],
    ["transform.scaleX", "transform.scale"],
    ["transform.rotate", "transform.rotation"],
    ["transform.anchorPoint", "transform.anchorX"],
    ["transform.opacity", "opacity"],
    ["alpha", "opacity"],
    ["mix-blend-mode", "blend"],
    ["object-fit", "fit"],
    ["volume", "audio.volume"],
    ["audio.gain", "audio.volume"],
    ["pan", "audio.pan"],
  ])("lead from the property %s to %s", (path, ours) => {
    expect(meantProperty(path)).toMatch(
      new RegExp(`^did you mean ${ours.replaceAll(".", String.raw`\.`)}(?![\\w.])`),
    );
  });

  it.each([
    ["speed", "clip.setSpeed"],
    ["playbackRate", "clip.setSpeed"],
    ["blur", 'effect.add with type "blur"'],
    ["borderRadius", 'effect.add with type "round"'],
    ["filter.brightness", 'effect.add with type "brightness"'],
    ["fadeIn", "enter and exit"],
    ["zIndex", "track.move"],
    ["text.content", "source.text"],
  ])("lead from the property %s to what does it: %s", (path, does) => {
    expect(meantProperty(path)).toContain(does);
  });

  it("say nothing of a name that is like none", () => {
    expect(meantProperty("nonsense")).toBeUndefined();
    expect(meantOperation("zzzz.qqqq", NAMES)).toBeUndefined();
  });

  it.each([
    ["transition.add", "join.add"],
    ["caption.style", "text.style"],
    ["clip.speed", "clip.setSpeed"],
    ["track.create", "track.add"],
    ["clip.delete", "clip.remove"],
    ["keyframe.add", "property.edit"],
    ["clip.splitt", "clip.split"],
  ])("lead from the operation %s to %s", (op, ours) => {
    expect(meantOperation(op, NAMES)).toBe(ours);
  });

  it("lead from a parameter to the one that fits there", () => {
    expect(meantParameter("length", ["start", "duration"])).toBe("duration");
    expect(meantParameter("position", ["at", "name"])).toBe("at");
    expect(meantParameter("oldString", ["old_text", "new_text"])).toBe("old_text");
    expect(meantParameter("fadeIn", ["enter", "exit"])).toBe("enter");
    expect(meantParameter("length", ["name"])).toBeUndefined();
  });

  it("only lead to what there is", () => {
    const wrong: string[] = [];
    for (const said of OTHER_NAMES.properties) {
      for (const [, path = ""] of said.matchAll(/\b((?:transform|text|audio)\.[\w.]*\w)/g))
        if (!Object.hasOwn(BUILT_IN_PROPERTIES, path)) wrong.push(path);
      const [, type] = /with type "([\w-]+)"/.exec(said) ?? [];
      if (type !== undefined && !EFFECT_TYPES.includes(type)) wrong.push(type);
      const [, op] = /\b((?:clip|track|effect)\.[a-z]\w*)/.exec(said) ?? [];
      if (op !== undefined && !NAMES.includes(op)) wrong.push(op);
    }
    for (const op of OTHER_NAMES.operations) if (!NAMES.includes(op)) wrong.push(op);
    // The words of a text are in its source, which is no property.
    expect(wrong.filter((name) => name !== "text.it")).toEqual([]);
  });

  it("are what the errors of aq_edit say", async () => {
    const { call } = toolsOn();
    await call("aq_timeline_read");
    const edit = async (operation: object) =>
      (await call("aq_edit", { operations: [operation] })).text;
    const set = { owner: { clip: "clip_title" }, path: "text.fontSize", op: "set", value: 80 };
    expect(await edit({ op: "property.edit", timeline: "main", edits: [set] })).toContain(
      "did you mean text.size?",
    );
    expect(await edit({ op: "caption.style", timeline: "main" })).toContain("text.style");
    expect(await edit({ op: "section.add", timeline: "main", length: "3", name: "End" })).toContain(
      "duration",
    );
  });
});
