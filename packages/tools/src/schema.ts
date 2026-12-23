import {
  OPERATIONS,
  PropertyEdit,
  PropertyOwner,
  PropertyRename,
  operationOf,
  type Operation,
} from "@animaquill/core";
import {
  Animation,
  ClipSource,
  Color,
  Duration,
  ExtensionName,
  Handle,
  Id,
  Key,
  MediaRef,
  PropertyPath,
  PropertyValue,
  SceneManifest,
  ScriptParam,
  SoundManifest,
  Time,
  Transition,
  TransitionCurve,
  Value,
} from "@animaquill/schema";
import { SOUND_TEMPLATES, TEMPLATES } from "@animaquill/scene-kit";
import { z } from "zod";
import {
  DEFAULT_TEXTS,
  editList,
  paramText,
  sentenceOf,
  textOf,
  type TextTable,
} from "./texts/index.ts";
import type { JsonSchema } from "./types.ts";

/** What comes with the editor for an operation, by the operation. */
const TEMPLATES_OF: Readonly<Record<string, readonly { readonly id: string }[]>> = {
  "scene.add": TEMPLATES,
  "sound.add": SOUND_TEMPLATES,
};

/**
 * `scene.add` and `sound.add` as AI has them: from a template that comes with the editor, or from
 * files of its own.
 */
function withTemplate(op: Operation): Operation {
  const templates = TEMPLATES_OF[op.name];
  if (!templates) return op;
  const params = (op.params as z.ZodObject)
    .partial()
    .extend({
      template: z.enum(templates.map(({ id }) => id)).optional(),
      params: z.record(z.string(), z.unknown()).optional(),
    })
    .superRefine(({ template, params: values, manifest, files }, context) => {
      const own = Object.entries({ manifest, files }).filter(([, value]) => value !== undefined);
      const wrong =
        template === undefined
          ? own.length < 2 &&
            "take template (with params), or manifest and files; one of the two is needed"
          : own.length > 0 &&
            `take template or ${own.map(([name]) => name).join(" and ")}, not both: a template brings its own`;
      if (wrong) context.addIssue({ code: "custom", message: wrong });
      else if (template === undefined && values !== undefined) {
        context.addIssue({
          code: "custom",
          path: ["params"],
          message: "goes with template; the params of one of its own are in manifest.params",
        });
      }
    });
  return { ...op, params: params as unknown as Operation["params"] };
}

/** The operations AI can use, in the order of the registry. */
export const AI_OPERATIONS: readonly Operation[] = (OPERATIONS as readonly Operation[])
  .filter((op) => op.ai === "yes")
  .map(withTemplate);

/** An operation with the parameters it has for AI, or one that AI does not have as it is. */
export const operationForAi = (name: string): Operation | undefined =>
  AI_OPERATIONS.find((op) => op.name === name) ?? operationOf(name);

/** Where the types that several operations share sit: in the schema of `operations` itself. */
export const DEFS_AT = "#/properties/operations/$defs/";

/**
 * Types that several operations share, by a name that says what they are. They go into `$defs` of
 * the parameter `operations`, not of the whole schema: pi gives Anthropic only `type`, `properties`
 * and `required` of the top of a schema, and references to `$defs` there would point at nothing.
 */
const SHARED: readonly (readonly [z.ZodType, string])[] = [
  [ExtensionName, "TypeName"],
  [PropertyPath, "PropertyPath"],
  [MediaRef, "MediaRef"],
  [Value, "Value"],
  [Handle, "Handle"],
  [Key, "Key"],
  [Animation, "Animation"],
  [TransitionCurve, "SpeedCurve"],
  [ClipSource, "ClipSource"],
  [Transition, "Transition"],
  [PropertyValue, "PropertyValue"],
  [PropertyOwner, "PropertyOwner"],
  [PropertyEdit, "PropertyEdit"],
  [PropertyRename, "PropertyRename"],
  [ScriptParam, "ScriptParam"],
  [SceneManifest, "SceneManifest"],
  [SoundManifest, "SoundManifest"],
];

