import { USER } from "@animaquill/core";
import { hashFile } from "@animaquill/media";
import type { Asset } from "@animaquill/schema";
import { describe, expect, it, vi } from "vitest";
import type { ImportReport } from "../media/import-report.ts";
import { MediaLibrary } from "../media/library.ts";
import { MemoryLibrary, memoryAddress } from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { MissingFileWatch, type MissingFiles } from "./missing-files.ts";

vi.mock("@animaquill/media", async (original) => ({
  ...(await original<typeof import("@animaquill/media")>()),
  probeMedia: async () => ({ kind: "image", width: 1, height: 1 }),
}));

const CONTENT = new File(["这是一张图片"], "封面.png", { type: "image/png" });

/** A project in this browser that knows files it does not have, as after an import without them. */
async function setup() {
  const projects = new MemoryLibrary();
  const silent = () => {};
  const session = new ProjectSession(projects, memoryAddress(), {
    createFailed: silent,
    notFound: silent,
    openFailed: silent,
    tooNew: silent,
    damaged: silent,
    saveFailed: silent,
    saveRecovered: silent,
  });
  const fail = () => {
    throw new Error("not expected");
  };
  const reports: ImportReport[] = [];
  const messages = {
    imported: (report: ImportReport) => void reports.push(report),
    failed: fail,
    confirmCopy: async () => true,
    otherKind: fail,
    losesSound: fail,
  };
  const media = new MediaLibrary(session, projects, messages, "");
  await session.create("我的项目");
  const store = session.store;
  if (!store) throw new Error("No project");
  const hash = await hashFile(CONTENT);
  /** An asset, as assets.json says it. */
  const know = (id: string, fields: Partial<Asset> = {}) => {
    const text = store.exportFiles().files.get("assets.json") ?? '{ "assets": {} }';
    const document = JSON.parse(text);
    const asset = { kind: "image", path: `assets/${id}.png`, hash, size: 18 };
    document.assets[id] = { ...asset, ...fields };
    const result = store.importFile("assets.json", JSON.stringify(document), { origin: USER });
    expect(result.ok).toBe(true);
  };
  const watch = new MissingFileWatch(session, media, undefined);
  let snapshot: MissingFiles = new Map();
  watch.subscribe(() => (snapshot = watch.getSnapshot()));
  const read = vi.spyOn(media, "hasFile");
  return { media, know, reports, read, files: () => snapshot };
}

describe("the files of a project in this browser", () => {
  it("are missing where the browser does not have them, with where they were", async () => {
    const { know, files } = await setup();
    know("here");
    // One that does not know what its file was, as projects from before have it.
    know("old", { hash: undefined, size: undefined });
    await vi.waitFor(() => expect(files().size).toBe(2));
    expect(files().get("here")).toEqual({ asset: "here", path: "assets/here.png" });
    expect(files().get("old")).toEqual({ asset: "old", path: "assets/old.png" });
  });

  it("are read once each, however many come in after them", async () => {
    const { media, know, files, read } = await setup();
    const picture = (name: string) => new File([name], `${name}.png`, { type: "image/png" });
    for (const name of ["一", "二", "三", "四", "五"]) {
      await media.importFiles([picture(name)]);
      await new Promise((resolve) => setTimeout(resolve));
    }
    expect(read).toHaveBeenCalledTimes(5);
    expect(files().size).toBe(0);
    // One that is not there does not make it look at the others again either.
    know("a");
    await vi.waitFor(() => expect(files().size).toBe(1));
    expect(read).toHaveBeenCalledTimes(6);
    await media.importFiles([CONTENT]);
    await vi.waitFor(() => expect(files().size).toBe(0));
    expect(read).toHaveBeenCalledTimes(7);
  });

  it("are not any more once they are here", async () => {
    const { media, know, files, reports } = await setup();
    know("a");
    await vi.waitFor(() => expect(files().size).toBe(1));
    await media.importFiles([CONTENT]);
    // People are told that it is back, rather than that it came in.
    expect(reports.map(({ restored }) => restored.length)).toEqual([1]);
    await vi.waitFor(() => expect(files().size).toBe(0));
  });
});
