import type { ProjectStore } from "@animaquill/core";
import { describe, expect, it, vi } from "vitest";
import type { Approval, ApproveRequest } from "./approve.ts";
import { openSample, testHost, toolsOn } from "./test-support.ts";
import { rateText } from "./tools/export.ts";
import type { ExportHost, ExportOrder, ExportReport } from "./types.ts";

/**
 * aq_export with an editor that pretends: what it is asked to export for each preset, what the
 * model reads of one that runs, is done or failed, and what holds it back.
 */

const DONE: ExportReport = {
  id: "ex1",
  kind: "export",
  status: "done",
  timeline: "main",
  name: "片子-竖屏",
  done: 1,
  file: {
    path: "exports/片子-竖屏.mp4",
    place: "the folder of the project",
    width: 1080,
    height: 1920,
    fps: 30,
    seconds: 92.4,
    bytes: 86_400_000,
    codec: "avc",
    soundCodec: "aac",
    loudness: -14.06,
    truePeak: -1.42,
    issues: [
      { kind: "black", from: 12.5, to: 15 },
      { kind: "text-cut", from: 40, to: 43, text: "标题", layer: "nobody" },
    ],
  },
};

function setUp(report: ExportReport = DONE, store: ProjectStore = openSample()) {
  const orders: ExportOrder[] = [];
  const waits: number[] = [];
  const cancelled: string[] = [];
  let known: ExportReport | undefined;
  const exports: ExportHost = {
    place: "the exports folder of the project",
    nameOf: async ({ name = "片子" }) => name,
    start: async (order) => {
      orders.push(order);
      known = report;
      return { id: report.id };
    },
    check: (order) => {
      orders.push(order);
      known = report;
      return { id: report.id };
    },
    read: (id) => (id === undefined || id === known?.id ? known : undefined),
    wait: async (_, ms) => {
      waits.push(ms);
      return known;
    },
    cancel: async (id) => {
      cancelled.push(id);
      known = { ...report, status: "cancelled" };
    },
  };
  const host = { ...testHost(store), exports };
  return { orders, waits, cancelled, exports, store, ...toolsOn(host), host };
}

const first = (store: ProjectStore) => store.getState().manifest.formats[0];

