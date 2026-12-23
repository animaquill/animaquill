import { wavOf } from "@animaquill/audio";
import { Stretcher, type OpenStretch, type TimeMap } from "@animaquill/audio/time";
import { chord, readAll, voice } from "../../audio/src/time/test-support.ts";

/** Sound at other speeds in a worker, for the browser test (`e2e/stretch.spec.ts`). */

export type LabSound = "voice" | "chord";

/** One of the sounds that a test can also make in Node, as a file. */
async function fileOf(name: LabSound, seconds: number): Promise<Blob> {
  const { rate, channels } = name === "voice" ? voice(seconds) : chord(seconds, 44_100);
  const parts = channels.map((channel) => channel as Float32Array<ArrayBuffer>);
  return wavOf(new Blob(parts), channels.length, parts[0]?.length ?? 0, rate);
}

interface Asked {
  readonly sound: LabSound;
  /** How long the sound is. */
  readonly seconds: number;
  readonly map: TimeMap;
  readonly pitch?: number;
  readonly from: number;
  readonly to: number;
}

/** Opens a sound at a speed in a worker of its own, for as long as `use` takes. */
async function withStretch<T>(asked: Asked, use: (reader: OpenStretch) => Promise<T>): Promise<T> {
  const { sound, seconds, map, pitch = 1 } = asked;
  const worker = new Worker(new URL("./stretch-worker.ts", import.meta.url), { type: "module" });
  const stretcher = new Stretcher(worker);
  worker.addEventListener("error", (event) => stretcher.fail(new Error(event.message)));
  try {
    const file = await fileOf(sound, seconds);
    return await use(stretcher.open({ source: { key: sound, file }, map, pitch }));
  } finally {
    worker.terminate();
  }
}

/** Seconds `from` up to `to` of a sound at a speed. */
export const stretched = (asked: Asked): Promise<number[][]> =>
  withStretch(asked, async (reader) => {
    const channels = await readAll(reader, asked.from, asked.to, asked.sound === "voice" ? 1 : 2);
    return channels.map((channel) => [...channel]);
  });

/** How many milliseconds the table for these seconds takes. */
export const tableTime = (asked: Asked): Promise<number> =>
  withStretch(asked, async (reader) => {
    const started = performance.now();
    await reader.prepare(asked.from, asked.to);
    return performance.now() - started;
  });
