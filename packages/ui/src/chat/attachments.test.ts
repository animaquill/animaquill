import { memoryChatImages, type WindowMemory } from "@animaquill/host";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatAttachments } from "./attachments.ts";

// Making a picture smaller takes a canvas, which is not what this is about.
vi.mock("./shots.ts", async (original) => ({
  ...(await original<typeof import("./shots.ts")>()),
  shotOf: async () => ({ blob: new Blob(["small"], { type: "image/png" }), width: 4, height: 4 }),
}));

afterEach(() => vi.restoreAllMocks());

describe("addresses of pictures to show", () => {
  it("are made once while held, and revoked when the last holder lets go", async () => {
    const images = memoryChatImages();
    const made = vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:one");
    const revoked = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const ref = await images.save(new Blob([new Uint8Array([1])], { type: "image/jpeg" }), {
      width: 1,
      height: 1,
    });
    const attachments = new ChatAttachments({
      images,
      side: () => 1568,
      maxBytes: () => 1_000_000,
    });
    // A thumbnail and the large picture of the same.
    expect(await attachments.holdUrl(ref.image)).toBe("blob:one");
    expect(await attachments.holdUrl(ref.image)).toBe("blob:one");
    expect(made).toHaveBeenCalledTimes(1);
    attachments.releaseUrl(ref.image);
    await Promise.resolve();
    expect(revoked).not.toHaveBeenCalled();
    attachments.releaseUrl(ref.image);
    await vi.waitFor(() => expect(revoked).toHaveBeenCalledWith("blob:one"));
    // Held again, it is made again; a picture not here has none, and nothing to revoke.
    await attachments.holdUrl(ref.image);
    expect(made).toHaveBeenCalledTimes(2);
    expect(await attachments.holdUrl("sha256:none")).toBeUndefined();
    attachments.releaseUrl("sha256:none");
    attachments.releaseUrl("sha256:never-held");
    expect(revoked).toHaveBeenCalledTimes(1);
  });
});

describe("pictures people add", () => {
  const file = (name: string, type = "image/png") => new File([name], name, { type });

  function setup() {
    const words = new Map<string, string>();
    const memory = {
      read: (key: string) => words.get(key),
      write: (key: string, value: string) => void words.set(key, value),
    } as unknown as WindowMemory;
    const images = memoryChatImages();
    vi.stubGlobal("createImageBitmap", async (from: File) => {
      if (from.name.endsWith(".heic")) throw new Error("no");
      return { width: 4, height: 4, close() {} };
    });
    const open = () =>
      new ChatAttachments({ images, memory, side: () => 1568, maxBytes: () => 1_000_000 });
    const states = (of: ChatAttachments) =>
      of
        .list("p", "c")
        .map((item) =>
          item.state === "ready"
            ? `${item.picture.label}: ready`
            : `${item.label}: ${item.state === "failed" ? item.why : item.state}`,
        );
    return { images, open, states };
  }
  afterEach(() => vi.unstubAllGlobals());

  it("all show at once as on their way, and a reload meanwhile says which ones are gone", async () => {
    const { images, open, states } = setup();
    const save = images.save.bind(images);
    let release = () => {};
    let count = 0;
    vi.spyOn(images, "save").mockImplementation(async (...args) => {
      count += 1;
      if (count === 2) await new Promise<void>((resolve) => (release = resolve));
      return save(...args);
    });
    const attachments = open();
    const done = attachments.add("p", "c", [file("一.png"), file("二.png"), file("三.png")]);
    expect(states(attachments)).toEqual(["一.png: working", "二.png: working", "三.png: working"]);
    expect(attachments.busy("p", "c")).toBe(true);
    await vi.waitFor(() => expect(count).toBe(2));

    // The page goes here.
    const after = open();
    expect(states(after)).toEqual(["一.png: ready", "二.png: unsaved", "三.png: unsaved"]);
    expect(after.busy("p", "c")).toBe(false);
    expect(after.ready("p", "c")).toHaveLength(1);

    release();
    expect(await done).toBeUndefined();
    expect(states(attachments)).toEqual(["一.png: ready", "二.png: ready", "三.png: ready"]);
    expect(states(open())).toEqual(states(attachments));
  });

  it("say so where the browser does not keep them, also after a reload, until taken out", async () => {
    const { images, open, states } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(images, "save").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const attachments = open();
    await attachments.add("p", "c", [file("一.png")]);
    expect(states(attachments)).toEqual(["一.png: unsaved"]);
    const after = open();
    expect(states(after)).toEqual(["一.png: unsaved"]);
    after.remove("p", "c", after.list("p", "c")[0]?.id ?? "");
    expect(states(open())).toEqual([]);
  });

  it("come in as far as there is room, and what is no picture stays out", async () => {
    const { open, states } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const attachments = open();
    expect(await attachments.add("p", "c", [file("字.txt", "text/plain"), file("一.png")])).toBe(
      "notPicture",
    );
    expect(await attachments.add("p", "c", [file("照片.heic", "image/heic")])).toBe("unreadable");
    const many = Array.from({ length: 9 }, (_, index) => file(`${index}.png`));
    expect(await attachments.add("p", "c", many)).toBe("full");
    expect(states(attachments)).toHaveLength(8);
  });
});
