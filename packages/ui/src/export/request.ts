import type { OutputIssue } from "@animaquill/core";
import type { LocalFolder } from "@animaquill/host";
import type { SoundCodecName, VideoCodecName } from "@animaquill/media";
import { toSeconds } from "@animaquill/schema";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { CoverChoice, ExportChoice, PlaceId } from "./choice.ts";

/** The stretch of a timeline that goes out, in seconds. */
export interface ExportRange {
  /** `custom` is what AI named. */
  readonly id: "all" | "marks" | "selection" | "custom";
  readonly from: number;
  readonly to: number;
}

/** What becomes of the captions. Without one they are in the picture, as they are in the preview. */
export interface CaptionsChoice {
  readonly inPicture: boolean;
  /** They go next to the video too, as subtitles in a file of their own. */
  readonly file: boolean;
}

/** Everything about an export that somebody decides before it starts: people, or AI. */
export interface ExportRequest {
  readonly timeline: string;
  readonly choice: ExportChoice;
  readonly range: ExportRange;
  /** Without the ending of a file, which follows from how it is encoded. */
  readonly name: string;
  readonly place: PlaceId;
  /** The folder of `project` and `folder`. */
  readonly folder?: LocalFolder | undefined;
  readonly cover?: CoverChoice | undefined;
  /** The cover goes next to the video too, as a picture of its own. */
  readonly coverFile?: boolean;
  readonly captions?: CaptionsChoice | undefined;
  /** It goes in a small window of its own where the browser has them, so that it goes on behind others. */
  readonly ownWindow: boolean;
  /** The graphics card failed here before, and gets another try. */
  readonly retryCard?: boolean;
}

/** The folder in that of a project where its exports go. */
export const EXPORTS_FOLDER = "exports";

/** What came of an export, for people and AI. */
export interface ExportResult {
  /** The name of the file, which a number may have been added to. */
  readonly file: string;
  /** Where it is, for people: the folder and the name. Only the name of a download. */
  readonly path: string;
  readonly kind: "file" | "download";
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly seconds: number;
  /** Where on the timeline it starts. */
  readonly from: number;
  readonly timeline: string;
  readonly codec: VideoCodecName;
  readonly soundCodec?: SoundCodecName;
  /** Measured of what is in the file, in LUFS and dBTP; nothing without sound, or for silence. */
  readonly loudness?: number;
  readonly truePeak?: number;
  /** What to look at, see `outputIssues`. */
  readonly issues: readonly OutputIssue[];
  /** To play it, where it is a file that can be read. */
  readonly read?: () => Promise<Blob>;
}

/**
 * What can be exported of a timeline, the one suggested first: in to out where people marked them,
 * and otherwise all of it. The selected clips are only there to choose: whatever was added or
 * clicked last is selected. Nothing for an empty timeline.
 */
export function rangesOf(
  timeline: Pick<TimelineEditor, "getSnapshot" | "hasMarks" | "markedRange">,
): readonly ExportRange[] {
  const { model, selection } = timeline.getSnapshot();
  if (!model || model.duration === 0) return [];
  const marked = timeline.hasMarks ? timeline.markedRange : undefined;
  const marks = marked && {
    id: "marks" as const,
    from: toSeconds(marked.from),
    to: toSeconds(marked.to),
  };
  const all: ExportRange = { id: "all", from: 0, to: model.duration };
  const boxes = [...selection].flatMap((id) => {
    const box = model.boxes.get(id);
    return box ? [box] : [];
  });
  const first = marks ? [marks, all] : [all];
  const from = Math.min(...boxes.map(({ start }) => start));
  // A timeline of a fixed length can end before its last clip does.
  const to = Math.min(Math.max(...boxes.map(({ end }) => end)), model.duration);
  return from < to ? [...first, { id: "selection", from, to }] : first;
}
