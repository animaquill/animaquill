import type { SceneProblem } from "@animaquill/scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpeningRecord } from "./opening-record.ts";
import { PreviewStatus, type PreviewMessages } from "./status.ts";

function setup() {
  const problem = vi.fn<PreviewMessages["problem"]>();
  const stopped = vi.fn<PreviewMessages["stopped"]>();
  const restarted = vi.fn();
  const status = new PreviewStatus({ problem, stopped, revisions: () => {}, restarted });
  const emitted = vi.fn();
  status.subscribe(emitted);
  return { status, problem, stopped, restarted, emitted };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("origins where something hung", () => {
  it("are remembered, once each", () => {
    const { status } = setup();
    status.noteRetired("https://a.example");
    status.noteRetired("https://b.example");
    status.noteRetired("https://a.example");
    expect(status.retiredOrigins).toEqual(["https://a.example", "https://b.example"]);
  });

  it("are not forgotten by anything that starts a compositor again", () => {
    const { status } = setup();
    status.noteRetired("https://a.example");
    status.hung();
    status.restart();
    status.restart({ runScenes: false });
    status.forgetScenes();
    expect(status.retiredOrigins).toEqual(["https://a.example"]);
  });
});

describe("scenes that hung", () => {
  const scene = { scene: "s", revision: "r1", params: [] };
  const HUNG = { state: "stopped", reason: "silent", phase: "running" } as const;

  it("are remembered as they were, until people retry them", () => {
    const { status } = setup();
    status.noteStopped(scene, HUNG);
    status.restart();
    expect([...status.hungScenes.values()]).toEqual([HUNG]);
    status.forgetHung(scene);
    expect(status.hungScenes.size).toBe(0);
  });

  it("are not those that said they cannot run, or that never got to run any code", () => {
    const { status } = setup();
    status.noteStopped(scene, { ...HUNG, reason: "failed" });
    status.noteStopped(scene, { ...HUNG, phase: "hello" });
    status.noteStopped(scene, { state: "ready" });
    expect(status.hungScenes.size).toBe(0);
  });
});

describe("a compositor that hangs", () => {
  it("that never came up is not started again, because that would not come up either", () => {
    const { status, restarted } = setup();
    status.hung("hello");
    expect(status.getSnapshot()).toMatchObject({ compositor: "unreachable", generation: 0 });
    expect(restarted).not.toHaveBeenCalled();
    status.restart();
    expect(status.getSnapshot()).toMatchObject({ compositor: "running", generation: 1 });
  });

  it("gets a new frame, and people hear about it", () => {
    const { status, restarted } = setup();
    status.hung();
    expect(status.getSnapshot()).toMatchObject({ compositor: "restarting", generation: 1 });
    expect(restarted).toHaveBeenCalledTimes(1);
  });

  it("takes all others in its process along, once those that give way did", () => {
    const { status, emitted } = setup();
    const others = vi.fn(() => expect(emitted).toHaveBeenCalled());
    status.process.onHang(others);
    status.hung();
    expect(others).toHaveBeenCalledTimes(1);
    // One that never came up says nothing of the others: it may be the network.
    status.hung("hello");
    expect(others).toHaveBeenCalledTimes(1);
  });

  it("is fine again when it answers", () => {
    const { status } = setup();
    status.hung();
    status.worked();
    expect(status.getSnapshot().compositor).toBe("running");
  });

  it("stays off after three times in a row, whatever it says in between", () => {
    const { status, restarted } = setup();
    status.hung();
    status.worked();
    status.hung();
    status.worked();
    status.hung();
    expect(status.getSnapshot()).toMatchObject({ compositor: "stopped", generation: 2 });
    expect(restarted).toHaveBeenCalledTimes(2);
  });

  it("gets a clean slate after it worked for a while", () => {
    const { status } = setup();
    status.hung();
    status.hung();
    vi.advanceTimersByTime(60000);
    status.worked();
    status.hung();
    expect(status.getSnapshot().compositor).toBe("restarting");
  });

  it("starts again when somebody asks, and counts from the start", () => {
    const { status } = setup();
    status.hung();
    status.hung();
    status.hung();
    status.restart();
    expect(status.getSnapshot()).toMatchObject({ compositor: "running", generation: 3 });
    status.hung();
    expect(status.getSnapshot().compositor).toBe("restarting");
  });

  it("can go on without scenes, and come back to them", () => {
    const { status } = setup();
    status.restart({ runScenes: false });
    expect(status.getSnapshot().runScenes).toBe(false);
    status.hung();
    expect(status.getSnapshot().runScenes).toBe(false);
    status.restart({ runScenes: true });
    expect(status.getSnapshot().runScenes).toBe(true);
  });

  it("forgets what it knew of scenes", () => {
    const { status } = setup();
    status.noteScene("a", { state: "stopped", reason: "flood" });
    status.hung();
    expect(status.getSnapshot().scenes.size).toBe(0);
  });
});

describe("how scenes are doing", () => {
  it("only keeps what is worth saying", () => {
    const { status } = setup();
    status.noteScene("a", { state: "opening" });
    status.noteScene("a", { state: "ready" });
    expect(status.getSnapshot().scenes.size).toBe(0);
    status.noteScene("a", { state: "stopped", reason: "silent" });
    expect(status.getSnapshot().scenes.get("a")).toMatchObject({ state: "stopped" });
    status.noteScene("a", { state: "closed" });
    expect(status.getSnapshot().scenes.size).toBe(0);
  });

  it("says nothing when nothing changed", () => {
    const { status, emitted } = setup();
    status.noteScene("a", { state: "ready" });
    status.forgetScenes();
    expect(emitted).not.toHaveBeenCalled();
  });

  const said: SceneProblem = { kind: "error", message: "oops", frame: 1 };
  const firsts = (problem: ReturnType<typeof setup>["problem"]) =>
    problem.mock.calls.map(([, , , first]) => first);

  it("passes on all problems, and says which one is the first of a state of a scene", () => {
    const { status, problem } = setup();
    for (let count = 0; count < 3; count += 1) status.noteProblem("a", "1", said);
    expect(firsts(problem)).toEqual([true, false, false]);
  });

  it("counts a new state of a scene as new, which no opening says", () => {
    const { status, problem } = setup();
    status.noteProblem("a", "1", said);
    status.noteProblem("a", "2", said);
    expect(firsts(problem)).toEqual([true, true]);
  });

  it("counts once for all clips of a scene, and starts over when it starts over in all", () => {
    const { status, problem } = setup();
    status.noteProblem("a", "1", said);
    status.noteProblem("b", "1", said);
    status.noteProblem("a", "1", said);
    status.noteScene("a", { state: "opening" });
    status.noteProblem("a", "1", said);
    for (const clip of ["a", "b"]) status.noteScene(clip, { state: "opening" });
    status.noteProblem("b", "1", said);
    status.noteProblem("a", "1", said);
    expect(firsts(problem)).toEqual([true, false, false, false, true, false]);
  });

  it("says which scenes stopped, and when that is over", () => {
    const { status, stopped } = setup();
    const failed = { state: "stopped", reason: "silent" } as const;
    status.noteScene("a", failed);
    status.noteScene("a", { state: "ready" });
    expect(stopped.mock.calls).toEqual([
      ["a", failed],
      ["a", undefined],
    ]);
  });
});

describe("scenes that took the page down the last time", () => {
  /** A project that opened with these held back, one clip with each. */
  async function held(...scenes: string[]) {
    const record = {
      open: vi.fn(() => Promise.resolve(scenes)),
      release: vi.fn(),
      hold: vi.fn(),
      answered: vi.fn(),
    };
    const messages = { problem: vi.fn(), stopped: vi.fn(), revisions: vi.fn(), restarted: vi.fn() };
    const status = new PreviewStatus(messages, record as unknown as OpeningRecord);
    await status.opening("p", { runScenes: true });
    const shows = new Map(scenes.map((scene) => [`clip-${scene}`, scene]));
    /** What a new compositor says at first. */
    const say = () => {
      for (const [clip, scene] of shows) {
        const skipped = status.getSnapshot().skip.includes(scene);
        status.noteScene(clip, skipped ? { state: "off", skipped: true } : { state: "opening" });
      }
    };
    say();
    /** Takes the playhead to a scene, as the workbench does. */
    const show = vi.fn((scene: string): string | undefined => `clip-${scene}`);
    return { status, record, messages, say, show };
  }
  const rest = () => vi.advanceTimersByTimeAsync(0);

  it("wait until people open them, all at once", async () => {
    const { status, record } = await held("a@1", "b@1");
    expect(status.getSnapshot().skip).toEqual(["a@1", "b@1"]);
    status.openAll();
    expect(status.getSnapshot().skip).toEqual([]);
    expect(record.release).toHaveBeenCalledWith(["a@1", "b@1"]);
  });

  it("open one by one, the next once the one before shows something or stopped", async () => {
    const { status, messages, show } = await held("a@1", "b@1", "c@1");
    const opened = status.openOneByOne(["a@1", "b@1", "c@1"], show);
    await rest();
    expect(status.getSnapshot()).toMatchObject({
      skip: ["b@1", "c@1"],
      trying: { scene: "a@1", index: 1, count: 3 },
    });
    status.noteScene("clip-a@1", { state: "retrying", reason: "silent" });
    await rest();
    expect(status.getSnapshot().trying?.scene).toBe("a@1");
    const stopped = { state: "stopped", reason: "silent" } as const;
    status.noteScene("clip-a@1", stopped);
    await rest();
    expect(messages.stopped).toHaveBeenCalledWith("clip-a@1", stopped);
    expect(status.getSnapshot().trying?.scene).toBe("b@1");
    status.noteScene("clip-b@1", { state: "ready" });
    await rest();
    // One that never says anything holds up nobody for ever.
    expect(status.getSnapshot().trying?.scene).toBe("c@1");
    await vi.advanceTimersByTimeAsync(20_000);
    await opened;
    expect(status.getSnapshot()).toMatchObject({ skip: [], trying: undefined });
  });

  it("open one by one also when people are quicker than the compositor", async () => {
    const { status, say, show } = await held("a@1", "b@1");
    void status.openOneByOne(["a@1", "b@1"], show);
    await rest();
    // It is there only now, and begins with nothing.
    status.forgetScenes();
    await rest();
    expect(status.getSnapshot()).toMatchObject({ skip: ["b@1"], trying: { scene: "a@1" } });
    say();
    status.noteScene("clip-a@1", { state: "ready" });
    await rest();
    expect(status.getSnapshot()).toMatchObject({ skip: [], trying: { scene: "b@1" } });
    status.noteScene("clip-b@1", { state: "ready" });
    await rest();
    expect(status.getSnapshot().trying).toBeUndefined();
    // Nothing is on its way any more.
    status.forgetScenes();
    expect(status.getSnapshot().scenes.size).toBe(0);
  });

  it("wait again when they take the compositor along, and the next one opens in the new one", async () => {
    const { status, record, say, show } = await held("a@1", "b@1");
    void status.openOneByOne(["a@1", "b@1"], show);
    await rest();
    status.hung();
    expect(status.getSnapshot()).toMatchObject({ compositor: "restarting", generation: 1 });
    expect(record.hold).toHaveBeenCalledWith(["a@1"]);
    await rest();
    // Nothing opens before the new compositor answers.
    expect(status.getSnapshot().skip).toEqual(["b@1", "a@1"]);
    say();
    status.worked();
    await rest();
    expect(status.getSnapshot()).toMatchObject({ skip: ["a@1"], trying: { scene: "b@1" } });
    status.noteScene("clip-b@1", { state: "ready" });
    await rest();
    expect(status.getSnapshot()).toMatchObject({ skip: ["a@1"], trying: undefined });
  });

  it("get the playhead one after the other, and one that is nowhere holds up nobody", async () => {
    const { status, show } = await held("a@1", "b@1", "c@1");
    // Nothing is known of scenes that are far from the playhead.
    status.forgetScenes();
    const skipped: (readonly string[])[] = [];
    show.mockImplementation((scene) => {
      skipped.push(status.getSnapshot().skip);
      return scene === "a@1" ? undefined : `clip-${scene}`;
    });
    const opened = status.openOneByOne(["a@1", "b@1", "c@1"], show);
    await rest();
    expect(show.mock.calls).toEqual([["a@1"], ["b@1"]]);
    // The playhead is there before the scene may run.
    expect(skipped[1]).toEqual(["b@1", "c@1"]);
    expect(status.getSnapshot()).toMatchObject({ skip: ["c@1"], trying: { scene: "b@1" } });
    // What the compositor says on the way there is not the end of it.
    status.noteScene("clip-b@1", { state: "off", skipped: true });
    status.noteScene("clip-b@1", { state: "opening" });
    await rest();
    expect(status.getSnapshot().trying?.scene).toBe("b@1");
    status.noteScene("clip-b@1", { state: "ready" });
    await rest();
    expect(status.getSnapshot().trying?.scene).toBe("c@1");
    status.noteScene("clip-c@1", { state: "ready" });
    await opened;
    expect(status.getSnapshot()).toMatchObject({ skip: [], trying: undefined });
  });

  it("stop opening when another project opens", async () => {
    const { status, record, show } = await held("a@1", "b@1");
    const opened = status.openOneByOne(["a@1", "b@1"], show);
    await rest();
    record.open.mockResolvedValue([]);
    await status.opening("q", { runScenes: false });
    await opened;
    expect(status.getSnapshot()).toMatchObject({ skip: [], trying: undefined, runScenes: false });
  });
});
