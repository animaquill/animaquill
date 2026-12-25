/** Sound at another speed or in another pitch, see `StretchReader` and `Stretcher`. */
export { fileReader, type SoundReader } from "./reader.ts";
export { Decoder, offerReader, RemoteReader } from "./reader-port.ts";
export { StretchReader, stretchHere, stretchKey, type StretchOptions } from "./stretch-reader.ts";
export {
  memoryCache,
  serveStretch,
  Stretcher,
  type OpenStretch,
  type StretchRequest,
  type StretchSource,
} from "./stretch-port.ts";
export { PreviewStretches, type PreviewStretchesOptions } from "./preview.ts";
export { shapeOf, StretchTable, type StretchShape, type TableCache } from "./table.ts";
export type { SpeedKnot, TimeMap } from "@animaquill/core/time-map";
