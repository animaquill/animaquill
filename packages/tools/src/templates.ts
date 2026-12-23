import { sceneOfTemplate, templateOf, type SceneTemplate } from "@animaquill/scene-kit";
import { failed } from "./context.ts";
import type { ToolResult } from "./types.ts";

type Operations = readonly Readonly<Record<string, unknown>>[];

/** A scene of a batch that comes from a template. */
export interface UsedTemplate {
  /** Which operation of the batch it is. */
  readonly index: number;
  readonly template: SceneTemplate;
  /** Its params, with the values of this scene. */
  readonly params: SceneTemplate["manifest"]["params"];
}

/**
 * A batch with every template replaced by the manifest and files it stands for: the commands of the
 * project know none, so a scene from a template is one like any other. The parameters fit the schema
 * already; what the template itself says about its params is checked here.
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
    const { template: name, params, ...rest } = operation;
    const template =
      operation["op"] === "scene.add" && typeof name === "string" ? templateOf(name) : undefined;
    if (!template) {
      all.push({ ...operation });
      continue;
    }
    const scene = await sceneOfTemplate(template, (params ?? {}) as Record<string, unknown>);
    if (!scene.ok) {
      const lines = scene.issues.map(({ param, takes }) => `  params.${param}: ${takes}`);
      return {
        error: failed(
          [
            `error invalid-params in operations[${index}] (scene.add, template ${template.id})`,
            ...lines,
            "nothing was written",
          ].join("\n"),
        ),
      };
    }
    const { manifest, files } = scene;
    all.push({ ...rest, manifest, files });
    used.push({ index, template, params: manifest.params });
  }
  return { operations: all, used };
}
