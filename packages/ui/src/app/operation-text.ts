import type { TFunction } from "i18next";
import { BUILT_IN_PROPERTIES } from "@animaquill/schema";
import { fieldName, objectNameOf, registeredOf, type About } from "../chat/change-value.ts";
import { changeName } from "../chat/objectName.ts";
import { groupOf, textOf } from "../properties/names.ts";
import type { Operation } from "../workbench/operations.ts";

/** Commands that change properties, which an operation is named after the property for. */
const PROPERTY_COMMANDS = new Set(["property.edit", "clip.setProperty", "clip.clearProperty"]);

/** Commands that come along with what people asked for, as a font or what was typed before a cut does, and do not name it. */
const ALONG = new Set(["track.add", "asset.add", "caption.update"]);

/** Commands for clips of any kind, which say less than what of a text they changed. */
const ANY_CLIP = new Set(["clip.update", "clip.setTransition", "track.update"]);

/** Commands for code, which go after the fonts it uses: `asset.add` is not what people did then. */
const CODE_COMMANDS = new Set(["scene.add", "scene.update", "file.write"]);

/** Text from a project is text, whatever it looks like. */
const asText = { interpolation: { escapeValue: false } } as const;

/**
 * Several properties in a few words: those that are one thing to people by that, as the X and Y of a
 * clip are its position, which is what a drag on the picture changes.
 */
function propertiesText(
  t: TFunction,
  properties: readonly string[],
  about: About | undefined,
): string {
  const count = properties.length;
  const found = properties.map((property) => registeredOf(property, about));
  const object = found[0]?.object;
  const isOne = object !== undefined && found.every((one) => one?.object.id === object.id);
  const groups = new Set(
    properties.map((path, at) => (found[at]?.spec ?? BUILT_IN_PROPERTIES[path])?.group),
  );
  const [group] = groups;
  // The place of something in a scene is mostly its `x` and `y`, whatever they are called.
  const isPlace = isOne && properties.every((path) => /\.[xy]$/.test(path));
  const shared = isPlace ? "position" : groups.size === 1 ? group : undefined;
  const name = shared === undefined ? undefined : groupOf(t, shared);
  if (!isOne) {
    const isKnown = found.every((one) => one === undefined) && name !== undefined;
    return isKnown
      ? t("operations.property", { name, ...asText })
      : t("operations.properties", { count });
  }
  const called = objectNameOf(object);
  if (name === undefined) return t("operations.propertiesOf", { object: called, count, ...asText });
  const whole = t("chat.fields.inScene", { object: called, name, ...asText });
  return t("operations.property", { name: whole, ...asText });
}

/**
 * An operation in a few words: what people did here by its main command, or by the property it
 * changed; an AI task and a batch of files by how much they changed.
 */
export function operationText(
  t: TFunction,
  operation: Operation,
  tool?: { readonly name: string; readonly count: number },
): string {
  const { source, commands, properties, count, text } = operation;
  if (tool) return t("localAi.operation", { tool: tool.name, count: tool.count });
  if (source === "ai" && operation.label !== undefined) {
    return t("operations.aiLabel", {
      label: operation.label,
      count,
      ...asText,
    });
  }
  if (source === "ai") return t("operations.ai", { count });
  if (source === "folder") return t("operations.folder", { count });
  if (source === "other") return t("operations.other");
  if (text !== undefined && commands.some((command) => ANY_CLIP.has(command))) {
    const { change, state } = operation.about ?? {};
    const name = text === "words" && change ? changeName(t, change, state) : undefined;
    return name === undefined
      ? t(`operations.text.${text}`)
      : t("operations.text.wordsOf", { name, ...asText });
  }
  if (commands.some((command) => PROPERTY_COMMANDS.has(command))) {
    const [only] = properties;
    if (properties.length === 1 && only !== undefined) {
      const name = fieldName(t, `properties.${only}`, operation.about);
      return t("operations.property", { name, ...asText });
    }
    if (properties.length > 1) return propertiesText(t, properties, operation.about);
  }
  const named = commands.filter((command) => !ALONG.has(command));
  const code = named.find((command) => command !== "asset.add");
  const main =
    commands.find((command) => command.startsWith("text.")) ??
    (code !== undefined && CODE_COMMANDS.has(code) ? code : (named[0] ?? commands[0]));
  return main === undefined
    ? t("operations.unknown")
    : textOf(t, `operations.command.${main}`, t("operations.unknown"));
}
