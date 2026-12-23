/// <reference types="node" />
import { readFileSync } from "node:fs";
import { ALL_FORMATS, BlobSource, Input } from "mediabunny";
import { describe, expect, it } from "vitest";
import { startOf } from "./from-start.ts";
import { probeMedia } from "./index.ts";

const file = (name: string, type: string) =>
  new File([readFileSync(new URL(`../../ui/e2e/fixtures/${name}`, import.meta.url))], name, {
    type,
  });

const startOfFile = async (of: File) => {
  const input = new Input({ source: new BlobSource(of), formats: ALL_FORMATS });
  try {
    return await startOf(input);
  } finally {
    input.dispose();
  }
};

describe("a file whose clock does not start at 0", () => {
  // Two seconds, as ffmpeg writes them: from 1.4 seconds on.
  const stream = file("red-blue.mpegts", "video/mp2t");

  it("starts where its first frame is", async () => {
    expect(await startOfFile(stream)).toBeCloseTo(1.4, 0);
    expect(await startOfFile(file("clip.mp4", "video/mp4"))).toBe(0);
  });

  it("is as long as what is in it", async () => {
    const facts = await probeMedia(stream);
    expect(facts).toMatchObject({ kind: "video", width: 160, height: 90, hasAudio: true });
    expect(facts?.duration).toBeGreaterThan(1.95);
    expect(facts?.duration).toBeLessThan(2.1);
  });
});
