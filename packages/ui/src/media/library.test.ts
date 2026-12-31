import { computePeaks } from "@animaquill/audio";
import { USER } from "@animaquill/core";
import { hashFile, probeMedia, type MediaFacts } from "@animaquill/media";
import type { Asset } from "@animaquill/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryLibrary, memoryAddress } from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import type { MediaMessages } from "./library.ts";
import type { FailedFile, ImportReport } from "./import-report.ts";
import { ASK_BEFORE_COPYING_BYTES, MediaLibrary } from "./library.ts";
import type { FolderAssets } from "../folder/assets.ts";
import { encodeStrip, StripMaker } from "./strips.ts";

vi.mock("@animaquill/media", async (original) => ({
  ...(await original<typeof import("@animaquill/media")>()),
  probeMedia: vi.fn(async (file: File) =>
    file.type.startsWith("video/")
      ? { kind: "video", duration: 4, width: 2, height: 2, hasAudio: file.name.includes("有声") }
      : { kind: "image", width: 1, height: 1 },
  ),
}));

vi.mock("@animaquill/audio", async (original) => ({
  ...(await original<typeof import("@animaquill/audio")>()),
  computePeaks: vi.fn(async () => new Uint8Array([1])),
}));

vi.mock("./strips.ts", async (original) => ({
  ...(await original<typeof import("./strips.ts")>()),
  encodeStrip: vi.fn(async () => new Blob(["缩略图条"])),
}));

const CONTENT = new File(["这是一张图片"], "封面.png", { type: "image/png" });

async function setup(folder: () => FolderAssets | undefined = () => undefined) {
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
  const messages = {
    imported: vi.fn<(report: ImportReport) => void>(),
    failed: vi.fn<(file: FailedFile) => void>(),
    confirmCopy: vi.fn<(name: string, bytes: number) => Promise<boolean>>(async () => true),
    otherKind: vi.fn<(name: string) => void>(),
    losesSound: vi.fn<MediaMessages["losesSound"]>(async () => undefined),
  };
  const library = new MediaLibrary(session, projects, messages, "", folder);
  await session.create("我的项目");
  const store = session.store;
  if (!store) throw new Error("No project");
  const id = store.getState().manifest.id;
  /** A project that knows a file this host does not have, as after an import without it. */
  const knowFile = (hash: string, fields: Partial<Asset> = {}) =>
    store.execute({
      type: "asset.add",
      params: {
        id: "cover",
        asset: { kind: "image", path: "assets/cover.png", hash, ...fields },
      },
    });
  const assets = () => Object.keys(store.getState().assets ?? {});
  return { projects, session, store, library, messages, id, knowFile, assets };
}

