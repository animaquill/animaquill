/**
 * Writes src/guide/texts.ts from the documents that aq_guide gives AI: the project format, the scene
 * runtime in English and the guide of the kit. Run it with `pnpm --filter @animaquill/tools
 * guide-texts` after changing one of them; a test says when they differ.
 */
import { readFileSync, writeFileSync } from "node:fs";

const here = new URL("../", import.meta.url);
const read = (name: string) => readFileSync(new URL(`../../docs/${name}`, here), "utf8");
const text = [
  "// Made by scripts/guide-texts.ts from docs/project-format.md, docs/scene-runtime.en.md and packages/scene-kit/src/kit/GUIDE.md: do not edit.",
  `export const PROJECT_FORMAT = ${JSON.stringify(read("project-format.md"))};`,
  `export const SCENE_RUNTIME = ${JSON.stringify(read("scene-runtime.en.md"))};`,
  `export const KIT_GUIDE = ${JSON.stringify(read("../packages/scene-kit/src/kit/GUIDE.md"))};`,
  "",
].join("\n");
writeFileSync(new URL("src/guide/texts.ts", here), text);
