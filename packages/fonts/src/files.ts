import { fileURLToPath } from "node:url";

/** The folder of the files, for builds and servers in Node. */
export const FONT_FILES = fileURLToPath(new URL("../files/", import.meta.url));
