import type { ChatEntry } from "@animaquill/agent";
import { describe, expect, it } from "vitest";
import {
  checkWords,
  othersOfTurn,
  problemsLeft,
  problemsOfTurn,
  summaryOf,
  placesOf,
  saidOf,
} from "./summary.ts";

let calls = 0;
const edit = (data: Record<string, unknown>, name = "aq_edit", ok = true): ChatEntry => ({
  role: "tool",
  call: `c${++calls}`,
  name,
  ok,
  text: "",
  at: calls,
  data,
});

describe("the summary of a turn", () => {
  it("takes each field from before the first change to after the last", () => {
    const summary = summaryOf([
      edit({
        summary: "Rename the title",
        changes: [
          {
            kind: "clip",
            id: "clip_title",
            timeline: "main",
            change: "changed",
            fields: [{ path: "name", before: "标题", after: "A" }],
          },
        ],
      }),
      edit({
        summary: "And again",
        changes: [
          {
            kind: "clip",
            id: "clip_title",
            timeline: "main",
            name: "B",
            change: "changed",
            fields: [{ path: "name", before: "A", after: "B" }],
          },
        ],
      }),
    ]);
    expect(summary.said).toEqual(["Rename the title", "And again"]);
    expect(summary.changes).toEqual([
      {
        key: "clip\nmain\nclip_title",
        kind: "clip",
        id: "clip_title",
        timeline: "main",
        name: "B",
        change: "changed",
        fields: [{ path: "name", before: "标题", after: "B" }],
      },
    ]);
  });

  it("counts a cut as one place, and only the places among some paths", () => {
    const clip = (id: string, change: string, more = {}) => ({
      kind: "clip",
      id,
      timeline: "main",
      change,
      fields: [],
      ...more,
    });
    const summary = summaryOf([
      edit({
        summary: "",
        changes: [
          clip("a", "changed", { fields: [{ path: "duration", before: "4", after: "2" }] }),
          clip("a2", "added", { cutFrom: "a" }),
          clip("b", "added"),
        ],
      }),
    ]);
    expect(placesOf(summary)).toBe(2);
    expect(placesOf(summary, [["timelines", "main", "clips", "a2"]])).toBe(1);
    expect(placesOf(summary, [["timelines", "main", "clips", "c"]])).toBe(0);
    expect(placesOf(summaryOf([]), [["timelines", "main", "clips", "c"]])).toBe(1);
  });

  it("knows what AI said of the batch that left what is written", () => {
    const named = (said: string, before: string, after: string) =>
      edit({
        summary: said,
        changes: [
          {
            kind: "clip",
            id: "a",
            timeline: "main",
            change: "changed",
            fields: [{ path: "name", before, after }],
          },
        ],
      });
    const entries = [named("叫甲", "标题", "甲"), named("叫乙", "甲", "乙")];
    const path = ["timelines", "main", "clips", "a", "name"];
    expect(saidOf(entries, [{ op: "set", path, value: "甲" }])).toBe("叫甲");
    expect(saidOf(entries, [{ op: "set", path, value: "乙" }])).toBe("叫乙");
    const other = ["timelines", "main", "clips", "b", "name"];
    expect(saidOf(entries, [{ op: "set", path: other, value: "乙" }])).toBeUndefined();
  });

  it("leaves out what the turn made and took away, what failed, and dry runs", () => {
    const summary = summaryOf([
      edit({ changes: [{ kind: "marker", id: "m1", timeline: "main", change: "added" }] }),
      edit({ changes: [{ kind: "marker", id: "m1", timeline: "main", change: "removed" }] }),
      edit({
        dryRun: true,
        changes: [{ kind: "clip", id: "c1", timeline: "main", change: "removed" }],
      }),
      edit(
        { changes: [{ kind: "clip", id: "c2", timeline: "main", change: "removed" }] },
        "aq_edit",
        false,
      ),
      edit(
        { changes: [{ kind: "clip", id: "c3", timeline: "main", change: "removed" }] },
        "aq_timeline_read",
      ),
    ]);
    expect(summary.changes).toEqual([]);
    expect(summary.told).toBe(true);
  });

  it("keeps an object made in the turn as made, and adds up the lines of files", () => {
    const summary = summaryOf([
      edit({ changes: [{ kind: "clip", id: "c1", timeline: "main", change: "added" }] }),
      edit({
        changes: [
          {
            kind: "clip",
            id: "c1",
            timeline: "main",
            change: "changed",
            fields: [{ path: "start", before: "0", after: "1" }],
          },
        ],
      }),
      edit(
        {
          changes: [
            { kind: "file", id: "code/a.js", change: "changed", lines: { added: 2, removed: 1 } },
          ],
        },
        "aq_file_edit",
      ),
      edit(
        {
          changes: [
            { kind: "file", id: "code/a.js", change: "changed", lines: { added: 1, removed: 0 } },
          ],
        },
        "aq_file_edit",
      ),
    ]);
    expect(summary.changes.map(({ id, change }) => `${change} ${id}`)).toEqual([
      "added c1",
      "changed code/a.js",
    ]);
    expect(summary.changes[1]?.lines).toEqual({ added: 3, removed: 1 });
  });

  it("knows a turn of the tools before, which said nothing of what they changed", () => {
    const old: ChatEntry = {
      role: "tool",
      call: "x",
      name: "marker_add",
      ok: true,
      text: "{}",
      at: 1,
    };
    expect(summaryOf([old])).toEqual({ changes: [], said: [], told: false });
  });
});

