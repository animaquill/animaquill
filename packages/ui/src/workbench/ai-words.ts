import type { TFunction } from "i18next";
import { isToolWorker, type AiMark } from "./ai-presence.ts";

/** Who AI is, as the start of a sentence: "AI ", "Claude Code " or "「剪开场」". */
export const whoOf = (t: TFunction, { worker, label }: Pick<AiMark, "worker" | "label">): string =>
  isToolWorker(worker) || label === t("ai.presence.name") ? `${label} ` : `「${label}」`;

/** What AI does or did with something, for the pointer and for screen readers; empty for nothing. */
export function aiText(t: TFunction, mark: AiMark | undefined): string {
  if (!mark) return "";
  return t(`ai.presence.${mark.doing ?? "changed"}`, {
    who: whoOf(t, mark),
    interpolation: { escapeValue: false },
  });
}

/** What an item of a list says for screen readers and the tests of where AI is on it. */
export const aiMarkOf = (t: TFunction, mark: AiMark | undefined) =>
  mark && {
    "data-ai": mark.doing ?? "changed",
    "data-ai-changed": mark.changed,
    "data-ai-by": mark.label,
    "aria-description": aiText(t, mark),
  };
