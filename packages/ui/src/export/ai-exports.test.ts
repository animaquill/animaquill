import type { OutputIssue } from "@animaquill/core";
import type { ExportOrder } from "@animaquill/tools";
import { describe, expect, it } from "vitest";
import { Emitter } from "../workbench/emitter.ts";
import { AiExports, exportsOfTask, type AiExportsOptions } from "./ai-exports.ts";
import { project, setUp } from "./checkup-support.ts";
import { ExportQueue } from "./queue.ts";
import type { ExportRequest, ExportResult } from "./request.ts";
import type { VideoJob } from "./video.ts";

describe("the exports of AI", () => {
  function exportsOn(places: AiExportsOptions["videos"]["places"] = () => ["download"]) {
    const store = project();
    const queue = new ExportQueue();
    const emitter = new Emitter();
    const requests: ExportRequest[] = [];
    const cancelled: (string | undefined)[] = [];
    let job: VideoJob | undefined;
    const show = (next: VideoJob | undefined) => {
      job = next;
      emitter.emit();
    };
    const videos: AiExportsOptions["videos"] = {
      queue,
      subscribe: emitter.subscribe,
      getSnapshot: () => job,
      add: async (request) => {
        requests.push(request);
        const id = `ex${requests.length}`;
        const about = { project: "p", name: `${request.name}.mp4`, order: requests.length };
        queue.put({ id, ...about, status: "waiting", done: 0, total: 600 });
        return { id };
      },
      cancel: (id) => {
        cancelled.push(id);
        queue.remove(id as string);
      },
      places,
      folderOfProject: () => undefined,
      takenNames: async () => new Set(["片子"]),
    };
    const { checkup } = setUp();
    const t = ((key: string) => key) as never;
    const make = () => new AiExports({ videos, checkup, store: () => store, t });
    const order: ExportOrder = {
      state: store.getState(),
      timeline: "main",
      format: "small",
      width: 640,
      height: 360,
      fit: "crop",
      fps: "30",
      quality: "standard",
      loudness: true,
      from: 0,
      to: 20,
      whole: true,
    };
    return { make, order, queue, requests, cancelled, show };
  }
  const running = { id: "ex1", name: "a", done: 300, total: 600, stopping: false, paused: false };
  const result: ExportResult = {
    file: "片子 2.mp4",
    path: "剪辑/exports/片子 2.mp4",
    kind: "file",
    bytes: 1000,
    width: 640,
    height: 360,
    fps: 30,
    seconds: 20,
    from: 0,
    timeline: "main",
    codec: "avc",
    issues: [] as OutputIssue[],
  };

  it("go in the line of all exports, by a name that is free, into the folder of the project", async () => {
    const { make, order, requests } = exportsOn(() => ["project", "download"]);
    const ai = make();
    expect(ai.place).toContain("exports folder");
    expect(await ai.start(order)).toEqual({ id: "ex1" });
    expect(requests[0]).toMatchObject({ name: "片子 2", place: "project", ownWindow: false });
    await ai.start({ ...order, name: "预告", whole: false, to: 4 });
    expect(requests[1]).toMatchObject({ name: "预告", range: { id: "custom", from: 0, to: 4 } });
  });

  it("say how far they are, and what came of them once they are done", async () => {
    const { make, order, queue, show } = exportsOn(() => ["project"]);
    const ai = make();
    await ai.start(order);
    expect(ai.read("ex1")).toMatchObject({ status: "waiting", done: 0 });
    queue.update("ex1", { status: "running" });
    show({ ...running, place: "page", remainingMs: 4000, hidden: true });
    expect(await ai.wait("ex1", 1)).toMatchObject({
      status: "running",
      done: 0.5,
      remaining: 4,
      doing: "hidden",
    });
    const waiting = ai.wait("ex1", 60_000);
    queue.update("ex1", { status: "done", result });
    expect(await waiting).toMatchObject({
      status: "done",
      file: { path: "exports/片子 2.mp4", place: "the folder of the project" },
    });
    // People cleared the list: what came of it is still known.
    queue.remove("ex1");
    expect(ai.read(undefined)?.status).toBe("done");
  });

  it("are not those of others, and end with those people stopped", async () => {
    const { make, order, queue, cancelled } = exportsOn();
    const [mine, other] = [make(), make()];
    await mine.start(order);
    expect(other.read("ex1")).toBeUndefined();
    await other.cancel("ex1");
    expect(cancelled).toEqual([]);
    queue.remove("ex1");
    expect(await mine.wait("ex1", 60_000)).toMatchObject({ status: "cancelled" });
  });

  it("end a wait with the task, at once, and go on themselves", async () => {
    const { make, order, cancelled } = exportsOn();
    const ai = make();
    await ai.start(order);
    const stop = new AbortController();
    let waits = 0;
    const task = exportsOfTask(
      ai,
      () => stop.signal,
      () => (waits += 1),
    );
    const waiting = task.wait("ex1", 60_000);
    expect(waits).toBe(1);
    stop.abort();
    expect(await waiting).toBe("stopped");
    expect(await task.wait("ex1", 60_000)).toBe("stopped");
    expect(cancelled).toEqual([]);
    // Another task of the conversation finds it still there.
    expect(await ai.wait("ex1", 0)).toMatchObject({ status: "waiting" });
  });

  it("say what the file is going to be called before there is one", async () => {
    const { make, order } = exportsOn();
    const ai = make();
    expect(await ai.nameOf(order)).toBe("片子 2");
    expect(await ai.nameOf({ ...order, name: "a/b.mp4" })).toBe("a b");
  });

  it("look a video over with what people see too", async () => {
    const { make, order } = exportsOn();
    const ai = make();
    const { id } = ai.check(order);
    await ai.wait(id, 60_000);
    const report = ai.read(id);
    expect(report).toMatchObject({ kind: "check", status: "done" });
    expect(report?.check?.issues.map(({ kind }) => kind)).toEqual(["black", "silent"]);
  });
});
