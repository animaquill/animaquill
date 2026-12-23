import {
  choicesOf,
  sceneOfTemplate,
  soundOfTemplate,
  soundTemplateOf,
  templateOf,
  type SceneTemplate,
  type SoundTemplate,
} from "@animaquill/scene-kit";
import { failed } from "./context.ts";
import type { ToolResult } from "./types.ts";

type Operations = readonly Readonly<Record<string, unknown>>[];
type Params = SceneTemplate["manifest"]["params"];

/** A scene or a sound of a batch that comes from a template. */
export interface UsedTemplate {
  /** Which operation of the batch it is. */
  readonly index: number;
  readonly id: string;
  /** The folder its copy goes to, and the files there. */
  readonly folder: "scenes" | "sounds";
  readonly files: readonly string[];
  /** Its params, with the values of this one. */
  readonly params: Params;
  /** How long a clip with it is best. */
  readonly length: string;
}

/** How long clips of a sound are: as it takes for each, or as long as people like. */
function lengthWords(template: SoundTemplate): string {
  const { by, lengths } = template;
  if (!lengths) return "as long as its clip";
  const each = choicesOf(template).map((choice) => `${choice} ${lengths[choice]} s`);
  return `made for a clip of, by ${by}: ${each.join(", ")}`;
}

/** What makes the scene or the sound of an operation, where it comes from a template. */
async function madeBy(name: string, template: unknown, values: Readonly<Record<string, unknown>>) {
  if (typeof template !== "string") return undefined;
  const scene = name === "scene.add" ? templateOf(template) : undefined;
  if (scene) {
    const length = `made for a clip of ${scene.duration} s`;
    return { folder: "scenes" as const, length, made: await sceneOfTemplate(scene, values) };
  }
  const sound = name === "sound.add" ? soundTemplateOf(template) : undefined;
  if (!sound) return undefined;
  const length = lengthWords(sound);
  return { folder: "sounds" as const, length, made: await soundOfTemplate(sound, values) };
}

/**
 * A batch with every template replaced by the manifest and files it stands for: the commands of the
 * project know none, so a scene or a sound from a template is one like any other. The parameters fit
 * the schema already; what the template itself says about its params is checked here.
 */
export async function fromTemplates(
  operations: Operations,
): Promise<
  | { readonly operations: Record<string, unknown>[]; readonly used: readonly UsedTemplate[] }
  | { readonly error: ToolResult }
> {
  const used: UsedTemplate[] = [];
  const all: Record<string, unknown>[] = [];
  for (const [index, operation] of operations.entries()) {
    const { template, params, ...rest } = operation;
    const name = String(operation["op"]);
    const found = await madeBy(name, template, (params ?? {}) as Record<string, unknown>);
    if (!found) {
      all.push({ ...operation });
      continue;
    }
    const { made, folder, length } = found;
    const id = String(template);
    if (!made.ok) {
      const lines = made.issues.map(({ param, takes }) => `  params.${param}: ${takes}`);
      return {
        error: failed(
          [
            `error invalid-params in operations[${index}] (${name}, template ${id})`,
            ...lines,
            "nothing was written",
          ].join("\n"),
        ),
      };
    }
    const { manifest, files } = made;
    all.push({ ...rest, manifest, files });
    used.push({
      index,
      id,
      folder,
      files: Object.keys(files),
      params: manifest.params,
      length,
    });
  }
  return { operations: all, used };
}
