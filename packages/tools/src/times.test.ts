import { ProjectStore, aiTask } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { TIME_KEYS, exactTimes, seconds, shownLinks, shownTimes } from "./times.ts";
import { openSample, testHost, toolsOn } from "./test-support.ts";

describe("times as AI reads them", () => {
  it("have three decimals at most, and no fractions", () => {
    expect(seconds("131/15")).toBe("8.733");
    expect(seconds("12.5")).toBe("12.5");
    expect(seconds("3")).toBe("3");
    expect(seconds("11/10")).toBe("1.1");
    expect(seconds("2/3")).toBe("0.667");
    expect(seconds("-1/3")).toBe("-0.333");
    // All three decimals tell a rounded one from one that is exact.
    expect(seconds("3299/3000")).toBe("1.100");
    expect(seconds("not a time")).toBe("not a time");
  });

  it("are so anywhere in a value, and in links of the editor", () => {
    expect(
      shownTimes({ start: "131/15", name: "131/15", fps: "30000/1001", range: { from: "1/3" } }),
    ).toEqual({ start: "8.733", name: "131/15", fps: "30000/1001", range: { from: "0.333" } });
    // What clip.setSpeed answers: seconds of the media and moments of the timeline.
    expect(shownTimes({ map: [["1/3", "131/15"]], time: { speed: 2, zero: "2/3" } })).toEqual({
      map: [["0.333", "8.733"]],
      time: { speed: 2, zero: "0.667" },
    });
    expect(shownLinks("把 [0:08/22](aq://time?timeline=main&t=131/15) 这里的 1/2 剪掉")).toBe(
      "把 [0:08/22](aq://time?timeline=main&t=8.733) 这里的 1/2 剪掉",
    );
    expect(shownLinks("aq://time?timeline=main&t=12.5")).toBe("aq://time?timeline=main&t=12.5");
  });

  it("are known by the name of every field of a tool that takes one", () => {
    const names = new Set<string>();
    /** As text and not a number, in seconds as its words say. */
    const isTime = ({ type, description }: Record<string, unknown>): boolean =>
      [type].flat().includes("string") && /\bseconds\b/i.test(String(description ?? ""));
    const walk = (value: unknown) => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (typeof value !== "object" || value === null) return;
      const { properties } = value as { properties?: Record<string, Record<string, unknown>> };
      for (const [name, schema] of Object.entries(properties ?? {})) {
        // A list says what it is itself, and its items that they are text.
        const items = (schema.items ?? {}) as Record<string, unknown>;
        if (isTime(schema) || isTime({ ...schema, ...items })) names.add(name);
      }
      Object.values(value).forEach(walk);
    };
    for (const tool of toolsOn().tools.values()) walk(tool.inputSchema);
    // A rate is no time.
    names.delete("fps");
    expect(names.size).toBeGreaterThan(5);
    expect([...names].filter((name) => !TIME_KEYS.has(name))).toEqual([]);
  });
});

describe("times that AI gives back", () => {
  const videoOf = (store: ProjectStore) =>
    Object.values(store.getState().timelines.main?.tracks ?? {}).find(
      ({ kind }) => kind === "video",
    )?.id as string;

  /** A clip of a third of a second, from 1/3: its times take more than three decimals. */
  function thirds() {
    const store = ProjectStore.create(createProject({ name: "三分之一" }));
    const track = videoOf(store);
    const added = store.executeBatch(
      [
        {
          type: "clip.add",
          params: {
            timeline: "main",
            track,
            source: { kind: "color", color: "#000000" },
            start: "1/3",
            duration: "1/3",
          },
        },
      ],
      { origin: aiTask("t0") },
    );
    if (!added.ok) throw new Error(JSON.stringify(added.error));
    return store;
  }

  it("mean the exact ones they were rounded from", () => {
    const state = thirds().getState();
    // The end of the clip, which only the project knows to be 2/3.
    expect(exactTimes(state, { start: "0.667" })).toEqual({ start: "2/3" });
    // Else the frame there, at the frame rate of the project.
    expect(exactTimes(state, { time: "8.733" })).toEqual({ time: "131/15" });
    // Shorter ones, and those of no frame, are meant as they are.
    expect(exactTimes(state, { time: "8.7" })).toEqual({ time: "8.7" });
    expect(exactTimes(state, { time: "8.741" })).toEqual({ time: "8.741" });
  });

  it("put a clip right where another ends", async () => {
    const store = thirds();
    const { call } = toolsOn(testHost(store));
    const read = await call("aq_timeline_read");
    expect(read.text).toContain("0.333..0.667");
    expect(read.text).not.toMatch(/\d\/\d/);
    const added = await call("aq_edit", {
      operations: [
        {
          op: "clip.add",
          timeline: "main",
          track: videoOf(store),
          source: { kind: "color", color: "#ffffff" },
          start: "0.667",
          duration: "1",
        },
      ],
    });
    expect(added.isError, added.text).toBe(false);
    const starts = Object.values(store.getState().timelines.main?.clips ?? {}).map(
      ({ start }) => start,
    );
    expect(starts).toContain("2/3");
  });

  it("say where the media went by a new speed", async () => {
    const { call } = toolsOn(testHost(openSample()));
    await call("aq_timeline_read");
    const edited = await call("aq_edit", {
      operations: [{ op: "clip.setSpeed", timeline: "main", clips: ["clip_title"], speed: 1.5 }],
    });
    // Its five seconds, in two thirds of the time.
    expect(edited.text).toContain("map of clip_title (operations[0]; ");
    expect(edited.text).toContain("): [[0,0],[5,3.333]]");
  });
});
