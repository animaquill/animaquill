/**
 * Writes src/templates/ from the folders in templates/ and sounds/: a list of what there is, which
 * anybody can have at once, the files, which load when somebody uses one, where the pictures of each
 * are (pictures.spec.ts makes those) and the waveforms of the sounds. Run it with
 * `pnpm --filter @animaquill/scene-kit templates` after changing a template; a test says when they
 * differ.
 */
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { SoundTemplate } from "../src/sounds.ts";
import { lengthOf, peaksOf, playSound } from "./sounds.ts";

const root = new URL("../", import.meta.url);
const folder = new URL("templates/", root);
const NOTE = "// Made by scripts/templates.ts from the folders in templates/: do not edit.";
const SOUND_NOTE = NOTE.replace("templates/:", "sounds/:");

/** What people choose a template by, in its folder: for projects that are wide, and upright ones. */
export const PICTURE_FILES = {
  wide: { cover: "cover.webp", motion: "motion.webm" },
  tall: { cover: "cover-tall.webp", motion: "motion-tall.webm" },
} as const;

/** How large each of them is at most: a video loads as the pointer gets to a template. */
export const MOST_BYTES = 120 * 1024;

const isPicture = (name: string) =>
  Object.values(PICTURE_FILES).some(({ cover, motion }) => name === cover || name === motion);

const jsonOf = (path: string, at = folder) =>
  JSON.parse(readFileSync(new URL(path, at), "utf8")) as Record<string, unknown>;

/** What each of those files has in it. */
export function templateSources(): Readonly<
  Record<"catalog.ts" | "files.ts" | "pictures.ts", string>
> {
  const ids = readdirSync(folder).toSorted();
  const filesOf = (id: string) =>
    readdirSync(new URL(`${id}/`, folder), { recursive: true, withFileTypes: true })
      .filter(({ name }) => !/^(template|scene)\.json$/.test(name) && !isPicture(name))
      .filter((entry) => entry.isFile())
      .map(
        (entry) =>
          `${entry.parentPath}/${entry.name}`.replaceAll("\\", "/").split(`/templates/${id}/`)[1],
      )
      .map((name) => name?.replace(/^\//, "") as string)
      .toSorted();
  const catalog = ids.map((id) => ({
    id,
    ...jsonOf(`${id}/template.json`),
    files: filesOf(id),
    manifest: jsonOf(`${id}/scene.json`),
  }));
  const files = Object.fromEntries(
    ids.map((id) => [
      id,
      Object.fromEntries(
        filesOf(id).map((name) => [name, readFileSync(new URL(`${id}/${name}`, folder), "utf8")]),
      ),
    ]),
  );
  // Written out in full, since that is how Vite finds what goes along with the code.
  const at = (id: string, name: string) =>
    `new URL("../../templates/${id}/${name}", import.meta.url).href`;
  const pictures = ids.filter((id) =>
    Object.values(PICTURE_FILES)
      .flatMap(({ cover, motion }) => [cover, motion])
      .every((name) => existsSync(new URL(`${id}/${name}`, folder))),
  );
  const shapes = (id: string) =>
    Object.entries(PICTURE_FILES).map(
      ([shape, { cover, motion }]) =>
        `${shape}: { cover: ${at(id, cover)}, motion: ${at(id, motion)} }`,
    );
  return {
    "catalog.ts": `${NOTE}\nimport type { SceneTemplate } from "../templates.ts";\n\nexport const TEMPLATES: readonly SceneTemplate[] = ${JSON.stringify(catalog)};\n`,
    "files.ts": `${NOTE}\nexport const TEMPLATE_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = ${JSON.stringify(files)};\n`,
    "pictures.ts": `${NOTE}\nimport type { TemplatePictures } from "../pictures.ts";\n\nexport const TEMPLATE_PICTURES: Readonly<Record<string, TemplatePictures>> = {\n${pictures.map((id) => `  ${JSON.stringify(id)}: { ${shapes(id).join(", ")} },\n`).join("")}};\n`,
  };
}

/** The same for sounds. */
export function soundSources(): Readonly<Record<"sounds.ts" | "sound-files.ts", string>> {
  const at = new URL("sounds/", root);
  const sounds = readdirSync(at)
    .toSorted()
    .map((id) => ({
      id,
      ...jsonOf(`${id}/template.json`, at),
      files: readdirSync(new URL(`${id}/`, at))
        .filter((name) => name.endsWith(".js"))
        .toSorted(),
      manifest: jsonOf(`${id}/sound.json`, at),
    }));
  const files = Object.fromEntries(
    sounds.map(({ id, files: names }) => [
      id,
      Object.fromEntries(
        names.map((name) => [name, readFileSync(new URL(`${id}/${name}`, at), "utf8")]),
      ),
    ]),
  );
  return {
    "sounds.ts": `${SOUND_NOTE}\nimport type { SoundTemplate } from "../sounds.ts";\n\nexport const SOUND_TEMPLATES: readonly SoundTemplate[] = ${JSON.stringify(sounds)};\n`,
    "sound-files.ts": `${SOUND_NOTE}\nexport const SOUND_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = ${JSON.stringify(files)};\n`,
  };
}

/** What the sounds look like, which takes running them. */
function peakSource(templates: readonly SoundTemplate[]): string {
  const peaks = Object.fromEntries(
    templates.map((template) => [
      template.id,
      Object.fromEntries(
        (template.manifest.params.find(({ id }) => id === template.by)?.options ?? []).map(
          (choice) => {
            const duration = lengthOf(template, choice);
            const sides = playSound(template, { duration, [template.by]: choice });
            return [choice, Buffer.from(peaksOf(sides)).toString("base64")];
          },
        ),
      ),
    ]),
  );
  return `${SOUND_NOTE}\nexport const SOUND_PEAKS: Readonly<Record<string, Readonly<Record<string, string>>>> = ${JSON.stringify(peaks)};\n`;
}

if (process.argv[1] === import.meta.filename) {
  const write = (name: string, text: string) => {
    const file = new URL(`src/templates/${name}`, root);
    rmSync(file, { force: true });
    writeFileSync(file, text);
  };
  const all = { ...templateSources(), ...soundSources() };
  for (const [name, text] of Object.entries(all)) write(name, text);
  // By the list as it is written now.
  const { SOUND_TEMPLATES } = await import("../src/templates/sounds.ts");
  write("sound-peaks.ts", peakSource(SOUND_TEMPLATES));
}
