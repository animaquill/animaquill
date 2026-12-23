/**
 * Taking back what an AI task did to captions once somebody else worked on one of them. However
 * much of it goes back, no character may be there twice, and none may be gone.
 */
import { describe, expect, it } from "vitest";
import { run, said, textOf, withCaptions, main, type Line } from "./caption-support.ts";
import { randomFrom } from "./fuzz-support.ts";
import { ProjectStore, aiTask } from "./store.ts";

const AI = aiTask("one");
const WHOLE = "甲乙丙丁戊己庚辛壬癸子丑";

const batch = (store: ProjectStore, ...calls: readonly (readonly [string, object])[]) => {
  const result = store.executeBatch(
    calls.map(([type, params]) => ({ type, params: { timeline: "main", ...params } })),
    { origin: AI },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.results as readonly { readonly id: string }[];
};

const say = (store: ProjectStore, id: string, text: string) => {
  const result = run(store, "caption.update", { items: [{ id, text }] });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
};

/** The ids of the captions, in order. */
const ids = (store: ProjectStore) =>
  Object.values(main(store).clips)
    .toSorted((a, b) => Number(a.start) - Number(b.start))
    .map(({ id }) => id);

const reopened = (store: ProjectStore): ProjectStore => {
  const record: unknown = JSON.parse(JSON.stringify(store.saveUndo(AI)));
  const { store: again } = ProjectStore.fromUpdates([store.encodeState()]);
  if (!again) throw new Error("did not open again");
  expect(again.restoreUndo([record])).toEqual([AI]);
  return again;
};

const one = () => withCaptions([["a", "0", "9", WHOLE]]);

describe.each([
  ["in the same window", (store: ProjectStore) => store],
  ["after the project was opened again", reopened],
])("taking back a batch of an AI task %s", (_, later) => {
  it.each([
    ["first", 0, ["0+3 改", "3+3 戊己庚辛", "6+3 壬癸子丑"]],
    ["second", 1, ["0+3 甲乙丙丁", "3+3 改", "6+3 壬癸子丑"]],
    ["third", 2, ["0+3 甲乙丙丁", "3+3 戊己庚辛", "6+3 改"]],
  ])("keeps both cuts when somebody changed the %s part", (_part, index, left) => {
    const backwards = one();
    batch(
      backwards,
      ["clip.split", { clip: "a", at: "6" }],
      ["clip.split", { clip: "a", at: "3" }],
    );
    const forwards = one();
    batch(
      forwards,
      ["clip.split", { clip: "a", at: "3", piece: "b" }],
      ["clip.split", { clip: "b", at: "6" }],
    );
    for (const store of [backwards, forwards]) {
      say(store, ids(store)[index]!, "改");
      const again = later(store);
      expect(again.undoOrigin(AI)).toMatchObject({ ok: false, error: { code: "undo-blocked" } });
      expect(said(again)).toEqual(left);
    }
  });

  it("puts together what a later batch cut, where nobody is in the way of that", () => {
    const store = one();
    batch(store, ["clip.split", { clip: "a", at: "3", piece: "b" }]);
    batch(store, ["clip.split", { clip: "b", at: "6" }]);
    say(store, "a", "改");
    const again = later(store);
    expect(again.undoOrigin(AI).ok).toBe(true);
    expect(said(again)).toEqual(["0+3 改", "3+6 戊己庚辛壬癸子丑"]);
  });

  it("keeps a change of the words and the times from before the cut", () => {
    const lines: readonly Line[] = [["a", "1", "6", WHOLE]];
    for (const first of [
      ["caption.update", { items: [{ id: "a", end: "9" }] }],
      ["caption.update", { items: [{ id: "a", start: "0" }] }],
      ["caption.update", { items: [{ id: "a", text: "子丑寅卯辰巳" }] }],
      ["caption.replace", { find: "甲", with: "假" }],
      ["clip.move", { clips: [{ clip: "a", start: "0" }] }],
    ] as const) {
      const store = withCaptions(lines);
      batch(store, first, ["caption.split", { clip: "a", at: "4" }]);
      const before = said(store);
      say(store, ids(store)[1]!, "改");
      const again = later(store);
      expect(again.undoOrigin(AI).ok).toBe(false);
      expect(said(again)).toEqual([before[0], before[1]!.replace(/ .*/, " 改")]);
    }
  });

  it("keeps a merge from before the cut", () => {
    const store = withCaptions([
      ["a", "0", "4", "甲乙丙丁"],
      ["b", "4", "4", "戊己庚辛"],
    ]);
    batch(
      store,
      ["caption.merge", { clips: ["a", "b"] }],
      ["caption.split", { clip: "a", at: "2" }],
    );
    say(store, ids(store)[1]!, "改");
    const again = later(store);
    again.undoOrigin(AI);
    expect(said(again)).toEqual(["0+2 甲乙", "2+6 改"]);
  });

  it("keeps both of two merges, and can be asked again", () => {
    const store = withCaptions([
      ["a", "0", "2", "甲"],
      ["b", "2", "2", "乙"],
      ["c", "4", "2", "丙"],
    ]);
    batch(
      store,
      ["caption.merge", { clips: ["b", "c"] }],
      ["caption.merge", { clips: ["a", "b"] }],
    );
    say(store, "a", "改");
    const again = later(store);
    expect(again.undoOrigin(AI)).toMatchObject({ ok: false, error: { code: "undo-blocked" } });
    expect(said(again)).toEqual(["0+6 改"]);
  });

  it("keeps a caption that was made and cut in one go", () => {
    const store = one();
    batch(
      store,
      [
        "clip.add",
        {
          track: "C1",
          id: "m",
          start: "10",
          duration: "4",
          source: { kind: "text", text: "春夏秋冬" },
        },
      ],
      ["clip.split", { clip: "m", at: "12" }],
    );
    say(store, ids(store)[2]!, "改");
    const again = later(store);
    again.undoOrigin(AI);
    expect(said(again)).toEqual([`0+9 ${WHOLE}`, "10+2 春夏", "12+2 改"]);
  });

  it("takes all of it back, and does it again, when nobody changed anything", () => {
    const store = one();
    batch(
      store,
      ["caption.update", { items: [{ id: "a", end: "12" }] }],
      ["clip.split", { clip: "a", at: "6" }],
      ["clip.split", { clip: "a", at: "3" }],
    );
    const cut = said(store);
    const again = later(store);
    expect(again.undoOrigin(AI).ok).toBe(true);
    expect(said(again)).toEqual([`0+9 ${WHOLE}`]);
    const redone = later(again);
    expect(redone.redoOrigin(AI).ok).toBe(true);
    expect(said(redone)).toEqual(cut);
  });
});

describe.each([
  ["in the same window", (store: ProjectStore) => store],
  ["after the project was opened again", reopened],
])("taking back one place of an AI task %s", (_, later) => {
  const clip = (id: string) => ({ kind: "clip", id, timeline: "main" }) as const;
  const text = (id: string) => ["timelines", "main", "clips", id, "source"];
  /** A cut, a new text for the part after it, and one for a caption that has nothing to do with it. */
  const cutAndSaid = () => {
    const store = withCaptions([
      ["a", "0", "9", WHOLE],
      ["z", "20", "2", "别的"],
    ]);
    batch(
      store,
      ["clip.split", { clip: "a", at: "3", piece: "b" }],
      [
        "caption.update",
        {
          items: [
            { id: "b", text: "新的" },
            { id: "z", text: "另外" },
          ],
        },
      ],
    );
    return store;
  };

  it("takes the cut with what was said after it, and does it again", () => {
    for (const which of [clip("a"), clip("b"), text("a")]) {
      const store = later(cutAndSaid());
      const cut = said(store);
      expect(store.undoOriginPart(AI, which).ok).toBe(true);
      expect(said(store)).toEqual([`0+9 ${WHOLE}`, "20+2 另外"]);
      const again = later(store);
      expect(again.redoOriginPart(AI, which).ok).toBe(true);
      // The cut does not need what was said after it, which comes when it is asked for.
      expect(said(again)[0]).toBe(cut[0]);
      again.redoOriginPart(AI, clip("b"));
      expect(said(again)).toEqual(cut);
      expect(later(again).undoOrigin(AI)).toMatchObject({ ok: true, kept: [] });
    }
  });

  it("keeps all of the cut when somebody changed either part, and the rest still goes", () => {
    for (const changed of ["a", "b"]) {
      const store = cutAndSaid();
      say(store, changed, "改");
      const now = said(store);
      const again = later(store);
      const blocked = { ok: false, error: { code: "undo-blocked" } };
      for (const which of [clip("a"), clip("b"), text("a")]) {
        expect(again.undoOriginPart(AI, which)).toMatchObject(blocked);
        expect(said(again)).toEqual(now);
      }
      // What was said of the part after the cut can go by itself, where nobody changed that.
      const b = changed === "a" ? "3+6 戊己庚辛壬癸子丑" : now[1];
      const result = again.undoOriginPart(AI, text("b"));
      if (changed === "a") expect(result).toMatchObject({ ok: true });
      else expect(result).toMatchObject(blocked);
      expect(said(again)).toEqual([now[0], b, now[2]]);
      expect(again.undoOriginPart(AI, clip("z")).ok).toBe(true);
      const last = later(again);
      last.undoOrigin(AI);
      expect(said(last)).toEqual([now[0], b, "20+2 别的"]);
    }
  });

  it("takes back what it said of one caption, of many in one command", () => {
    const store = withCaptions([
      ["a", "0", "2", "甲"],
      ["b", "2", "2", "甲乙"],
      ["c", "4", "2", "丙"],
    ]);
    batch(store, ["caption.replace", { find: "甲", with: "假" }]);
    batch(store, [
      "caption.update",
      {
        items: [
          { id: "b", end: "3" },
          { id: "c", start: "3" },
        ],
      },
    ]);
    const again = later(store);
    expect(again.undoOriginPart(AI, clip("a")).ok).toBe(true);
    expect(said(again)).toEqual(["0+2 甲", "2+1 假乙", "3+3 丙"]);
    // Its end can only go back to where the other caption is not.
    expect(again.undoOriginPart(AI, clip("b")).ok).toBe(true);
    expect(said(again)).toEqual(["0+2 甲", "2+2 甲乙", "4+2 丙"]);
  });
});

it("still takes up a record that says nothing of what belongs together", () => {
  const store = one();
  batch(store, ["clip.split", { clip: "a", at: "3" }]);
  const record = JSON.parse(JSON.stringify(store.saveUndo(AI)), (key, value: unknown) =>
    key === "bond" ? undefined : value,
  ) as unknown;
  const { store: again } = ProjectStore.fromUpdates([store.encodeState()]);
  expect(again?.restoreUndo([record])).toEqual([AI]);
  expect(again?.undoOrigin(AI).ok).toBe(true);
  expect(said(again!)).toEqual([`0+9 ${WHOLE}`]);
});

it("loses no character and has none twice, whatever was done before and changed after", () => {
  let parts = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const random = randomFrom(seed);
    let store = withCaptions([
      ["a", "0", "8", "甲乙丙丁戊己庚辛"],
      ["b", "8", "8", "壬癸子丑寅卯辰巳"],
      ["c", "16", "8", "午未申酉戌亥天地"],
    ]);
    const all = [..."甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥天地"].toSorted().join("");
    const batches = 1 + random.int(2);
    for (let round = 0; round < batches; round++) {
      // A copy says which commands work one after the other, and they then run in one batch.
      const calls: { type: string; params: object }[] = [];
      const { store: trial } = ProjectStore.fromUpdates([store.encodeState()]);
      if (!trial) throw new Error("did not open again");
      for (let step = 0; step < 2 + random.int(4); step++) {
        const known = ids(trial);
        const at = random.int(known.length);
        const id = known[at] as string;
        const clip = main(trial).clips[id];
        const update = (item: object) => ({
          type: "caption.update",
          params: { timeline: "main", items: [{ id, ...item }] },
        });
        const kind = random.int(6);
        const call =
          kind === 0
            ? update({ text: `改${textOf(clip)}` })
            : kind === 1
              ? update({ start: String(Number(clip?.start) + 1) })
              : random.int(3) > 0 || at + 1 >= known.length
                ? {
                    type: "clip.split",
                    params: {
                      timeline: "main",
                      clip: id,
                      piece: `p${round}${step}`,
                      at: String(Number(clip?.start) + 1 + random.int(6)),
                    },
                  }
                : {
                    type: "caption.merge",
                    params: { timeline: "main", clips: [id, known[at + 1] as string] },
                  };
        if (trial.execute(call).ok) calls.push(call);
      }
      if (calls.length > 0) store.executeBatch(calls, { origin: AI });
    }
    if (random.int(2) === 0 && store.canUndoOrigin(AI)) store = reopened(store);
    const changed = random.pick(ids(store)) as string;
    say(store, changed, `改${textOf(main(store).clips[changed])}`);
    const check = (when: string) => {
      const text = Object.values(main(store).clips).map(textOf).join("");
      expect([...text.replaceAll("改", "")].toSorted().join(""), `${seed} ${when}`).toBe(all);
      const spans = said(store).map((line) => line.split(" ")[0]!.split("+").map(Number));
      spans.forEach(([start = 0], index) => {
        const [from = 0, length = 0] = spans[index - 1] ?? [];
        expect(start, `${seed} ${when}`).toBeGreaterThanOrEqual(from + length);
      });
    };
    check("before");
    // One place after the other, some of them back again, and then all that is left.
    for (let step = 0; step < random.int(5); step++) {
      const known = store.partsOf(AI);
      if (known.length === 0) break;
      const { paths, state } = random.pick(known)!;
      const result =
        state === "done"
          ? store.undoOriginPart(AI, paths[0]!)
          : store.redoOriginPart(AI, paths[0]!);
      if (result.ok) parts += 1;
      check(`${state} ${paths[0]!.join("/")}`);
      if (random.int(4) === 0) store = reopened(store);
    }
    store.undoOrigin(AI);
    check("undone");
    store.redoOrigin(AI);
    check("done again");
  }
  expect(parts).toBeGreaterThan(60);
});
