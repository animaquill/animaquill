import { describe, expect, test } from "vitest";
import { looksLikeMedia, unreadableBy, whyUnreadable } from "./unreadable.ts";

const bytes = (text: string) => new Uint8Array([...text].map((letter) => letter.charCodeAt(0)));

describe("why a file cannot be read", () => {
  test("goes by what is in the file before its name", () => {
    expect(unreadableBy(bytes("RIFF1234AVI LIST"), "片头.mp4", "video/mp4")).toEqual({
      reason: "format",
      format: "AVI",
      kind: "video",
    });
    expect(unreadableBy(bytes("8BPS...."), "海报.jpg", "image/jpeg")).toMatchObject({
      format: "PSD",
    });
  });

  test("knows the formats that share how they begin by their name", () => {
    const head = new Uint8Array([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11]);
    expect(unreadableBy(head, "旧视频.wmv", "")).toMatchObject({ format: "WMV", kind: "video" });
    expect(unreadableBy(head, "旧歌.wma", "")).toMatchObject({ format: "WMA", kind: "audio" });
  });

  test("tells a broken file from one that is no media", () => {
    expect(unreadableBy(bytes("nothing"), "采访.mp4", "video/mp4")).toEqual({ reason: "broken" });
    expect(unreadableBy(bytes("nothing"), "无名", "image/png")).toEqual({ reason: "broken" });
    expect(unreadableBy(bytes("%PDF-1.7"), "说明.pdf", "application/pdf")).toEqual({
      reason: "type",
    });
  });

  test("an empty file is broken whatever its name says", async () => {
    expect(await whyUnreadable(new Blob([]), "空.avi")).toEqual({ reason: "broken" });
  });

  test("a folder brings in what looks like media", () => {
    expect(looksLikeMedia("片子.MOV")).toBe(true);
    expect(looksLikeMedia("照片.heic")).toBe(true);
    expect(looksLikeMedia("手写体.TTF")).toBe(true);
    expect(looksLikeMedia(".DS_Store")).toBe(false);
    expect(looksLikeMedia("剪辑说明.txt")).toBe(false);
  });
});
