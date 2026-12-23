import type { PictureIssue, PlacedText } from "../look.ts";
import { withId, type ProblemFields, type ProjectProblem } from "./model.ts";

/**
 * What is wrong with what a clip shows, as far as looking at its frames tells, see `pictureIssues`:
 * found by whoever renders frames, so a host reports it. Text on a picture is a warning; what may
 * well be meant that way is only a check.
 */
export const PICTURE_CODES = [
  "text-overlap",
  "text-cut",
  "text-edge",
  "text-small",
  "text-contrast",
  "text-behind-canvas",
  "text-outside",
  "font-missing",
  "picture-empty",
  "nothing-moves",
] as const;

/** So many characters of a text say which one it is. */
const TEXT_SHOWN = 16;

/** The first words of a text. */
export const shortText = (text: string): string =>
  [...text].length > TEXT_SHOWN ? `${[...text].slice(0, TEXT_SHOWN).join("")}…` : text;

/** What an issue of a picture is as a problem of the project, about the clip that shows it. */
export function pictureProblem(
  issue: PictureIssue,
  timeline: string,
  /** The scene of the clip, for where to look. */
  scene: string | undefined,
): ProjectProblem {
  const { text } = issue;
  const about = (each: PlacedText) => ({ text: shortText(each.text) });
  const make = (
    code: (typeof PICTURE_CODES)[number],
    params: Record<string, string | number>,
    severity: ProblemFields["severity"] = "warning",
  ) =>
    withId({
      source: "picture",
      severity,
      code,
      params: { ...about(text), ...(scene !== undefined && { scene }), ...params },
      subject: { kind: "clip", id: text.layer, timeline },
      ...(text.name !== undefined && { place: text.name }),
    });
  switch (issue.kind) {
    case "overlap":
      return make("text-overlap", {
        other: shortText(issue.other.text),
        share: Math.round(issue.share * 100),
      });
    case "cut":
      return make("text-cut", {
        share: Math.round(issue.share * 100),
        by: issue.by ?? (issue.side ? `edge-${issue.side}` : "edge"),
      });
    case "edge":
      return make("text-edge", {
        side: issue.side,
        left: Math.round(issue.left),
        safe: Math.round(issue.safe),
      });
    case "small":
      return make("text-small", { size: Math.round(issue.size), more: issue.more });
    case "contrast":
      return make("text-contrast", { contrast: issue.contrast });
    case "canvas":
      return make("text-behind-canvas", {});
    case "outside":
      return make("text-outside", { by: issue.side ? `edge-${issue.side}` : "edge" });
    case "font":
      return make("font-missing", { fonts: issue.fonts.join(", ") }, "check");
  }
}

/** The same thing wrong with the same text, whatever the numbers were on the frame it was seen on. */
export function pictureKey({ code, subject, place, params }: ProjectProblem): string {
  return JSON.stringify([
    code,
    subject?.timeline ?? null,
    subject?.id ?? null,
    place ?? null,
    code === "text-small" ? null : (params["text"] ?? null),
    params["other"] ?? null,
    code === "gap-empty" ? (params["from"] ?? null) : null,
  ]);
}
