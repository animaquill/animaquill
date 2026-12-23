/** Sound at another speed or in another pitch, see `StretchReader` and `Stretcher`. */
export { fileReader, type SoundReader } from "./reader.ts";
export { offerReader, RemoteReader } from "./reader-port.ts";
export {
  MOST_SOUNDING_SPEED,
  pitchOf,
  StretchReader,
  stretchKey,
  type StretchOptions,
} from "./stretch-reader.ts";
export {
  serveStretch,
  Stretcher,
  type OpenStretch,
  type StretchRequest,
  type StretchSource,
} from "./stretch-port.ts";
export { shapeOf, StretchTable, type StretchShape, type TableCache } from "./table.ts";
export type { SpeedKnot, TimeMap } from "./time-map.ts";