/** The names of the shared types, for the keys of their texts (`types.<name>`). */
export const SHARED_TYPES: readonly string[] = SHARED.map(([, name]) => name);

type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Strings that the descriptions of parameters say how to write: their patterns would only take room,
 * and the tools check them anyway, saying how they go.
 */
const PLAIN_STRINGS: ReadonlySet<z.ZodType> = new Set([Id, Time, Duration, Color]);

/** Whether a schema is a reference to a text of the string tables, `{"string":"<key>"}`. */
const isStringRef = (schema: unknown): boolean =>
  isNode(schema) && isNode(schema.properties) && Object.keys(schema.properties).join() === "string";

/** Whether a schema is a clip of a kind that this editor does not know: see `checkOperations`. */
const isPluginSource = (schema: unknown): boolean =>
  isNode(schema) &&
  isNode(schema.properties) &&
  isNode(schema.properties.kind) &&
  schema.properties.kind.pattern !== undefined;

/** Limits of strings and lists, which the tools check and say, and which take room here. */
const LIMITS: ReadonlySet<string> = new Set(["minLength", "maxLength", "maxItems"]);

/**
 * Moves references to `$defs` at the top to where they are now, and leaves out what only takes room:
 * a type next to a constant, and that objects take no other fields below the operations themselves,
 * which the tools check and say.
 */
function rehome(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.map((item) => rehome(item, depth));
  if (!isNode(value)) return value;
  const node: Node = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "additionalProperties" && item === false && depth > 0) continue;
    if (key === "type" && value.const !== undefined) continue;
    if (LIMITS.has(key) || (key === "propertyNames" && isNode(item) && item.type === "string")) {
      continue;
    }
    if ((key === "maximum" || key === "minimum") && Math.abs(Number(item)) >= 2 ** 50) continue;
    node[key] =
      key === "$ref" && typeof item === "string" && item.startsWith("#/$defs/")
        ? `${DEFS_AT}${item.slice("#/$defs/".length)}`
        : rehome(item, depth + 1);
  }
  return node;
}

/** Takes a parameter out of a schema, by its path such as `changes.path`: of a list, of its items. */
function withoutParam(schema: Node, path: readonly string[]): void {
  if (isNode(schema.items)) return withoutParam(schema.items, path);
  const [name, ...rest] = path;
  const properties = schema.properties as Record<string, Node> | undefined;
  if (name === undefined || !properties) return;
  if (rest.length > 0) {
    const inner = properties[name];
    if (inner) withoutParam(inner, rest);
    return;
  }
  delete properties[name];
  if (Array.isArray(schema.required)) {
    schema.required = (schema.required as string[]).filter((key) => key !== name);
  }
}

/** Takes one of the choices of a parameter out of a schema, wherever they are listed in it. */
function withoutChoice(schema: Node | undefined, value: string): void {
  if (!schema) return;
  if (Array.isArray(schema.enum)) schema.enum = schema.enum.filter((each) => each !== value);
  else withoutChoice(schema.items as Node | undefined, value);
}

/** The branch of one operation: `op` first, then its parameters, without what AI does not see. */
function branchOf(op: Operation, generated: Node, texts: TextTable): Node {
  const properties = (generated.properties ?? {}) as Record<string, Node>;
  for (const { name, value } of op.hiddenParams ?? []) {
    if (value === undefined) withoutParam(generated, name.split("."));
    else withoutChoice(properties[name], value);
  }
  for (const [name, schema] of Object.entries(properties)) {
    const words = paramText(texts, op.name, name);
    if (words !== undefined && schema.description === undefined) {
      properties[name] = { description: words, ...schema };
    }
  }
  for (const name of LOOSE[op.name] ?? []) {
    properties[name] = {
      type: "object",
      description: textOf(texts, `ops.${op.name}.params.${name}`),
    };
  }
  const required = (generated.required ?? []) as string[];
  // What it does, where the description of aq_edit only names it.
  const description =
    editList(texts) === "names" ? sentenceOf(textOf(texts, `ops.${op.name}.summary`)) : undefined;
  return {
    type: "object",
    ...(description !== undefined && { description }),
    properties: { op: { const: op.name }, ...properties },
    required: ["op", ...required],
    additionalProperties: false,
  };
}

