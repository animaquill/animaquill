import type { EncodedPacket, PacketRetrievalOptions } from "mediabunny";
import { describe, expect, it } from "vitest";
import { hasKeyBetween } from "./key-frames.ts";

/** A file with a frame every quarter of a second, that calls one every so often a key frame. */
function file({ called, real }: { readonly called: number; readonly real: readonly number[] }) {
  const read: number[] = [];
  const packetAt = (timestamp: number, { verifyKeyPackets }: PacketRetrievalOptions = {}) => {
    const isKey = verifyKeyPackets ? real.includes(timestamp) : timestamp % called === 0;
    return { timestamp, type: isKey ? "key" : "delta" } as EncodedPacket;
  };
  const note = (timestamp: number, options?: PacketRetrievalOptions) => {
    if (!options?.metadataOnly) read.push(timestamp);
  };
  return {
    read,
    packets: {
      getKeyPacket(seconds: number, options?: PacketRetrievalOptions) {
        const at = Math.floor(seconds / called) * called;
        note(at, options);
        return Promise.resolve(at < 0 ? null : packetAt(at, options));
      },
      getPacket(seconds: number, options?: PacketRetrievalOptions) {
        const at = Math.floor(seconds * 4) / 4;
        note(at, options);
        return Promise.resolve(packetAt(at, options));
      },
    },
  };
}

describe("a key frame on the way", () => {
  it("is found without reading anything where the file calls none by that name", async () => {
    const { packets, read } = file({ called: 2, real: [0, 2, 4] });
    expect(await hasKeyBetween(packets, 2, 3.75)).toBe(false);
    expect(await hasKeyBetween(packets, 2.25, 3.75)).toBe(false);
    expect(read).toEqual([]);
  });

  it("is one that decoding can start at, after the one moment and up to the other", async () => {
    const { packets, read } = file({ called: 2, real: [0, 2, 4] });
    expect(await hasKeyBetween(packets, 3, 4.5)).toBe(true);
    expect(await hasKeyBetween(packets, 3, 4)).toBe(true);
    expect(read).toEqual([4, 4]);
    expect(await hasKeyBetween(packets, 4, 4.5)).toBe(false);
  });

  it("can be before others that only go by the name", async () => {
    const { packets, read } = file({ called: 1, real: [0, 500] });
    expect(await hasKeyBetween(packets, 499.5, 502.5)).toBe(true);
    expect(read).toEqual([502, 501, 500]);
  });

  it("is not looked for any further back than it matters", async () => {
    const { packets, read } = file({ called: 1, real: [0] });
    expect(await hasKeyBetween(packets, 500.25, 502.25)).toBe(false);
    expect(read).toEqual([502, 501]);
    // Nor before the start.
    expect(await hasKeyBetween(packets, -1, -0.5)).toBe(false);
  });
});
