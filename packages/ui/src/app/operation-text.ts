import type { TFunction } from "i18next";
import { fieldName } from "../chat/change-value.ts";
import { textOf } from "../properties/names.ts";
import type { Operation } from "../workbench/operations.ts";

/** Commands that change properties, which an operation is named after the property for. */
const PROPERTY_COMMANDS = new Set(["property.edit", "clip.setProperty", "clip.clearProperty"]);

/** Commands that come along with what people asked for, as a font or what was typed before a cut does, and do not name it. */
const ALONG = new Set(["track.add", "asset.add", "caption.update"]);

/** Commands for clips of any kind, which say less than what of a text they changed. */
const ANY_CLIP = new Set(["clip.update", "clip.setTransition", "track.update"]);

/** Commands for code, which go after the fonts it uses: `asset.add` is not what people did then. */
const CODE_COMMANDS = new Set(["scene.add", "scene.update", "file.write"]);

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
      interpolation: { escapeValue: false },
    });
  }
  if (source === "ai") return t("operations.ai", { count });
  if (source === "folder") return t("operations.folder", { count });
  if (source === "other") return t("operations.other");
  if (text !== undefined && commands.some((command) => ANY_CLIP.has(command)))
    return t(`operations.text.${text}`);
  if (commands.some((command) => PROPERTY_COMMANDS.has(command))) {
    const [only] = properties;
    if (properties.length === 1 && only !== undefined) {
      return t("operations.property", { name: fieldName(t, `properties.${only}`) });
    }
    if (properties.length > 1) return t("operations.properties", { count: properties.length });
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
