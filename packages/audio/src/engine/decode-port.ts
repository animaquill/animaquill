import type { MixPort } from "../mix-port.ts";
import { serveReads } from "../time/reader-port.ts";
import { readSamples, type SampleReader } from "./decode.ts";

/**
 * Decodes files for the page, see `Decoder`: this runs in a worker, where nothing the page draws
 * holds it up.
 */
export function serveDecoder(port: MixPort, read: SampleReader = readSamples): void {
  serveReads(port, ({ file, from, to }) => {
    if (!file) throw new Error("No file to decode");
    return read(file, from, to);
  });
  // The first message says that it is here. Its file may take long to come, or never do.
  port.postMessage({ kind: "ready" });
}
