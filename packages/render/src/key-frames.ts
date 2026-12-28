import { TIME_TOLERANCE } from "@animaquill/core/view";
import type { EncodedPacketSink } from "mediabunny";

/** Only when frames start and which ones the file calls key frames: nothing of the pictures gets read. */
export const TIMES_ONLY = { metadataOnly: true };

/**
 * Key frames that a decoder can start at, by what is in them. A file may call others by that name: in
 * an H.264 video with open GOPs, Chrome can only start at the first of them, so to read a few frames
 * in front of any other one takes decoding everything up to there.
 */
export const REAL_KEYS = { verifyKeyPackets: true };

/**
 * Whether decoding can start at a frame after one moment of a file and up to another. While a video
 * plays this can be asked for each frame of it, and no more is read than what the file calls key
 * frames in between, which mostly are none. Looking for the last real one before a moment can take
 * reading one after the other back to the start of the file.
 */
export async function hasKeyBetween(
  packets: Pick<EncodedPacketSink, "getKeyPacket" | "getPacket">,
  after: number,
  until: number,
): Promise<boolean> {
  for (let before = until; ;) {
    const called = await packets.getKeyPacket(before, TIMES_ONLY);
    if (!called || called.timestamp <= after + TIME_TOLERANCE) return false;
    const looked = await packets.getPacket(called.timestamp, REAL_KEYS);
    if (looked?.type === "key") return true;
    before = called.timestamp - TIME_TOLERANCE;
  }
}