/** The schema of `operations`: each item one operation, with the shared types in its `$defs`. */
function operationsSchema(texts: TextTable): Node {
  const registry = z.registry<{ id: string; description: string }>();
  for (const [schema, id] of SHARED) {
    registry.add(schema, { id, description: textOf(texts, `types.${id}`) });
  }
  const union = z.union(AI_OPERATIONS.map((op) => op.params) as [z.ZodType, ...z.ZodType[]]);
  const generated = z.toJSONSchema(z.array(union), {
    target: "draft-2020-12",
    io: "input",
    metadata: registry,
    // Refinements have no form in JSON Schema: the tools check them anyway.
    unrepresentable: "any",
    override: ({ zodSchema, jsonSchema }) => {
      // Text of the string tables: the format keeps it, and nothing shows it yet.
      if (Array.isArray(jsonSchema.anyOf)) {
        const left = jsonSchema.anyOf.filter(
          (choice) => !isStringRef(choice) && !isPluginSource(choice),
        );
        const [only] = left;
        if (left.length < jsonSchema.anyOf.length && left.length === 1 && only?.oneOf) {
          delete jsonSchema.anyOf;
          jsonSchema.oneOf = only.oneOf;
        } else jsonSchema.anyOf = left;
      }
      if (!PLAIN_STRINGS.has(zodSchema as unknown as z.ZodType)) return;
      for (const key of Object.keys(jsonSchema)) delete (jsonSchema as Node)[key];
      jsonSchema.type = "string";
    },
  }) as Node;
  const items = (generated.items ?? {}) as Node;
  const branches = ((items.anyOf ?? []) as Node[]).map((branch, index) => {
    const op = AI_OPERATIONS[index] as Operation;
    return branchOf(op, { ...(rehome(branch) as Node), additionalProperties: false }, texts);
  });
  const defs = rehome(generated.$defs ?? {}) as Record<string, Node>;
  // Which template it is from: scene.add with `template` says so by itself.
  for (const manifest of [defs.SceneManifest, defs.SoundManifest])
    if (manifest) withoutParam(manifest, ["template"]);
  return {
    type: "array",
    description: textOf(texts, "tools.aq_edit.params.operations"),
    minItems: 1,
    maxItems: MAX_OPERATIONS,
    items: { anyOf: branches },
    $defs: Object.fromEntries(
      Object.keys(defs)
        .toSorted()
        .map((key) => [key, defs[key]]),
    ),
  };
}

/**
 * Parameters that only repeat a type of `$defs` with every field optional: said in words, so that
 * the list of tools stays small. The tools check them as strictly as the rest.
 */
export const LOOSE: Readonly<Record<string, readonly string[]>> = {
  "scene.update": ["changes"],
  "sound.update": ["changes"],
};

/** How many operations one batch takes at most: more is for a script. */
export const MAX_OPERATIONS = 100;

const made = new WeakMap<TextTable, Node>();

/**
 * The schema of `operations` of aq_edit, made once for a table of texts: the same every time, for
 * caches of services.
 */
export function operationsParameter(texts: TextTable = DEFAULT_TEXTS): JsonSchema {
  const known = made.get(texts);
  if (known) return known;
  const schema = operationsSchema(texts);
  made.set(texts, schema);
  return schema;
}

