import type { Page } from "@playwright/test";
import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  Output,
  WebMOutputFormat,
} from "mediabunny";

/** A webm file with Opus, as screen recordings have: a tone in each channel, with some noise. */
export async function opusFile(page: Page, length: number): Promise<Buffer> {
  const encoded = await page.evaluate(async (seconds) => {
    const RATE = 48_000;
    const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
    const chunks: { data: string; timestamp: number; duration: number }[] = [];
    let description = "";
    const encoder = new AudioEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        const { timestamp, duration } = chunk;
        chunks.push({ data: base64(data), timestamp, duration: duration ?? 20_000 });
        const given = meta?.decoderConfig?.description;
        if (!given || description) return;
        description = base64(
          ArrayBuffer.isView(given)
            ? new Uint8Array(given.buffer, given.byteOffset, given.byteLength)
            : new Uint8Array(given),
        );
      },
      error: (error) => console.warn(error),
    });
    encoder.configure({ codec: "opus", sampleRate: RATE, numberOfChannels: 2, bitrate: 128_000 });
    let noise = 1;
    for (let at = 0; at < seconds * RATE; at += RATE / 10) {
      const frames = RATE / 10;
      const data = new Float32Array(frames * 2);
      for (let index = 0; index < frames; index += 1) {
        noise = (noise * 1_103_515_245 + 12_345) % 2_147_483_648;
        const t = (at + index) / RATE;
        data[index] = 0.4 * Math.sin(2 * Math.PI * 330 * t);
        data[frames + index] =
          0.3 * Math.sin(2 * Math.PI * 440 * t) + 0.1 * (noise / 2 ** 31 - 0.5);
      }
      const samples = new AudioData({
        format: "f32-planar",
        sampleRate: RATE,
        numberOfChannels: 2,
        numberOfFrames: frames,
        timestamp: Math.round((at / RATE) * 1e6),
        data,
      });
      encoder.encode(samples);
      samples.close();
    }
    await encoder.flush();
    encoder.close();
    return { chunks, description };
  }, length);
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() });
  const source = new EncodedAudioPacketSource("opus");
  output.addAudioTrack(source);
  await output.start();
  const decoderConfig = {
    codec: "opus",
    sampleRate: 48_000,
    numberOfChannels: 2,
    ...(encoded.description && { description: Buffer.from(encoded.description, "base64") }),
  };
  for (const [index, { data, timestamp, duration }] of encoded.chunks.entries()) {
    const bytes = Buffer.from(data, "base64");
    await source.add(
      new EncodedPacket(bytes, "key", timestamp / 1e6, duration / 1e6),
      index === 0 ? { decoderConfig } : undefined,
    );
  }
  await output.finalize();
  const { buffer } = output.target as BufferTarget;
  if (!buffer) throw new Error("No file");
  return Buffer.from(buffer);
}
