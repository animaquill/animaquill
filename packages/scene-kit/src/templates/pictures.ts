// Made by scripts/templates.ts from the folders in templates/: do not edit.
import type { TemplatePictures } from "../pictures.ts";

export const TEMPLATE_PICTURES: Readonly<Record<string, TemplatePictures>> = {
  "stat": { wide: { cover: new URL("../../templates/stat/cover.webp", import.meta.url).href, motion: new URL("../../templates/stat/motion.webm", import.meta.url).href }, tall: { cover: new URL("../../templates/stat/cover-tall.webp", import.meta.url).href, motion: new URL("../../templates/stat/motion-tall.webm", import.meta.url).href } },
  "title-hero": { wide: { cover: new URL("../../templates/title-hero/cover.webp", import.meta.url).href, motion: new URL("../../templates/title-hero/motion.webm", import.meta.url).href }, tall: { cover: new URL("../../templates/title-hero/cover-tall.webp", import.meta.url).href, motion: new URL("../../templates/title-hero/motion-tall.webm", import.meta.url).href } },
};
