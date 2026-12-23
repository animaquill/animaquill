import { randomBytes } from "node:crypto";
import { lstat, readFile, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { diskWriter } from "@animaquill/core/disk-folder";
import { MANIFEST_FILE, parseDocument } from "@animaquill/schema";
import { fileProblemLine } from "@animaquill/tools";
import { z } from "zod";
import { findProject } from "./find.ts";
import { problemOfFile } from "./reader.ts";
import type { Target } from "./relay.ts";

/**
 * What a session of `animaquill mcp` works on: the project of the folder it starts in, or that `--project` names, which the page whose
 * folder has the file of a probe is the editor of: copies of a folder have the same id, and not the
 * file. Otherwise whatever project was in front last, and that one from then on.
 */

/** Where the file of a probe goes, in the folder of the project: `.animaquill` is the editor's. */
export const PROBE_FOLDER = ".animaquill/mcp";

/** What of the manifest says which project it is: the rest is checked where the project is read. */
const Named = z.object({
  id: z.string({ error: "has to be the id of the project, a string" }).min(1, {
    error: "has to be the id of the project, and is empty",
  }),
  name: z.string().optional().catch(undefined),
});

export type Found =
  | { readonly kind: "target"; readonly target: Target; readonly cleanup: () => Promise<void> }
  /** What was named or found is no project, or none that can be read, now: a later try may differ. */
  | { readonly kind: "none"; readonly reason: string };

export async function findTarget(
  given: string | undefined,
  session: string,
  start?: string,
  workingIn?: string,
): Promise<Found> {
  const place = await findProject(given, start, workingIn);
  if (place.kind === "none") {
    // Nothing named and no folder found: the project in front.
    if (given === undefined && place.home !== true) {
      const { looked } = place;
      return {
        kind: "target",
        target: { kind: "front", ...(looked && { looked }) },
        cleanup: async () => {},
      };
    }
    return { kind: "none", reason: place.reason };
  }
  const { root } = place;
  const unreadable = (why: string): Found => ({
    kind: "none",
    reason: `error no-project: the project in the folder ${root} cannot be read before its ${MANIFEST_FILE} is right, so nothing was done. The same call again works once it is: nothing has to be started again.\n${why}`,
  });
  let text: string;
  try {
    text = await readFile(join(root, MANIFEST_FILE), "utf8");
  } catch (error) {
    return unreadable(`${MANIFEST_FILE} could not be read: ${(error as Error).message}`);
  }
  const { value: manifest, problems } = parseDocument(MANIFEST_FILE, text, Named);
  if (!manifest) {
    return unreadable(problems.map((each) => fileProblemLine(problemOfFile(each))).join("\n"));
  }
  const { id } = manifest;
  const name = manifest.name?.slice(0, 500);
  await tidyProbes(root);
  const nonce = randomBytes(24).toString("base64url");
  const path = `${PROBE_FOLDER}/probe-${session}.json`;
  try {
    const writer = await diskWriter(root);
    await writer.write(path, JSON.stringify({ format: 1, nonce }));
    return {
      kind: "target",
      target: {
        kind: "folder",
        id,
        ...(name !== undefined && { name }),
        root,
        probe: { path, nonce },
      },
      cleanup: () => writer.remove(path).catch(() => {}),
    };
  } catch (error) {
    return {
      kind: "none",
      reason: `error no-project: a file that tells the editor which folder this is could not be written into ${root}: ${(error as Error).message}.`,
    };
  }
}

/** How long the file of a probe of a session that ended without taking it away stays. */
const PROBE_LEFT_MS = 24 * 60 * 60 * 1000;

/**
 * Takes away files of probes that sessions which stopped short left, a day on: only those, and only
 * where `.animaquill/mcp` is a folder of the project and no link.
 */
async function tidyProbes(root: string, now = Date.now()): Promise<void> {
  try {
    const top = await lstat(join(root, ".animaquill"));
    const folder = join(root, PROBE_FOLDER);
    const inside = await lstat(folder);
    if (!top.isDirectory() || !inside.isDirectory()) return;
    for (const name of await readdir(folder)) {
      if (!/^probe-[A-Za-z0-9_-]+\.json$/.test(name)) continue;
      const file = join(folder, name);
      const seen = await lstat(file);
      if (seen.isFile() && now - seen.mtimeMs > PROBE_LEFT_MS) await unlink(file).catch(() => {});
    }
  } catch {
    // Nothing there to tidy.
  }
}
