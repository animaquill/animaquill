import type { DecodedChunk } from "../engine/samples.ts";
import type { MixPort } from "../mix-port.ts";
import { offerReader, RemoteReader } from "./reader-port.ts";
import { fileReader, type SoundReader } from "./reader.ts";
import { StretchReader, stretchKey } from "./stretch-reader.ts";
import { shapeOf, StretchTable, type TableCache } from "./table.ts";
import type { TimeMap } from "./time-map.ts";

/*
 * Changing the speed of sounds in a worker, away from the page and from the audio thread. The page
 * opens a sound at a speed and gets a `SoundReader`. All that are open share their tables, by the
 * sound and the speed: many clips of one recording have one table.
 */

/** What to change the speed of: a file, which the worker reads itself, or a reader on the page. */
export type StretchSource =
  | { readonly key: string; readonly file: Blob }
  | { readonly key: string; readonly reader: SoundReader };

export interface StretchRequest {
  readonly source: StretchSource;
  readonly map: TimeMap;
  /** See `StretchOptions`. */
  readonly pitch?: number;
  readonly missing?: "wait" | "start";
}

type ToStretcher =
  | {
      readonly kind: "open";
      readonly id: number;
      readonly key: string;
      readonly file?: Blob;
      /** Where the page offers the reader, where it is no file. */
      readonly from?: MessagePort;
      /** Where to offer the outcome. */
      readonly to: MessagePort;
      readonly map: TimeMap;
      readonly pitch: number;
      readonly missing: "wait" | "start";
    }
  | {
      readonly kind: "prepare";
      readonly id: number;
      readonly ask: number;
      readonly from: number;
      readonly to: number;
      readonly first: number;
    }
  | { readonly kind: "cancel"; readonly ask: number }
  | { readonly kind: "close"; readonly id: number };

interface FromStretcher {
  readonly kind: "prepared";
  readonly ask: number;
  readonly message?: string;
}

/** The worker's side. `cache` keeps tables for the next time. */
export function serveStretch(port: MixPort, cache?: TableCache): void {
  const tables = new Map<string, StretchTable>();
  const open = new Map<number, { reader: StretchReader; close: () => void }>();
  const preparing = new Map<number, AbortController>();
  const answer = (message: FromStretcher) => port.postMessage(message, []);

  port.addEventListener("message", ({ data }: MessageEvent<ToStretcher>) => {
    if (data.kind === "open") {
      const { key, file, from, to, map, pitch, missing } = data;
      const remote = from && new RemoteReader(from, key);
      const source = file ? fileReader(file, key) : remote;
      if (!source) return;
      const shape = shapeOf(map, pitch);
      const id = `${key}/${shape.key}`;
      let table = tables.get(id);
      // The one it came from may be closed by now, and this one is the same sound.
      if (table) table.source = source;
      else {
        table = new StretchTable(source, shape, { ...(cache && { cache }) });
        tables.set(id, table);
      }
      const reader = new StretchReader(source, map, { pitch, missing, table });
      offerReader(to, reader);
      from?.start();
      to.start();
      const close = () => {
        remote?.fail(new Error("the sound was closed"));
        from?.close();
        to.close();
      };
      open.set(data.id, { reader, close });
    } else if (data.kind === "prepare") {
      const { ask, from, to, first } = data;
      const abort = new AbortController();
      preparing.set(ask, abort);
      const work = open.get(data.id)?.reader.prepare(from, to, first, abort.signal);
      void Promise.resolve(work).then(
        () => {
          preparing.delete(ask);
          answer({ kind: "prepared", ask });
        },
        (error: unknown) => {
          preparing.delete(ask);
          answer({
            kind: "prepared",
            ask,
            message: error instanceof Error ? error.message : `${error}`,
          });
        },
      );
    } else if (data.kind === "cancel") preparing.get(data.ask)?.abort();
    else {
      open.get(data.id)?.close();
      open.delete(data.id);
    }
  });
}

/** A sound at a speed that a worker works out. */
export interface OpenStretch extends SoundReader {
  /** Works out the places for these seconds of the clock, those around `first` before others. */
  prepare(from: number, to: number, first?: number, signal?: AbortSignal): Promise<void>;
  close(): void;
}

/** The page's side of `serveStretch`. */
export class Stretcher {
  readonly #port: MixPort;
  readonly #preparing = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();
  readonly #open = new Map<number, RemoteReader>();
  #ids = 0;
  #failed: Error | undefined;

  constructor(port: MixPort) {
    this.#port = port;
    port.addEventListener("message", ({ data }: MessageEvent<FromStretcher>) => {
      const waiting = this.#preparing.get(data.ask);
      this.#preparing.delete(data.ask);
      if (data.message === undefined) waiting?.resolve();
      else waiting?.reject(new Error(data.message));
    });
  }

  /** The worker is gone: everything that is open or waits fails with this. */
  fail(error: Error): void {
    this.#failed = error;
    for (const reader of this.#open.values()) reader.fail(error);
    for (const { reject } of this.#preparing.values()) reject(error);
    this.#preparing.clear();
  }

  open({ source, map, pitch = 1, missing = "wait" }: StretchRequest): OpenStretch {
    if (this.#failed) throw this.#failed;
    this.#ids += 1;
    const id = this.#ids;
    const outcome = new MessageChannel();
    const remote = new RemoteReader(outcome.port1, source.key);
    this.#open.set(id, remote);
    outcome.port1.start();
    const transfer: Transferable[] = [outcome.port2];
    let from: MessageChannel | undefined;
    if ("reader" in source) {
      from = new MessageChannel();
      offerReader(from.port1, source.reader);
      from.port1.start();
      transfer.push(from.port2);
    }
    const message: ToStretcher = {
      kind: "open",
      id,
      key: source.key,
      ...("file" in source && { file: source.file }),
      ...(from && { from: from.port2 }),
      to: outcome.port2,
      map,
      pitch,
      missing,
    };
    this.#port.postMessage(message, transfer);
    return {
      key: stretchKey(source.key, map, pitch),
      read: (start: number, end: number): AsyncIterable<DecodedChunk> => remote.read(start, end),
      prepare: (start, end, first = start, signal) => this.#prepare(id, start, end, first, signal),
      close: () => {
        if (!this.#open.delete(id)) return;
        remote.fail(new Error("the sound was closed"));
        this.#port.postMessage({ kind: "close", id } satisfies ToStretcher, []);
        outcome.port1.close();
        from?.port1.close();
      },
    };
  }

  #prepare(
    id: number,
    from: number,
    to: number,
    first: number,
    signal?: AbortSignal,
  ): Promise<void> {
    if (this.#failed) return Promise.reject(this.#failed);
    if (signal?.aborted) return Promise.resolve();
    this.#ids += 1;
    const ask = this.#ids;
    const cancel = () => this.#port.postMessage({ kind: "cancel", ask } satisfies ToStretcher, []);
    signal?.addEventListener("abort", cancel, { once: true });
    return new Promise<void>((resolve, reject) => {
      this.#preparing.set(ask, { resolve, reject });
      this.#port.postMessage(
        { kind: "prepare", id, ask, from, to, first } satisfies ToStretcher,
        [],
      );
    }).finally(() => signal?.removeEventListener("abort", cancel));
  }
}