/** A short form of a schema, as signatures show it: `{timeline, clips:[{clip, start?, track?}], overlap?}`. */
function shapeOf(schema: unknown, defs: Readonly<Record<string, unknown>>, depth = 0): string {
  if (!isNode(schema) || depth > 3) return "…";
  const ref = schema.$ref;
  if (typeof ref === "string") {
    const name = ref.slice(DEFS_AT.length);
    return name;
  }
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (Array.isArray(schema.enum))
    return schema.enum.map((value) => JSON.stringify(value)).join("|");
  if (Array.isArray(schema.anyOf)) {
    const parts = schema.anyOf.filter((part) => !(isNode(part) && part.type === "null"));
    return parts.length === 1 ? shapeOf(parts[0], defs, depth) : "…";
  }
  if (schema.type === "array") return `[${shapeOf(schema.items, defs, depth + 1)}]`;
  if (schema.type === "object" && isNode(schema.properties)) {
    const required = new Set((schema.required ?? []) as string[]);
    const fields = Object.entries(schema.properties).map(([name, inner]) => {
      const optional = required.has(name) ? "" : "?";
      const nested = isNode(inner) && (inner.type === "object" || inner.type === "array");
      return nested && depth < 2
        ? `${name}${optional}:${shapeOf(inner, defs, depth + 1)}`
        : `${name}${optional}`;
    });
    return `{${fields.join(", ")}}`;
  }
  return typeof schema.type === "string" ? schema.type : "…";
}

/** What an operation takes, in one line: `clip.move {timeline, clips:[{clip, start?, track?}], overlap?}`. */
export function signatureOf(name: string): string {
  const schema = operationsParameter() as Node;
  const branch = ((schema.items as Node).anyOf as Node[]).find(
    (each) => ((each.properties as Node).op as Node).const === name,
  );
  if (!branch) return name;
  const { op: _op, ...properties } = branch.properties as Node;
  return `${name} ${shapeOf({ ...branch, properties }, (schema.$defs ?? {}) as Node)}`;
}

/** A parameter of an operation, or a field inside one, as the operation's branch of the schema has it. */
export interface Field {
  /** Dotted, without the places of lists: `clips.start`. */
  readonly path: string;
  /** 0 for a parameter, 1 for a field of one, and on. */
  readonly depth: number;
  readonly schema: Readonly<Record<string, unknown>>;
  readonly required: boolean;
}

/** The objects a schema holds, through lists and choices, up to the shared types of `$defs`. */
function objectsIn(schema: Node): readonly Node[] {
  if (typeof schema.$ref === "string") return [];
  if (schema.type === "array" && isNode(schema.items)) return objectsIn(schema.items);
  const choices = [...((schema.anyOf ?? []) as Node[]), ...((schema.oneOf ?? []) as Node[])];
  if (choices.length > 0) return choices.flatMap((choice) => objectsIn(choice));
  return isNode(schema.properties) ? [schema] : [];
}

/** Every parameter of an operation and every field inside one, in the order of the schema. */
export function fieldsOf(name: string, texts: TextTable = DEFAULT_TEXTS): readonly Field[] {
  const schema = operationsParameter(texts) as Node;
  const branch = ((schema.items as Node).anyOf as Node[]).find(
    (each) => ((each.properties as Node).op as Node).const === name,
  );
  const fields: Field[] = [];
  const seen = new Set<string>();
  const walk = (object: Node, prefix: string, depth: number) => {
    const required = new Set((object.required ?? []) as string[]);
    for (const [key, inner] of Object.entries(object.properties as Record<string, Node>)) {
      if (depth === 0 && key === "op") continue;
      const path = prefix === "" ? key : `${prefix}.${key}`;
      if (seen.has(path)) continue;
      seen.add(path);
      fields.push({ path, depth, schema: inner, required: required.has(key) });
      for (const each of objectsIn(inner)) walk(each, path, depth + 1);
    }
  };
  if (branch) walk(branch, "", 0);
  return fields;
}