/** Lets what is waiting for timers and promises go on. */
const settle = async () => {
  for (let round = 0; round < 6; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
};

/** Whatever takes that long on a file waits for `goOn`, and says so with `begun`. */
function held() {
  const [begun, going] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const wait = async () => {
    begun.resolve();
    await going.promise;
  };
  return { begun: begun.promise, goOn: () => going.resolve(), wait };
}

/** What asks for a file of the project waits, once it has it. */
function holdReading(projects: MemoryLibrary, id: string) {
  const hold = held();
  const media = projects.media(id);
  const read = vi.fn(media.get);
  vi.spyOn(projects, "media").mockImplementation(() => ({
    ...media,
    get: async (hash) => {
      const kept = await read(hash);
      await hold.wait();
      return kept;
    },
  }));
  return { ...hold, read };
}

/** Looking into the next file waits, and finds this. */
function holdFacts(facts: MediaFacts | undefined) {
  const hold = held();
  vi.mocked(probeMedia).mockImplementationOnce(async () => {
    await hold.wait();
    return facts;
  });
  return hold;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("files people bring in together", () => {
  const picture = (name: string, text: string) => new File([text], name, { type: "image/png" });

  it("are one report: what came in, what was there, and what did not come in", async () => {
    const { library, messages } = await setup();
    const [first] = await library.importFiles([CONTENT]);
    messages.imported.mockClear();
    const ids = await library.importBatch({
      files: [picture("一.png", "一"), CONTENT, picture("二.png", "二")],
      failed: [{ name: "空的", problem: { reason: "empty-folder" } }],
    });
    expect(ids).toHaveLength(3);
    expect(ids[1]).toBe(first);
    expect(messages.imported).toHaveBeenCalledOnce();
    const report = messages.imported.mock.calls[0]?.[0];
    expect(report?.added.map(({ name }) => name)).toEqual(["一.png", "二.png"]);
    expect(report?.known).toEqual([{ id: first, name: "封面.png", file: "封面.png" }]);
    expect(report?.failed).toEqual([{ name: "空的", problem: { reason: "empty-folder" } }]);
  });

  it("get a number where another file has their name, and say which", async () => {
    const { library, messages, store } = await setup();
    const [first] = await library.importFiles([picture("片头.png", "旧的")]);
    messages.imported.mockClear();
    const [second] = await library.importFiles([picture("片头.png", "新的")]);
    expect(store.getState().assets?.[second ?? ""]?.name).toBe("片头 (2).png");
    expect(messages.imported.mock.calls[0]?.[0].sameName).toEqual([
      { id: second, name: "片头 (2).png", other: first },
    ]);
  });

  it("stop where people say so: what came in stays, and the rest does not", async () => {
    const { library, assets } = await setup();
    library.subscribe(() => {
      const progress = library.getProgress();
      if (progress?.name === "二.png") progress.stop();
    });
    const files = ["一", "二", "三"].map((name) => picture(`${name}.png`, name));
    await library.importBatch({ files });
    expect(assets().length).toBeLessThan(3);
    expect(library.getProgress()).toBeUndefined();
  });
});

describe("a file the project knows but this browser does not have", () => {
  it("comes back when people bring in that very file", async () => {
    const { projects, library, id, knowFile, assets } = await setup();
    const hash = await hashFile(CONTENT);
    knowFile(hash);
    expect(await projects.media(id).get(hash)).toBeUndefined();

    expect(await library.importFiles([CONTENT])).toEqual(["cover"]);
    expect(assets()).toEqual(["cover"]);
    expect(await (await projects.media(id).get(hash))?.text()).toBe("这是一张图片");
  });

  it("tells whatever looked for it in vain to look again", async () => {
    const { library, knowFile } = await setup();
    const hash = await hashFile(CONTENT);
    knowFile(hash);
    expect(await library.urlOf("cover")).toBeUndefined();
    const onRestored = vi.fn<(hash: string) => void>();
    library.onRestored(onRestored);
    const changed = vi.fn<() => void>();
    library.subscribe(changed);
    const before = library.getRestored();

    await library.importFiles([CONTENT]);

    expect(onRestored).toHaveBeenCalledExactlyOnceWith(hash);
    expect(library.getRestored()).toBe(before + 1);
    expect(changed).toHaveBeenCalled();
    expect(await library.urlOf("cover")).toMatch(/^blob:/);
  });

  it("is found also when another tool wrote its hash in another way", async () => {
    const { projects, library, id, knowFile, assets } = await setup();
    const digest = await crypto.subtle.digest("SHA-256", await CONTENT.arrayBuffer());
    const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0"));
    const hash = `sha256-${hex.join("")}`;
    knowFile(hash);
    await library.importFiles([CONTENT]);
    expect(assets()).toEqual(["cover"]);
    expect(await projects.media(id).get(hash)).toBeDefined();
  });

  it("says so when there is no room for it", async () => {
    const { projects, library, messages, knowFile } = await setup();
    knowFile(await hashFile(CONTENT));
    projects.failing = true;
    expect(await library.importFiles([CONTENT])).toEqual([]);
    expect(messages.imported).toHaveBeenCalledWith(
      expect.objectContaining({ failed: [{ name: "封面.png", problem: { reason: "not-kept" } }] }),
    );
  });

  it("says why when the project does not take it", async () => {
    const { library, messages, store } = await setup();
    const lock = { tags: [{ name: "定稿", locked: true }] };
    store.execute({ type: "project.setTags", params: lock });
    expect(await library.importFiles([CONTENT])).toEqual([]);
    expect(messages.imported.mock.calls[0]?.[0].failed).toMatchObject([
      { name: "封面.png", problem: { reason: "refused" } },
    ]);
  });

  it("is left alone when it is here, and nothing has to look again", async () => {
    const { projects, library, id, assets } = await setup();
    const [first] = await library.importFiles([CONTENT]);
    const hash = await hashFile(CONTENT);
    const kept = await projects.media(id).get(hash);
    const onRestored = vi.fn<(hash: string) => void>();
    library.onRestored(onRestored);

    expect(await library.importFiles([new File([CONTENT], "别的名字.png")])).toEqual([first]);
    expect(assets()).toEqual([first]);
    expect(await projects.media(id).get(hash)).toBe(kept);
    expect(onRestored).not.toHaveBeenCalled();
  });

  it("stops being told about when asked to", async () => {
    const { library, knowFile } = await setup();
    knowFile(await hashFile(CONTENT));
    const onRestored = vi.fn<(hash: string) => void>();
    library.onRestored(onRestored)();
    await library.importFiles([CONTENT]);
    expect(onRestored).not.toHaveBeenCalled();
  });
});

describe("a project that people close meanwhile", () => {
  const VIDEO = new File(["有声的视频"], "有声.mp4", { type: "video/mp4" });

  /** Working out the next hash waits. */
  function holdHash() {
    const hold = held();
    const { digest } = SubtleCrypto.prototype;
    vi.spyOn(crypto.subtle, "digest").mockImplementationOnce(async (...given) => {
      await hold.wait();
      return digest.apply(crypto.subtle, given);
    });
    return hold;
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gets no frames and no waveforms of videos whose turn had not come", async () => {
    const { library, session, projects, id } = await setup();
    const other = new File(["有声的另一个视频"], "有声2.mp4", { type: "video/mp4" });
    const videos = await library.importFiles([VIDEO, other]);
    expect(videos).toHaveLength(2);
    const hold = holdReading(projects, id);
    const make = vi.spyOn(StripMaker.prototype, "make").mockResolvedValue(undefined);
    vi.mocked(computePeaks).mockClear();
    for (const video of videos) {
      library.stripOf(video);
      library.peaksOfAsset(video);
    }
    await hold.begun;
    await session.close();
    hold.goOn();
    await settle();
    // The first ones had begun, which goes no further than looking for what they need.
    const hash = await hashFile(other);
    expect(hold.read.mock.calls.flat().filter((name) => name.includes(hash))).toEqual([]);
    expect(make).not.toHaveBeenCalled();
    expect(computePeaks).not.toHaveBeenCalled();
  });

  it("does not get the waveform that was being worked out", async () => {
    const { library, session, projects } = await setup();
    const [video = ""] = await library.importFiles([VIDEO]);
    const before = [...projects.files.keys()];
    const hold = held();
    vi.mocked(computePeaks).mockImplementationOnce(async () => {
      await hold.wait();
      return new Uint8Array([1]);
    });
    library.peaksOfAsset(video);
    await hold.begun;
    await session.close();
    hold.goOn();
    await settle();
    expect([...projects.files.keys()]).toEqual(before);
  });

  /** A video whose frames are asked for, with what they come as. */
  async function withStrip() {
    const all = await setup();
    const [video = ""] = await all.library.importFiles([VIDEO]);
    const before = [...all.projects.files.keys()];
    const image = { close: vi.fn<() => void>() } as unknown as ImageBitmap;
    const make = vi.spyOn(StripMaker.prototype, "make").mockResolvedValue(image);
    vi.mocked(encodeStrip).mockClear();
    return { ...all, video, before, image, make };
  }

  it("does not get the frames that were being made", async () => {
    const { library, session, projects, video, before, image, make } = await withStrip();
    const hold = held();
    make.mockImplementationOnce(async () => {
      await hold.wait();
      return image;
    });
    library.stripOf(video);
    await hold.begun;
    await session.close();
    hold.goOn();
    await vi.waitFor(() => expect(image.close).toHaveBeenCalledOnce());
    expect(encodeStrip).not.toHaveBeenCalled();
    expect([...projects.files.keys()]).toEqual(before);
  });

  it("does not get the frames that were being written down", async () => {
    const { library, session, projects, video, before, image } = await withStrip();
    const hold = held();
    vi.mocked(encodeStrip).mockImplementationOnce(async () => {
      await hold.wait();
      return new Blob(["缩略图条"]);
    });
    library.stripOf(video);
    await hold.begun;
    await session.close();
    hold.goOn();
    await vi.waitFor(() => expect(image.close).toHaveBeenCalledOnce());
    expect([...projects.files.keys()]).toEqual(before);
  });

  it("does not get a file whose hash was still being worked out", async () => {
    const { library, session, projects, messages } = await setup();
    const hold = holdHash();
    const importing = library.importFiles([CONTENT]);
    await hold.begun;
    await session.close();
    hold.goOn();
    expect(await importing).toEqual([]);
    expect([...projects.files.keys()]).toEqual([]);
    expect(messages.imported).not.toHaveBeenCalled();
  });

  it("has a file it lacked when people come back, though they left while its hash was worked out", async () => {
    const { library, session, knowFile, id } = await setup();
    const hash = await hashFile(CONTENT);
    knowFile(hash);
    const hold = holdHash();
    const importing = library.importFiles([CONTENT]);
    await hold.begun;
    await session.close();
    expect(await session.open(id)).toBe(true);
    expect(await library.urlOf("cover")).toBeUndefined();
    hold.goOn();
    await importing;
    expect(await (await library.fileOf(hash))?.text()).toBe("这是一张图片");
    expect(await library.urlOf("cover")).toMatch(/^blob:/);
  });

  it("has a file it lacked when people come back, though they left while it was looked for", async () => {
    const { library, session, projects, knowFile, id } = await setup();
    const hash = await hashFile(CONTENT);
    knowFile(hash);
    const hold = holdReading(projects, id);
    const importing = library.importFiles([CONTENT]);
    await hold.begun;
    await session.close();
    hold.goOn();
    await importing;
    expect(await session.open(id)).toBe(true);
    expect(await (await library.fileOf(hash))?.text()).toBe("这是一张图片");
    expect(await library.urlOf("cover")).toMatch(/^blob:/);
  });

  it("does not get back a file it lacked once it is removed, and says nothing", async () => {
    const { library, session, projects, messages, knowFile, id } = await setup();
    knowFile(await hashFile(CONTENT));
    const hold = holdReading(projects, id);
    const importing = library.importFiles([CONTENT]);
    await hold.begun;
    await session.close();
    await projects.remove(id);
    hold.goOn();
    expect(await importing).toEqual([]);
    expect([...projects.files.keys()]).toEqual([]);
    expect(messages.imported).not.toHaveBeenCalled();
    expect(messages.failed).not.toHaveBeenCalled();
  });

  it("does not get another file for an asset, and says nothing", async () => {
    const { library, session, projects, messages, knowFile } = await setup();
    knowFile(await hashFile(CONTENT));
    const hold = holdHash();
    const replacing = library.replaceFile("cover", { file: CONTENT });
    await hold.begun;
    await session.close();
    hold.goOn();
    expect(await replacing).toBe(false);
    expect([...projects.files.keys()]).toEqual([]);
    expect(messages.failed).not.toHaveBeenCalled();
  });

  /** The file that people choose for an asset, one that was put in its place, and its new place. */
  const [CHOSEN, IN_PLACE, MOVED] = [
    [
      "chosen for",
      (library: MediaLibrary) => library.replaceFile("cover", { path: "assets/新.png" }),
    ],
    ["put in the place of", (library: MediaLibrary) => library.useNewFile("cover")],
    ["moved from", (library: MediaLibrary) => library.usePlace("cover", "assets/新.png")],
  ] as const;

  it.each([CHOSEN, IN_PLACE, MOVED])(
    "does not hear of a file %s an asset that is not in its folder any more",
    async (_, take) => {
      const hold = held();
      const fileAt = async () => {
        await hold.wait();
        return { kind: "missing" };
      };
      const { library, session, messages, knowFile } = await setup(
        () => ({ fileAt }) as unknown as FolderAssets,
      );
      knowFile(await hashFile(CONTENT));
      const taking = take(library);
      await hold.begun;
      await session.close();
      hold.goOn();
      expect(await taking).toBe(false);
      expect(messages.failed).not.toHaveBeenCalled();
    },
  );

  describe.each([CHOSEN, IN_PLACE])("does not hear of a file %s an asset", (_, take) => {
    it.each([
      ["that cannot be read", undefined],
      ["of another kind", { kind: "video", duration: 4 } as const],
    ])("%s", async (_kind, facts) => {
      const hash = await hashFile(CONTENT);
      const fileAt = async () => ({ kind: "there", file: CONTENT, hash });
      const { library, session, messages, knowFile } = await setup(
        () => ({ fileAt }) as unknown as FolderAssets,
      );
      knowFile(hash);
      const hold = holdFacts(facts);
      const taking = take(library);
      await hold.begun;
      await session.close();
      hold.goOn();
      expect(await taking).toBe(false);
      expect(messages.failed).not.toHaveBeenCalled();
      expect(messages.otherKind).not.toHaveBeenCalled();
    });
  });

  it.each([
    ["left", (all: Awaited<ReturnType<typeof setup>>) => all.session.close()],
    ["stopped it", async ({ library }: { library: MediaLibrary }) => library.getProgress()?.stop()],
  ])("asks about no large file where people %s while it was looked into", async (_, leave) => {
    const copyIn = vi.fn();
    const all = await setup(() => ({ copyIn }) as unknown as FolderAssets);
    const hold = holdFacts({ kind: "image", width: 1, height: 1 });
    const large = new File(["很大的图片"], "大图.png", { type: "image/png" });
    Object.defineProperty(large, "size", { value: ASK_BEFORE_COPYING_BYTES });
    const importing = all.library.importFiles([large]);
    await hold.begun;
    await leave(all);
    hold.goOn();
    expect(await importing).toEqual([]);
    expect(all.messages.confirmCopy).not.toHaveBeenCalled();
    expect(copyIn).not.toHaveBeenCalled();
    expect(all.messages.failed).not.toHaveBeenCalled();
  });

  it("does not get a large file that people agree to copy only then", async () => {
    const copyIn = vi.fn();
    const { library, session, messages, knowFile } = await setup(
      () => ({ copyIn }) as unknown as FolderAssets,
    );
    knowFile(await hashFile(CONTENT));
    const hold = held();
    messages.confirmCopy.mockImplementationOnce(async () => {
      await hold.wait();
      return true;
    });
    const large = new File(["很大的图片"], "大图.png", { type: "image/png" });
    Object.defineProperty(large, "size", { value: ASK_BEFORE_COPYING_BYTES });
    const replacing = library.replaceFile("cover", { file: large });
    await hold.begun;
    await session.close();
    hold.goOn();
    expect(await replacing).toBe(false);
    expect(copyIn).not.toHaveBeenCalled();
  });

  it.each([
    ["brought in", (library: MediaLibrary) => library.importFiles([CONTENT]), []],
    [
      "chosen for an asset",
      (library: MediaLibrary) => library.replaceFile("cover", { file: CONTENT }),
      false,
    ],
  ])("leaves the folder of the next one alone with a file %s", async (_, take, result) => {
    const copyIn = vi.fn();
    let folder: FolderAssets | undefined;
    const { library, session, projects, messages, knowFile, id } = await setup(() => folder);
    knowFile("sha256-another");
    const hold = held();
    const media = projects.media(id);
    vi.spyOn(projects, "media").mockImplementation(() => ({
      ...media,
      put: async (hash, file) => {
        await hold.wait();
        await media.put(hash, file);
      },
    }));
    const taking = take(library);
    await hold.begun;
    await session.create("另一个项目");
    folder = { copyIn } as unknown as FolderAssets;
    hold.goOn();
    expect(await taking).toEqual(result);
    expect(copyIn).not.toHaveBeenCalled();
    expect(messages.failed).not.toHaveBeenCalled();
  });

  it("does not get a voice, and says nothing", async () => {
    const { library, session, projects, messages } = await setup();
    const hold = holdHash();
    const keeping = library.keepTake(new File(["声音"], "录音.wav"), new Uint8Array([1]));
    await hold.begun;
    await session.close();
    hold.goOn();
    expect(await keeping).toBeUndefined();
    expect([...projects.files.keys()]).toEqual([]);
    expect(messages.failed).not.toHaveBeenCalled();
  });

  it("is not named when a file could not be kept because the project is gone", async () => {
    const { library, session, projects, messages, knowFile, id } = await setup();
    knowFile(await hashFile(CONTENT));
    const media = projects.media(id);
    vi.spyOn(projects, "media").mockImplementation(() => ({
      ...media,
      put: async (hash, file) => {
        await session.close();
        await projects.remove(id);
        await media.put(hash, file);
      },
    }));
    expect(await library.replaceFile("cover", { file: CONTENT })).toBe(false);
    expect(messages.failed).not.toHaveBeenCalled();
  });

  it("is not named when a voice could not be kept because the project is gone", async () => {
    const { library, session, projects, messages, id } = await setup();
    const media = projects.media(id);
    vi.spyOn(projects, "media").mockImplementation(() => ({
      ...media,
      put: async (hash, file) => {
        await session.close();
        await projects.remove(id);
        await media.put(hash, file);
      },
    }));
    const take = new File(["声音"], "录音.wav");
    expect(await library.keepTake(take, new Uint8Array([1]))).toBeUndefined();
    expect(messages.failed).not.toHaveBeenCalled();
  });
});

describe("what cannot be kept while the project is open", () => {
  it("is named when it is another file for an asset", async () => {
    const { library, projects, messages, knowFile } = await setup();
    knowFile(await hashFile(CONTENT));
    projects.failing = true;
    expect(await library.replaceFile("cover", { file: CONTENT })).toBe(false);
    expect(messages.failed).toHaveBeenCalledExactlyOnceWith({
      name: "封面.png",
      problem: { reason: "not-kept" },
    });
  });

  it("is named when it is a voice", async () => {
    const { library, projects, messages } = await setup();
    projects.failing = true;
    const take = new File(["声音"], "录音.wav");
    expect(await library.keepTake(take, new Uint8Array([1]))).toBeUndefined();
    expect(messages.failed).toHaveBeenCalledExactlyOnceWith({
      name: "录音.wav",
      problem: { reason: "not-kept" },
    });
  });
});

describe("another file for an asset", () => {
  it("knows whether this browser has the file of an asset", async () => {
    const { library, knowFile } = await setup();
    knowFile(await hashFile(CONTENT));
    expect(await library.hasFile("cover")).toBe(false);
    expect(await library.hasFile("nothing")).toBe(false);
    await library.importFiles([CONTENT]);
    expect(await library.hasFile("cover")).toBe(true);
  });

  it("does not take a file the project only knows of for one that is here", async () => {
    const { library, store } = await setup();
    const hash = await hashFile(CONTENT);
    const asset = { kind: "image", path: "assets/cover.png", hash, size: 18 };
    const text = JSON.stringify({ assets: { cover: asset } });
    expect(store.importFile("assets.json", text, { origin: USER }).ok).toBe(true);
    expect(await library.hasFile("cover")).toBe(false);
    await library.importFiles([CONTENT]);
    expect(await library.hasFile("cover")).toBe(true);
  });

  it("takes the place of the old one in one step, with the clips staying on the asset", async () => {
    const { projects, library, store, id, knowFile } = await setup();
    knowFile(await hashFile(CONTENT), { name: "封面" });
    const other = new File(["另一张图片的内容"], "新封面.webp", { type: "image/webp" });
    const restored = library.getRestored();
    expect(await library.replaceFile("cover", { file: other })).toBe(true);
    const asset = store.getState().assets?.["cover"];
    const hash = await hashFile(other);
    expect(asset).toMatchObject({
      name: "封面",
      hash,
      size: other.size,
      path: "assets/cover.webp",
    });
    expect(await (await projects.media(id).get(hash))?.text()).toBe("另一张图片的内容");
    expect(library.getRestored()).toBeGreaterThan(restored);
    store.undo();
    expect(store.getState().assets?.["cover"]?.path).toBe("assets/cover.png");
  });

  it("refuses a file of another kind, which the clips could not show", async () => {
    const { library, store, messages, knowFile } = await setup();
    knowFile(await hashFile(CONTENT), { kind: "video" });
    const before = store.getState().assets?.["cover"];
    expect(await library.replaceFile("cover", { file: CONTENT })).toBe(false);
    expect(messages.otherKind).toHaveBeenCalledWith("封面.png");
    expect(store.getState().assets?.["cover"]).toEqual(before);
  });

  describe("without sound, where its sound plays on the timeline", () => {
    const video = (name: string) => new File([name], name, { type: "video/mp4" });

    async function withSound() {
      const all = await setup();
      const { library, store } = all;
      const [asset = ""] = await library.importFiles([video("有声.mp4")]);
      const media = { asset };
      const add = (id: string, kind: "video" | "audio") => [
        { type: "track.add", params: { timeline: "main", id, kind } },
        {
          type: "clip.add",
          params: {
            timeline: "main",
            track: id,
            id: `${id}-clip`,
            start: "0",
            duration: "4",
            source: { kind, media },
          },
        },
      ];
      const added = store.executeBatch([...add("v", "video"), ...add("a", "audio")]);
      expect(added).toMatchObject({ ok: true });
      const clips = () => store.getState().timelines["main"]?.clips ?? {};
      const usedBy = (id: string) =>
        (clips()[id]?.source as { media: { asset: string } } | undefined)?.media.asset;
      return { ...all, asset, usedBy };
    }

    it("asks, naming those places, and leaves all as it is where people do not say", async () => {
      const { library, store, messages, asset } = await withSound();
      const before = store.getState();
      expect(await library.replaceFile(asset, { file: video("默片.mp4") })).toBe(false);
      const uses = [{ timeline: "main", clip: "a-clip" }];
      expect(messages.losesSound).toHaveBeenCalledWith(asset, uses, true);
      expect(store.getState()).toEqual(before);
    });

    it("does not ask once people left the project while the file was looked into", async () => {
      const { library, session, messages, asset } = await withSound();
      const hold = holdFacts({ kind: "video", duration: 4, hasAudio: false });
      const replacing = library.replaceFile(asset, { file: video("默片.mp4") });
      await hold.begun;
      await session.close();
      hold.goOn();
      expect(await replacing).toBe(false);
      expect(messages.losesSound).not.toHaveBeenCalled();
    });

    it("does not ask once people left the project while the file of before was looked for", async () => {
      const { library, session, projects, messages, asset, id } = await withSound();
      const hold = holdReading(projects, id);
      const replacing = library.replaceFile(asset, { file: video("默片.mp4") });
      await hold.begun;
      await session.close();
      hold.goOn();
      expect(await replacing).toBe(false);
      expect(messages.losesSound).not.toHaveBeenCalled();
    });

    it("keeps the sound of the file of before", async () => {
      const { library, store, messages, asset, usedBy, projects, id } = await withSound();
      const before = store.getState();
      const old = before.assets?.[asset];
      messages.losesSound.mockResolvedValue("keep");
      expect(await library.replaceFile(asset, { file: video("默片.mp4") })).toBe(true);
      expect(usedBy("v-clip")).toBe(asset);
      const kept = usedBy("a-clip") ?? "";
      expect(kept).not.toBe(asset);
      const { assets = {} } = store.getState();
      expect(assets[kept]).toMatchObject({ hash: old?.hash, info: { hasAudio: true } });
      expect(assets[asset]).toMatchObject({ info: { hasAudio: false } });
      expect(assets[kept]?.path).not.toBe(assets[asset]?.path);
      expect(await (await projects.media(id).get(old?.hash ?? ""))?.text()).toBe("有声.mp4");
      // One step.
      store.undo();
      expect(store.getState()).toEqual(before);
    });

    it("goes ahead where people want that", async () => {
      const { library, store, messages, asset, usedBy } = await withSound();
      messages.losesSound.mockResolvedValue("lose");
      expect(await library.replaceFile(asset, { file: video("默片.mp4") })).toBe(true);
      expect(usedBy("a-clip")).toBe(asset);
      expect(store.getState().assets?.[asset]?.info?.hasAudio).toBe(false);
    });

    it("does not ask for a file with sound, or where only the picture is used", async () => {
      const { library, store, messages, asset } = await withSound();
      expect(await library.replaceFile(asset, { file: video("也有声.mp4") })).toBe(true);
      store.execute({ type: "clip.remove", params: { timeline: "main", clips: ["a-clip"] } });
      expect(await library.replaceFile(asset, { file: video("默片.mp4") })).toBe(true);
      expect(messages.losesSound).not.toHaveBeenCalled();
    });
  });
});
