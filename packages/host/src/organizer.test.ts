import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { ProjectGroup } from "./index.ts";
import {
  browserOrganizer,
  cleanGroupName,
  memoryOrganizer,
  mergeMarks,
  type OrganizerChannel,
} from "./organizer.ts";

/** Windows of one browser: what one posts, the others hear. */
function channels() {
  const windows = new Set<() => void>();
  return (): OrganizerChannel => {
    let own: (() => void) | undefined;
    return {
      post: () => {
        for (const listener of windows) if (listener !== own) listener();
      },
      listen(listener) {
        own = listener;
        windows.add(listener);
        return () => windows.delete(listener);
      },
    };
  };
}

function browserOf() {
  const factory = new IDBFactory();
  const channel = channels();
  return () => browserOrganizer(() => factory, channel);
}

const group = (id: string, name: string, more: Partial<ProjectGroup> = {}): ProjectGroup => ({
  id,
  name,
  at: 1,
  ...more,
});

describe("the marks of a project", () => {
  it("change what is given and keep the rest", () => {
    const before = mergeMarks(undefined, { starredAt: 10, group: "g", at: 10 });
    expect(mergeMarks(before, { group: null, at: 20 })).toEqual({
      starredAt: 10,
      group: null,
      at: 20,
    });
    expect(mergeMarks(before, { starredAt: null, at: 30 })).toEqual({
      starredAt: null,
      group: "g",
      at: 30,
    });
  });

  it("do not take opening for organising", () => {
    const before = mergeMarks(undefined, { starredAt: 10, at: 10 });
    expect(mergeMarks(before, { openedAt: 50, at: 50 })).toEqual({
      openedAt: 50,
      starredAt: 10,
      at: 10,
    });
  });
});

describe.each([
  ["in this browser", () => browserOf()()],
  ["in memory", memoryOrganizer],
])("the organizer %s", (_, make) => {
  it("keeps marks and groups", async () => {
    const organizer = make();
    expect(await organizer.read()).toEqual({ marks: new Map(), groups: [] });
    await organizer.mark("a", { starredAt: 5, at: 5 });
    await organizer.mark("a", { group: "g", at: 6 });
    await organizer.putGroup(group("g", "工作"));
    await organizer.putGroup(group("g", "频道", { at: 2 }));
    const { marks, groups } = await organizer.read();
    expect(marks.get("a")).toEqual({ starredAt: 5, group: "g", at: 6 });
    expect(groups).toEqual([group("g", "频道", { at: 2 })]);
    await organizer.forget("a");
    expect([...(await organizer.read()).marks.keys()]).toEqual([]);
  });

  it("keeps the later change of a group, and one name once", async () => {
    const organizer = make();
    expect(await organizer.putGroup(group("g", "工作", { at: 10 }))).toBe("kept");
    // Taken away in one window; renamed a moment before in another, which comes after.
    expect(await organizer.putGroup(group("g", "工作", { at: 20, deleted: true }))).toBe("kept");
    expect(await organizer.putGroup(group("g", "工作 2", { at: 15 }))).toBe("older");
    expect(await organizer.putGroup(group("g", "工作 3", { at: 30 }))).toBe("older");
    // Made with the same name in two windows: the second is the first one.
    expect(await organizer.putGroup(group("a", "频道", { at: 40 }))).toBe("kept");
    expect(await organizer.putGroup(group("b", " 频道 ", { at: 41 }))).toEqual({ taken: "a" });
    expect(await organizer.putGroup(group("c", "工作", { at: 42 }))).toBe("kept");
    const { groups } = await organizer.read();
    expect(groups.map((each) => [each.id, each.name, each.deleted ?? false]).toSorted()).toEqual([
      ["a", "频道", false],
      ["c", "工作", false],
      ["g", "工作", true],
    ]);
  });

  it("tells its own window what changed", async () => {
    const organizer = make();
    let heard = 0;
    const stop = organizer.listen(() => (heard += 1));
    await organizer.mark("a", { starredAt: 1, at: 1 });
    await organizer.putGroup(group("g", "工作"));
    stop();
    await organizer.forget("a");
    expect(heard).toBe(2);
  });
});

describe("names of groups", () => {
  it("have no control or format characters, nor separators of lines: those become a space", () => {
    expect(cleanGroupName(" A\tB ")).toBe("A B");
    expect(cleanGroupName("工作​")).toBe("工作");
    expect(cleanGroupName("a b c\u0085d‮e")).toBe("a b c d e");
  });
});

describe("the organizer of a browser", () => {
  it("is the same in every window, and tells the others what one changed", async () => {
    const window = browserOf();
    const one = window();
    const other = window();
    let heard = 0;
    other.listen(() => (heard += 1));
    await one.mark("a", { starredAt: 1, at: 1 });
    expect(heard).toBe(1);
    expect((await other.read()).marks.get("a")).toEqual({ starredAt: 1, at: 1 });
  });
});
