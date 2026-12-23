import { TEMPLATES } from "./templates/catalog.ts";

export { TEMPLATES };

export interface TemplateParam {
  readonly id: string;
  /** In Chinese, as the panel of properties shows it. */
  readonly name: string;
  readonly type: string;
  readonly default: unknown;
  readonly options?: readonly string[];
  readonly min?: number;
  readonly max?: number;
}

/** A scene that is ready to be used: `templates/<id>/`, which is copied into the project. */
export interface SceneTemplate {
  readonly id: string;
  /** In Chinese, for people. */
  readonly name: string;
  /** What it is among the others: "title", "data". */
  readonly group: string;
  /** What it looks like and what it is good for, in English, for AI. */
  readonly about: string;
  /** How long its clip is best, in seconds: all of it is in, and there is time to read. */
  readonly duration: number;
  /** A moment that shows what it looks like, in seconds. */
  readonly cover: number;
  /**
   * What is under it shows through: it goes over a video. The command that takes its pictures looks
   * and writes this down.
   */
  readonly overlay?: boolean;
  /** The names of its files, without `scene.json`. */
  readonly files: readonly string[];
  /** Its `scene.json`. */
  readonly manifest: {
    readonly name: string;
    readonly entry: string;
    readonly runtime: number;
    readonly params: readonly TemplateParam[];
  };
}

/** What is wrong with a value given for a template, as what it takes instead. */
export interface TemplateIssue {
  readonly param: string;
  readonly takes: string;
}

/** What a value has to be, in words, or nothing when it is that. */
function wrongWith({ type, options, min, max }: TemplateParam, value: unknown): string | undefined {
  if (type === "number") {
    const range = [
      ...(min === undefined ? [] : [`from ${min}`]),
      ...(max === undefined ? [] : [`to ${max}`]),
    ];
    const fits =
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= (min ?? value) &&
      value <= (max ?? value);
    return fits ? undefined : ["a number", ...range].join(" ");
  }
  if (type === "boolean") return typeof value === "boolean" ? undefined : "true or false";
  if (type === "choice") {
    return options?.includes(value as string)
      ? undefined
      : (options ?? []).map((one) => JSON.stringify(one)).join(", ");
  }
  if (type === "color") {
    return typeof value === "string" && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)
      ? undefined
      : 'a color, such as "#ffb454"';
  }
  if (type === "text") return typeof value === "string" ? undefined : "text, as a string";
  return undefined;
}

export const templateOf = (id: string): SceneTemplate | undefined =>
  TEMPLATES.find((template) => template.id === id);

/** The params of a template with these values as their defaults, or what is wrong with the values. */
export function withValues(
  params: readonly TemplateParam[],
  values: Readonly<Record<string, unknown>>,
): { readonly params: readonly TemplateParam[]; readonly issues: readonly TemplateIssue[] } {
  const issues = Object.entries(values).flatMap(([name, value]) => {
    const param = params.find((one) => one.id === name);
    const takes = param
      ? wrongWith(param, value)
      : `there is no such param; it has ${params.map((one) => one.id).join(", ")}`;
    return takes === undefined ? [] : [{ param: name, takes }];
  });
  const set = params.map((param) =>
    Object.hasOwn(values, param.id) ? { ...param, default: values[param.id] } : param,
  );
  return { params: set, issues };
}

export type TemplateScene =
  | {
      readonly ok: true;
      /** What `scene.add` takes. */
      readonly manifest: SceneTemplate["manifest"] & { readonly template: string };
      readonly files: Readonly<Record<string, string>>;
    }
  | { readonly ok: false; readonly issues: readonly TemplateIssue[] };

/**
 * The scene that a template makes with these values, which become the defaults of its parameters. It
 * is named after its first text, so that two of the same template are not the same in a list.
 */
export async function sceneOfTemplate(
  { id, manifest }: SceneTemplate,
  values: Readonly<Record<string, unknown>> = {},
): Promise<TemplateScene> {
  const { params, issues } = withValues(manifest.params, values);
  if (issues.length > 0) return { ok: false, issues };
  const { TEMPLATE_FILES } = await import("./templates/files.ts");
  const given = params.find(({ id: one, type }) => type === "text" && Object.hasOwn(values, one));
  const words = given ? String(values[given.id]).replaceAll(/\s+/g, " ").trim().slice(0, 40) : "";
  return {
    ok: true,
    manifest: {
      ...manifest,
      ...(words !== "" && { name: words }),
      template: id,
      params,
    },
    files: TEMPLATE_FILES[id] ?? {},
  };
}
