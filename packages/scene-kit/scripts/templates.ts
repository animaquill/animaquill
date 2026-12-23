/**
 * Writes src/templates/ from the folders in templates/: a list of what there is, which anybody can
 * have at once, and the files, which load when somebody uses one. Run it with
 * `pnpm --filter @animaquill/scene-kit templates` after changing a template; a test says when they
 * differ.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const folder = new URL("templates/", root);
const NOTE = "// Made by scripts/templates.ts from the folders in templates/: do not edit.";

const jsonOf = (path: string) =>
  JSON.parse(readFileSync(new URL(path, folder), "utf8")) as Record<string, unknown>;

/** What both files have in them. */
export function templateSources(): Readonly<Record<"catalog.ts" | "files.ts", string>> {
  const ids = readdirSync(folder).toSorted();
  const filesOf = (id: string) =>
    readdirSync(new URL(`${id}/`, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !/^(template|scene)\.json$/.test(entry.name))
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
  return {
    "catalog.ts": `${NOTE}\nimport type { SceneTemplate } from "../templates.ts";\n\nexport const TEMPLATES: readonly SceneTemplate[] = ${JSON.stringify(catalog)};\n`,
    "files.ts": `${NOTE}\nexport const TEMPLATE_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = ${JSON.stringify(files)};\n`,
  };
}

if (process.argv[1] === import.meta.filename) {
  for (const [name, text] of Object.entries(templateSources())) {
    writeFileSync(new URL(`src/templates/${name}`, root), text);
  }
}
