import type { OutputIssue } from "@animaquill/core";
import type { TFunction } from "i18next";

/** What to look at in a video, in words, without where it is. */
export function issueText(t: TFunction, issue: OutputIssue): string {
  const { kind, from, to, text, loudness } = issue;
  if (kind === "broken") return text ?? "";
  return t(`export.check.${kind}`, {
    seconds: Number((to - from).toFixed(1)),
    text: text ?? "",
    lufs: loudness?.toFixed(1) ?? "",
    interpolation: { escapeValue: false },
  });
}