describe("what others changed while a task ran", () => {
  const told = (others: unknown[], name = "aq_project_status"): ChatEntry => ({
    role: "tool",
    call: `c${++calls}`,
    name,
    ok: true,
    text: "",
    at: calls,
    data: { others },
  });
  const user = (id: string, fields: string[]) => ({
    who: "user",
    kind: "clip",
    id,
    timeline: "main",
    name: id,
    fields,
  });
  const titleMoved = edit({
    changes: [
      {
        kind: "clip",
        id: "clip_title",
        timeline: "main",
        change: "changed",
        fields: [{ path: "start", before: "1", after: "2" }],
      },
    ],
  });

  it("tells people's own changes apart from those elsewhere, and what AI wrote again after", () => {
    const { mine, elsewhere } = othersOfTurn([
      told([user("clip_title", ["start"]), user("clip_logo", ["name"])]),
      told([{ ...user("clip_end", []), who: "device" }]),
      titleMoved,
    ]);
    expect(mine.map(({ change, overwritten }) => [change.id, overwritten])).toEqual([
      ["clip_title", true],
      ["clip_logo", false],
    ]);
    expect(elsewhere.map(({ change }) => change.id)).toEqual(["clip_end"]);
  });

  it("counts a change that AI made before it heard as kept", () => {
    const { mine } = othersOfTurn([titleMoved, told([user("clip_title", ["start"])])]);
    expect(mine[0]?.overwritten).toBe(false);
  });
});

