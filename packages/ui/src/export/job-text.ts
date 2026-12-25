import type { TFunction } from "i18next";
import type { VideoJob } from "./video.ts";

export type ShownJob = Pick<
  VideoJob,
  | "done"
  | "total"
  | "stopping"
  | "writing"
  | "written"
  | "pausing"
  | "paused"
  | "measuring"
  | "makingSound"
  | "catchingUp"
  | "readingMedia"
  | "hidden"
>;

/** How much of an export is done, in whole percent: 100 only once all of it is. */
export const percentOf = ({ done, total }: Pick<VideoJob, "done" | "total">): number =>
  total > 0 ? Math.floor((done / total) * 100) : 0;

/** What an export does right now, in a few words, or nothing while it just goes on. */
export function waitText(t: TFunction, job: ShownJob): string | undefined {
  const { measuring, catchingUp } = job;
  if (job.stopping) return t("export.video.stopping");
  if (job.writing) {
    return t("export.video.writing", { percent: Math.round((job.written ?? 0) * 100) });
  }
  if (job.pausing) return t("export.queue.status.pausing");
  if (job.paused) return t("export.queue.status.windowClosed");
  if (job.makingSound) return t("export.video.makingSound");
  if (measuring !== undefined) {
    const { done, pass } = measuring;
    const percent = Math.floor(done * 100);
    if (pass > 1) return t("export.video.measuringAgain", { pass, percent });
    return t("export.video.measuring", { percent });
  }
  if (catchingUp !== undefined) {
    return t("export.resume.catchingUp", { percent: Math.floor(catchingUp * 100) });
  }
  if (job.readingMedia) return t("export.queue.status.readingMedia");
  if (job.hidden) return t("export.queue.status.hidden");
  return undefined;
}
