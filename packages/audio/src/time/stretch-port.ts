import type { TimeMap } from "@animaquill/core/time-map";
import { readSamples } from "../engine/decode.ts";
import type { DecodedChunk } from "../engine/samples.ts";
import type { MixPort } from "../mix-port.ts";
import { offerReader, RemoteReader } from "./reader-port.ts";
import { looped, loopedKey, type SoundLoop } from "./loop.ts";
import { fileReader, type SoundReader } from "./reader.ts";
import { StretchReader, stretchKey } from "./stretch-reader.ts";
import { shapeOf, StretchTable, type TableCache } from "./table.ts";

/*
 * Changing the speed of sounds in a worker, away from the page and from the audio thread. The page
 * opens a sound at a speed and gets a `SoundReader`. All that are open share their tables, by the
 * sound and the speed: many clips of one recording have one table.
 */

/**
 * What to change the speed of: a file, which the worker reads itself and has start over where it
 * loops, or a reader on the page.
 */
export type StretchSource =
  | { readonly key: string; readonly file: Blob; readonly loop?: SoundLoop }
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
      readonly loop?: SoundLoop;
      /** Where the page offers the reader, where it is no file. */
      readonly from?: MessagePort;
      readonly endless: boolean;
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

/** A table and the sounds that are open with it, by their number: any of them can feed it. */
interface SharedTable {
  readonly table: StretchTable;
  readonly sources: Map<number, SoundReader>;
}

/** The key of what gets stretched. */
const keyOf = (source: StretchSource): string =>
  "file" in source && source.loop ? loopedKey(source.key, source.loop) : source.key;

/**
 * Keeps what was worked out for as long as the worker is there: 8 KB for 20 seconds of a sound at
 * its own speed. Those not needed for longest go first.
 */
export function memoryCache(most = 4096): TableCache {
  const kept = new Map<string, Int32Array>();
  return {
    get(key) {
      const table = kept.get(key);
      if (table) {
        kept.delete(key);
        kept.set(key, table);
      }
      return Promise.resolve(table);
    },
    set(key, table) {
      kept.delete(key);
      kept.set(key, table);
      for (const old of kept.keys()) {
        if (kept.size <= most) break;
        kept.delete(old);
      }
      return Promise.resolve();
    },
  };
}

/** Tables that nobody has open are kept for a moment, this many: a sound gets opened again soon. */
const UNUSED_TABLES = 8;

/** The worker's side. `cache` keeps tables for the next time. */
export function serveStretch(port: MixPort, cache?: TableCache): void {
  /** By the sound and the speed, those that were closed last at the end. */
  const tables = new Map<string, SharedTable>();
  const open = new Map<number, { reader: StretchReader; close: () => void }>();
  const preparing = new Map<number, AbortController>();
  const answer = (message: FromStretcher) => port.postMessage(message, []);

  /** The sound with this number is closed: its table goes on with the others that have it open. */
  const release = (key: string, id: number) => {
    const shared = tables.get(key);
    if (!shared?.sources.delete(id)) return;
    const other = [...shared.sources.values()].at(-1);
    if (other) {
      shared.table.source = other;
      return;
    }
    tables.delete(key);
    tables.set(key, shared);
    const unused = [...tables].filter(([, { sources }]) => sources.size === 0);
    for (const [old] of unused.slice(0, -UNUSED_TABLES)) tables.delete(old);
  };

  port.addEventListener("message", ({ data }: MessageEvent<ToStretcher>) => {
    if (data.kind === "open") {
      const { key, file, loop, from, endless, to, map, pitch, missing } = data;
      const remote = from && new RemoteReader(from, key, endless);
      const own = file && fileReader(key, file, readSamples);
      const source = own && loop ? looped(own, loop.length, loop.beforeStart) : (own ?? remote);
      if (!source) return;
      const shape = shapeOf(map, pitch);
      const id = `${source.key}/${shape.key}`;
      let shared = tables.get(id);
      if (!shared) {
        shared = {
          table: new StretchTable(source, shape, { ...(cache && { cache }) }),
          sources: new Map(),
        };
        tables.set(id, shared);
      }
      const { table, sources } = shared;
      // The one it came from may be closed by now, and this one is the same sound.
      table.source = source;
      sources.set(data.id, source);
      const reader = new StretchReader(source, map, { pitch, missing, table });
      const stop = offerReader(to, reader);
      from?.start();
      to.start();
      const close = () => {
        // First, so that what the table is at goes on from another one when this one fails.
        release(id, data.id);
        stop();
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
  readonly #open = new Map<number, { readonly fail: (error: Error) => void }>();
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
    for (const { fail } of this.#open.values()) fail(error);
    for (const { reject } of this.#preparing.values()) reject(error);
    this.#preparing.clear();
  }

  open({ source, map, pitch = 1, missing = "wait" }: StretchRequest): OpenStretch {
    if (this.#failed) throw this.#failed;
    this.#ids += 1;
    const id = this.#ids;
    const outcome = new MessageChannel();
    const remote = new RemoteReader(outcome.port1, source.key);
    outcome.port1.start();
    const transfer: Transferable[] = [outcome.port2];
    let from: MessageChannel | undefined;
    let stop: (() => void) | undefined;
    if ("reader" in source) {
      from = new MessageChannel();
      stop = offerReader(from.port1, source.reader);
      from.port1.start();
      transfer.push(from.port2);
    }
    const fail = (error: Error) => {
      remote.fail(error);
      stop?.();
    };
    this.#open.set(id, { fail });
    const endless = "reader" in source ? source.reader.endless === true : source.loop !== undefined;
    const message: ToStretcher = {
      kind: "open",
      id,
      key: source.key,
      ...("file" in source && { file: source.file, ...(source.loop && { loop: source.loop }) }),
      ...(from && { from: from.port2 }),
      endless,
      to: outcome.port2,
      map,
      pitch,
      missing,
    };
    this.#port.postMessage(message, transfer);
    return {
      key: stretchKey(keyOf(source), map, pitch),
      endless,
      read: (start: number, end: number): AsyncIterable<DecodedChunk> => remote.read(start, end),
      prepare: (start, end, first = start, signal) => this.#prepare(id, start, end, first, signal),
      close: () => {
        if (!this.#open.delete(id)) return;
        fail(new Error("the sound was closed"));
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