describe("aq_export", () => {
  it("exports the project as it is without parameters, and says what came of it", async () => {
    const { call, orders, store } = setUp();
    const result = await call("aq_export", {});
    expect(result.isError).toBe(false);
    const format = first(store);
    expect(orders[0]).toMatchObject({
      timeline: "main",
      format: format?.id,
      width: format?.width,
      height: format?.height,
      fps: format?.fps,
      quality: "standard",
      loudness: true,
      from: 0,
      whole: true,
    });
    expect(result.text).toContain(
      'The file is "exports/片子-竖屏.mp4" in the folder of the project',
    );
    expect(result.text).toContain("1080x1920, 30.0 fps, 92.4 s, 86.4 MB, H.264 + AAC");
    expect(result.text).toContain("-14.1 LUFS integrated, true peak -1.4 dBTP");
    expect(result.text).toContain("12.5-15 s: the picture is all black");
    expect(result.text).toContain('text "标题" runs off the picture');
    expect(result.data?.export).toMatchObject({ action: "start", report: { id: "ex1" } });
  });

  it("takes a preset or a size, and says what another shape does to the picture", async () => {
    const { call, orders, store } = setUp();
    const project = first(store) as { width: number; height: number };
    const square = await call("aq_export", { preset: "square" });
    expect(orders[0]).toMatchObject({ width: 1080, height: 1080, fit: "crop" });
    expect(square.text).toContain(`the project is ${project.width}x${project.height}`);
    await call("aq_export", { width: 1281, height: 721, fps: 29.97, fit: "blur" });
    expect(orders[1]).toMatchObject({ fps: "30000/1001", fit: "blur" });
    expect((orders[1]?.width ?? 1) % 2).toBe(0);
    // The sample has an upright version of its own, which is taken as it is instead of a cut-out.
    const vertical = await call("aq_export", { preset: "vertical" });
    expect(orders[2]).toMatchObject({ width: 1080, height: 1920, format: "vertical" });
    expect(vertical.text).not.toContain("the project is");
  });

  it("takes a part and a name, without the ending people gave it", async () => {
    const { call, orders } = setUp();
    await call("aq_export", { range: { from: "1", to: "2.5" }, name: "预告.mp4" });
    expect(orders[0]).toMatchObject({ from: 1, to: 2.5, whole: false, name: "预告" });
  });

  it("answers before a client gives up on it, with how far it is and how to go on asking", async () => {
    const { call, waits } = setUp({
      id: "ex1",
      kind: "export",
      status: "running",
      timeline: "main",
      name: "片子",
      done: 0.34,
      remaining: 41.2,
      doing: "hidden",
    });
    const started = await call("aq_export", {});
    expect(waits[0]).toBeLessThan(50_000);
    expect(started.text).toContain("34%, about 42 s left");
    expect(started.text).toContain("background tab");
    expect(started.text).toContain('{"action":"status","export":"ex1"}');
    await call("aq_export", { action: "status", wait: 0 });
    expect(waits[1]).toBe(0);
    expect((await call("aq_export", { action: "status", export: "other" })).text).toMatch(
      /^error not-found/,
    );
    expect((await call("aq_export", { wait: 300 })).text).toMatch(/^error invalid-params/);
  });

  it("stops one, and says why one failed", async () => {
    const { call, cancelled } = setUp({ ...DONE, status: "running", done: 0.2 });
    await call("aq_export", {});
    const stopped = await call("aq_export", { action: "cancel" });
    expect(cancelled).toEqual(["ex1"]);
    expect(stopped.isError).toBe(false);
    const { file: _, ...rest } = DONE;
    const failing = setUp({ ...rest, status: "failed", failure: "第 12 帧的画面做不出来" });
    const failed = await failing.call("aq_export", {});
    expect(failed.isError).toBe(true);
    expect(failed.text).toContain("第 12 帧的画面做不出来");
  });

  it("says what is wrong with what it is asked, so that the next call can be right", async () => {
    const { call, orders } = setUp();
    const said = async (args: unknown) => (await call("aq_export", args)).text;
    expect(await said({ width: 1080 })).toContain("width and height go together");
    expect(await said({ width: 1080, height: 1920, preset: "vertical" })).toContain("not both");
    expect(await said({ range: { from: "3", to: "1" } })).toContain("range.from has to be before");
    expect(await said({ range: { from: "0", to: "99999" } })).toContain("past the end");
    expect(await said({ timeline: "mian" })).toContain("similar: main");
    expect(await said({ version: "nope" })).toContain("the project has");
    expect(await said({ preset: "tiktok" })).toMatch(/^error invalid-params/);
    expect(orders).toEqual([]);
    const plain = toolsOn(testHost());
    expect((await plain.call("aq_export", {})).text).toMatch(/^error not-available/);
  });

  it("says that an export goes on when the task that waits for it is stopped", async () => {
    const context = setUp();
    context.exports.wait = async () => "stopped";
    for (const args of [{}, { action: "status" }, { action: "check" }]) {
      const { text, isError } = await context.call("aq_export", args);
      expect(isError).toBe(true);
      expect(text).toMatch(/^error stopped: /);
      expect(text).toContain('{"action":"status","export":"ex1"}');
    }
  });

  it("says what the code of a scene said, whole, and where", async () => {
    const text = `ReferenceError: nothingOfTheSort is not defined (scenes/title/index.html:12)`;
    const { call } = setUp({
      ...DONE,
      file: {
        ...(DONE.file as NonNullable<ExportReport["file"]>),
        issues: [{ kind: "scene-error", from: 1.2, to: 3, text, layer: "nobody" }],
      },
    });
    const told = (await call("aq_export", {})).text;
    expect(told).toContain(`1.2-3 s: the code of the scene failed: "${text}"`);
  });

  it("says why an export cannot be made here", async () => {
    const context = setUp();
    context.exports.start = async () => ({ refused: "no-room" });
    const { text, isError } = await context.call("aq_export", {});
    expect(isError).toBe(true);
    expect(text).toContain("no room");
  });

  it("writes no file while people asked for a plan first, and still looks a video over", async () => {
    const context = setUp({
      id: "check1",
      kind: "check",
      status: "done",
      timeline: "main",
      done: 1,
      check: { from: 0, to: 4, issues: [], loudness: -20 },
    });
    context.host.planFirst = () => true;
    expect((await context.call("aq_export", {})).text).toMatch(/^error plan-first/);
    expect(context.orders).toEqual([]);
    const checked = await context.call("aq_export", { action: "check" });
    expect(checked.text).toContain("No file was made");
    expect(checked.text).toContain("no black, frozen, silent or clipped stretch");
    // It says what an export makes of the sound only where that is so.
    expect(checked.text).not.toContain("-14");
  });

  it("asks people first where they want to be asked, once for all of a run if they say so", async () => {
    const context = setUp();
    const answers: Approval[] = ["no", { no: "先别导" }, "task"];
    const approve = vi.fn<(asked: ApproveRequest) => Promise<Approval>>(
      async () => answers.shift() as Approval,
    );
    Object.assign(context.host, { approve });
    const { call, caller } = context;
    const again = () => caller.beginAnswer();
    expect((await call("aq_export", { preset: "vertical" })).text).toMatch(/^error declined/);
    expect(approve.mock.calls[0]?.[0].export).toMatchObject({
      name: "片子",
      format: "vertical",
      fit: "crop",
      width: 1080,
      height: 1920,
    });
    again();
    expect((await call("aq_export", {})).text).toContain("先别导");
    expect(context.orders).toEqual([]);
    again();
    expect((await call("aq_export", {})).isError).toBe(false);
    expect((await call("aq_export", {})).isError).toBe(false);
    expect(approve).toHaveBeenCalledTimes(3);
    expect(context.orders).toHaveLength(2);
  });

  it("leaves the project alone, and says that it does something outside of it", async () => {
    const { tools, store, call } = setUp();
    const { revisionId } = store;
    expect(tools.get("aq_export")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
    });
    await call("aq_export", {});
    expect(store.revisionId).toBe(revisionId);
  });
});

describe("the rate of an export", () => {
  it("is the fraction film and television mean", () => {
    expect([24, 25, 30, 60].map(rateText)).toEqual(["24", "25", "30", "60"]);
    expect([23.976, 29.97, 59.94].map(rateText)).toEqual([
      "24000/1001",
      "30000/1001",
      "60000/1001",
    ]);
  });
});
