import { ProblemSet, withId } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { fileProblemLine } from "./problems-en.ts";
import { ADVICE, COMMAND, testHost, toolsOn, type TestHost } from "./test-support.ts";

/** Files of the project folder that did not come in, and how faults in a property are said. */

const PATH = "timelines/main/timeline.json";

const atPlace = withId({
  source: "folder",
  severity: "error",
  code: "invalid-document",
  params: {},
  file: PATH,
  place: "tracks.0.clips.2.start",
  detail: "Invalid input: expected string, received number",
});

/** A host whose folder has a file with an error, as the editor reports it. */
function withBrokenFile(): TestHost {
  const host = testHost();
  const problems = new ProblemSet();
  problems.report("folder", "folder", [atPlace]);
  host.problems = () => {
    problems.update(host.store()?.getState());
    return problems;
  };
  return host;
}

describe("a file of the folder that did not come in", () => {
  it("is said with its place", () => {
    expect(fileProblemLine(atPlace)).toMatch(
      /^E invalid-document timelines\/main\/timeline\.json at tracks\.0\.clips\.2\.start: .*expected string/,
    );
    const { place, detail, ...whole } = atPlace;
    expect([place, detail]).toHaveLength(2);
    expect(fileProblemLine({ ...whole, detail: "不是有效的 JSON：x" })).not.toMatch(/\p{sc=Han}/u);
  });

  it("is in the list of aq_check_run", async () => {
    const { text } = await toolsOn(withBrokenFile()).call("aq_check_run");
    expect(text).toContain(`${PATH} at tracks.0.clips.2.start: `);
  });

  it("is said by the changes that go to it, which are not on the disk, and by no others", async () => {
    const { call } = toolsOn(withBrokenFile());
    const note = new RegExp(`^not in the folder yet: ${PATH} has an error on the disk`, "m");
    await call("aq_timeline_read", { timeline: "main" });
    const operations = [{ op: "marker.add", timeline: "main", id: "m_new", time: "1", name: "x" }];
    const dry = await call("aq_edit", { operations, dry_run: true });
    expect(dry.isError, dry.text).toBe(false);
    expect(dry.text).not.toMatch(note);
    const changed = await call("aq_edit", { operations });
    expect(changed.isError, changed.text).toBe(false);
    expect(changed.text).toMatch(note);
    expect(changed.text).toContain("tracks.0.clips.2.start");
    for (const phrase of [...ADVICE, COMMAND]) expect(changed.text).not.toMatch(phrase);
    const other = await call("aq_file_write", { path: "code/a.js", text: "export {};\n" });
    expect(other.isError, other.text).toBe(false);
    expect(other.text).not.toMatch(note);
  });
});

describe("a property that is written wrong", () => {
  const add = (properties: unknown) => ({
    op: "clip.add",
    timeline: "main",
    track: "track_video",
    start: "40",
    duration: "2",
    source: { kind: "color", color: "#000000" },
    properties,
  });

  it.each([
    ["keyframes in place of keys", add({ opacity: { keyframes: [{ time: "0", value: 0 }] } })],
    ["keys of t and v", add({ opacity: { keys: [{ t: "0", v: 0 }] } })],
    [
      "in an edit",
      {
        op: "property.edit",
        timeline: "main",
        edits: [
          {
            owner: { clip: "clip_interview" },
            path: "opacity",
            op: "set",
            value: { keyframes: [] },
          },
        ],
      },
    ],
  ])("comes with how a property is written: %s", async (_, operation) => {
    const { text, isError } = await toolsOn().call("aq_edit", { operations: [operation] });
    expect(isError).toBe(true);
    expect(text).toContain('{"keys":[{"time":"0","value":0},{"time":"1","value":1}]}');
    expect(text).not.toContain("#3366ff");
  });

  it("and another fault with the example of the operation", async () => {
    const { source: _, ...operation } = add({ opacity: 1 });
    const { text } = await toolsOn().call("aq_edit", { operations: [operation] });
    expect(text).toContain("example (ids from a sample project): ");
  });
});
