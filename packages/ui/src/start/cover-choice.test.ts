import { COVER_BYTES, coverEtag } from "@animaquill/host";
import { memoryCoverStore } from "@animaquill/host/browser";
import { describe, expect, it, vi } from "vitest";
import { COVER_QUALITIES, encodeCover } from "../export/cover.ts";
import { MOST_PICTURE_BYTES, chooseCover, restoreAutoCover } from "./cover-choice.ts";

const image = () => ({ width: 4000, height: 3000, close: vi.fn() }) as unknown as ImageBitmap;

describe("a cover people choose", () => {
  it("is made small enough, at the best quality that is", async () => {
    const covers = memoryCoverStore();
    const asked: number[] = [];
    // A detailed picture: only the lower qualities are small enough.
    const encode = (decoded: ImageBitmap) =>
      encodeCover(async (type, quality) => {
        expect(decoded.width).toBe(4000);
        asked.push(quality);
        return new Blob([new Uint8Array(quality > 0.5 ? COVER_BYTES * 2 : COVER_BYTES - 1)], {
          type,
        });
      });
    const decoded = image();
    const outcome = await chooseCover("folder-1", new Blob(["x"], { type: "image/png" }), {
      covers,
      decode: async () => decoded,
      encode,
    });
    expect(outcome).toBe("chosen");
    expect(asked).toEqual(COVER_QUALITIES.filter((quality) => quality >= 0.45));
    expect(decoded.close).toHaveBeenCalled();
    const kept = (await covers.read(["folder-1"])).get("folder-1");
    expect(kept?.chosen).toBe(true);
    expect(kept?.picture.size).toBeLessThanOrEqual(COVER_BYTES);
  });

  it("says what is wrong with a file that is none, too large, unreadable or too detailed", async () => {
    const covers = memoryCoverStore();
    const decode = vi.fn(async () => image());
    expect(
      await chooseCover("folder-1", new Blob(["x"], { type: "text/plain" }), { covers, decode }),
    ).toBe("notPicture");
    const huge = { size: MOST_PICTURE_BYTES + 1, type: "image/png" } as Blob;
    expect(await chooseCover("folder-1", huge, { covers, decode })).toBe("tooLarge");
    expect(decode).not.toHaveBeenCalled();
    expect(
      await chooseCover("folder-1", new Blob(["x"], { type: "image/png" }), {
        covers,
        decode: () => Promise.reject(new Error("broken")),
      }),
    ).toBe("unreadable");
    expect(
      await chooseCover("folder-1", new Blob(["x"], { type: "image/png" }), {
        covers,
        decode,
        encode: async () => undefined,
      }),
    ).toBe("notSmall");
    expect((await covers.read(["folder-1"])).size).toBe(0);
  });

  it("keeps what the editor made, to go back to", async () => {
    const covers = memoryCoverStore();
    const made = new Blob(["made"], { type: "image/webp" });
    await covers.put("folder-1", {
      picture: made,
      at: 1,
      etag: await coverEtag(made),
      durationMs: 9000,
    });
    const choose = (text: string) =>
      chooseCover("folder-1", new Blob(["x"], { type: "image/png" }), {
        covers,
        decode: async () => image(),
        encode: async () => new Blob([text], { type: "image/jpeg" }),
      });
    expect(await choose("mine")).toBe("chosen");
    // Another one in its place: the way back is still the editor's.
    expect(await choose("mine too")).toBe("chosen");
    const kept = (await covers.read(["folder-1"])).get("folder-1");
    expect(await kept?.picture.text()).toBe("mine too");
    expect(kept).toMatchObject({ chosen: true, durationMs: 9000 });
    expect(await restoreAutoCover("folder-1", covers)).toBe(true);
    const back = (await covers.read(["folder-1"])).get("folder-1");
    expect(back?.chosen).toBeUndefined();
    expect(await back?.picture.text()).toBe("made");
  });

  it("goes back to none where the editor made none yet", async () => {
    const covers = memoryCoverStore();
    await chooseCover("folder-1", new Blob(["x"], { type: "image/png" }), {
      covers,
      decode: async () => image(),
      encode: async () => new Blob(["mine"], { type: "image/jpeg" }),
    });
    expect(await restoreAutoCover("folder-1", covers)).toBe(true);
    expect((await covers.read(["folder-1"])).size).toBe(0);
  });
});