describe("the problems of a task", () => {
  it("adds up what its changes brought and resolved, and keeps the last check", () => {
    const entries: ChatEntry[] = [
      edit({ changes: [], problems: { added: 1, resolved: 2 } }),
      edit({ changes: [], problems: { added: 0, resolved: 1 } }),
      edit({ problems: [{ id: "p1" }, { id: "p2" }] }, "aq_check_run"),
    ];
    expect(problemsOfTurn(entries)).toEqual({
      added: 1,
      resolved: 3,
      check: { state: "checked", problems: 2, notRun: 0, neverRan: 0, pending: false },
    });
    expect(problemsOfTurn([])).toEqual({ added: 0, resolved: 0, check: { state: "none" } });
  });

  const code = edit({ changes: [{ kind: "file", id: "scenes/a/index.html", change: "changed" }] });
  const move = edit({ changes: [{ kind: "clip", id: "c", timeline: "main", change: "changed" }] });
  const checked = (problems: number, notRun = 0, neverRan = 0, unrun: string[] = []) =>
    edit(
      {
        problems: Array.from({ length: problems }, (_, index) => ({ id: `p${index}` })),
        ran: { scenes: 1, sounds: 0, moments: 3 },
        notRun,
        neverRan,
        unrun,
      },
      "aq_check_run",
    );
  const looked = (found: number, ok = true, extra: object = { unrun: [] }) =>
    edit(
      { look: { found: Array.from({ length: found }, () => ({})), ...extra } },
      "aq_render_frames",
      ok,
    );
  const PATH = "scenes/a/index.html";
  const words = (...entries: ChatEntry[]) => checkWords(problemsOfTurn(entries).check);

  it("tells how many more or fewer there are in the end, and nothing where a check found none", () => {
    const left = (...entries: ChatEntry[]) => problemsLeft(problemsOfTurn(entries));
    const changed = (added: number, resolved: number) =>
      edit({ changes: [{ kind: "clip", id: "c" }], problems: { added, resolved } });
    expect(left(changed(8, 0), changed(0, 8))).toBe(0);
    expect(left(changed(2, 0), changed(0, 1))).toBe(1);
    expect(left(changed(0, 3))).toBe(-3);
    expect(left(changed(3, 0), checked(0))).toBe(0);
    expect(left(changed(3, 0), checked(3))).toBe(3);
  });

  it("says that all is well only of what ran after the last change", () => {
    expect(words(code, checked(0))).toEqual({ key: "checkedNone", good: true });
    expect(words(move)).toBeUndefined();
    // Nobody ran it.
    expect(words(code)).toEqual({ key: "notRun", good: false });
    expect(words(checked(0), code)).toEqual({ key: "notRun", good: false });
    expect(words(code, checked(0), code)).toEqual({ key: "notRun", good: false });
    expect(words(code, checked(0), move)).toEqual({ key: "changedSince", good: false });
    // A check from before checks ran code does not know.
    expect(words(code, edit({ problems: [] }, "aq_check_run"))).toMatchObject({ key: "notRun" });
    expect(words(code, checked(0, 2))).toMatchObject({ key: "checkedNotRun", good: false });
    expect(words(code, checked(1, 2))).toMatchObject({ key: "checkedPartly", good: false });
    expect(words(code, checked(0, 0, 3))).toMatchObject({ key: "checkedNeverRan", good: true });
  });

  it("does not call code fine that a check or a look did not run", () => {
    const other = edit({
      changes: [{ kind: "file", id: "scenes/b/index.html", change: "changed" }],
    });
    // Of two changed scenes the look had one on its frames, or none.
    expect(words(code, other, looked(0, true, { unrun: ["scenes/b/index.html"] }))).toEqual({
      key: "notRun",
      good: false,
    });
    expect(words(code, looked(0, true, { unrun: [PATH] }))).toMatchObject({ key: "notRun" });
    expect(words(code, looked(2, true, { unrun: [PATH] }))).toMatchObject({ key: "lookedNotYet" });
    // Files of earlier tasks are not what this card is about.
    expect(words(code, looked(0, true, { unrun: ["scenes/z/index.html"] }))).toMatchObject({
      key: "lookedNone",
    });
    // A part of the picture is not measured: the code ran, and that is all.
    const region = { x: 0, y: 0, width: 9, height: 9 };
    expect(words(code, looked(0, true, { unrun: [], region }))).toEqual({
      key: "ran",
      good: false,
    });
    expect(words(move, looked(0, true, { unrun: [], region }))).toBeUndefined();
    // `run: "none"`, with and without other problems.
    expect(words(code, checked(0, 0, 1, [PATH]))).toEqual({ key: "notRun", good: false });
    expect(words(code, checked(1, 0, 1, [PATH]))).toMatchObject({
      key: "checkedNotYet",
      good: false,
    });
    // The format alone, and problems of one kind only.
    expect(words(code, edit({ problems: [], subjects: [] }, "aq_check_run"))).toMatchObject({
      key: "notRun",
    });
    const some = { problems: [], total: 3, ran: { scenes: 1 }, unrun: [] };
    expect(words(code, edit(some, "aq_check_run"))).toEqual({
      key: "checked",
      values: { count: 3 },
      good: false,
    });
  });

  it("takes what a look found over a check that did not", () => {
    expect(words(code, looked(0))).toEqual({ key: "lookedNone", good: true });
    expect(words(code, checked(0), looked(2))).toMatchObject({ key: "lookedFound", good: false });
    expect(words(code, checked(0), looked(0))).toMatchObject({ key: "checkedNone" });
    // No picture came of it, and still the code said why.
    expect(words(code, looked(1, false))).toMatchObject({ key: "lookedFound", good: false });
    expect(words(code, looked(0, false))).toMatchObject({ key: "notRun" });
  });
});
