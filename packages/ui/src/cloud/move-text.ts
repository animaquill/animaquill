import type { MoveBlocker, MoveFile, MoveStatus } from "@animaquill/host";
import { hexDigestOf } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { formatSize } from "../transfer/transfer.ts";
import { isMoving, moveBytes } from "./move.ts";
import { pathList } from "./repository-text.ts";

/**
 * How moving a repository of the server's own to GitHub reads (`MoveStatus`): how far it is, in
 * one line; why it waits or stopped, and what helps, with the ways out people have, the most
 * likely first. What goes by itself (GitHub away for a moment) only says that it tries again; what
 * needs people stands out. No DOM, so that tests read what people read.
 */

const plain = { interpolation: { escapeValue: false } } as const;

/** What people can do about a move, wherever it shows. */
export type MoveWay =
  | "pauseMove"
  | "resumeMove"
  | "cancelMove"
  /** Another repository on GitHub, in the dialog again: what went into this one stays there. */
  | "retargetMove"
  /** Lets the App at the account again, or on it at all. */
  | "installApp"
  /** Where people see the quota of their account on GitHub. */
  | "seeQuota";

/** A file of a move as people know it: what the project calls it, or its name in the history. */
export interface MoveFileShown {
  readonly name: string;
  /** The asset of the project that has it now, to show where it is. Undefined: none has. */
  readonly asset?: string;
}

export interface MoveLine {
  /** How it goes, in one line. */
  readonly text: string;
  /** Why it waits or stopped, and what helps. */
  readonly notes: readonly string[];
  /** People have to do something. */
  readonly attention: boolean;
  /** The first way is what people most likely want now: going on, where it waits for them. */
  readonly main: boolean;
  /** How far, from 0 to 100, see `movePercent`. */
  readonly percent: number;
  readonly ways: readonly MoveWay[];
  /** The word of the status bar. */
  readonly bar: string;
}

/** A large file of a move as people know it, see `MoveFileShown`. */
export type FileNamer = (file: MoveFile) => MoveFileShown;

/** Its name in the history, where nothing better is known: the last part of its path. */
export const fileNameOf = (file: MoveFile): string =>
  file.path === undefined ? file.oid.slice(0, 12) : file.path.slice(file.path.lastIndexOf("/") + 1);

/**
 * "不到 1 分钟", "约 7 分钟", "约 20 分钟", "约 1 小时", "约 3 小时": how long a move still takes, as
 * coarse as such a guess is good for: by the minute under ten, by five minutes under the hour.
 */
export function leftText(ms: number, t: TFunction): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes <= 1) return t("move.left.underMinute");
  if (minutes < 10) return t("move.left.minutes", { count: minutes });
  if (minutes < 55) return t("move.left.minutes", { count: Math.round(minutes / 5) * 5 });
  return t("move.left.hours", { count: Math.max(1, Math.round(minutes / 60)) });
}

/**
 * How far a move got, from 0 to 100, by the bytes it sent of all it sends (the history and the
 * large files together): what the bar, the line and the status bar all say. 100 only once done.
 */
export function movePercent(status: MoveStatus): number {
  if (status.phase === "done") return 100;
  const bytes = moveBytes(status);
  if (!bytes) return Math.min(99, status.percent ?? 0);
  if (bytes.total === 0) return status.progress?.pushed ? 99 : 0;
  return Math.min(99, Math.floor((bytes.done / bytes.total) * 100));
}

/** In how many minutes something tries again, from now. */
const inMinutes = (at: number | undefined, now: number): number =>
  at === undefined ? 1 : Math.max(1, Math.ceil((at - now) / 60_000));

/** How far it got, as the line says it while it goes by itself or is paused. */
function progressText(status: MoveStatus, t: TFunction): string {
  const { progress, plan } = status;
  const lfs = progress?.lfs;
  if (status.phase === "pushing" || !progress?.pushed) {
    const bytes = plan?.gitBytes ?? 0;
    return bytes > 0 && progress
      ? t("move.progress.history", {
          done: formatSize(Math.min(bytes, progress.gitBytes)),
          total: formatSize(bytes),
        })
      : t("move.progress.historyOnly");
  }
  if (status.phase === "catchingUp") return t("move.progress.catchingUp");
  if (status.phase === "switching") return t("move.progress.switching");
  if (lfs && lfs.count > 0)
    return t("move.progress.lfs", {
      done: lfs.done,
      count: lfs.count,
      doneSize: formatSize(lfs.doneBytes),
      size: formatSize(lfs.bytes),
    });
  return t("move.progress.catchingUp");
}

/**
 * Why it stopped, what helps, and what people can do, by the reason the server says. One this
 * editor does not know says its code, with the ways out that are always there.
 */
function stoppedLine(
  status: MoveStatus,
  file: FileNamer,
  t: TFunction,
): { readonly reason: string; readonly fix: string; readonly ways: readonly MoveWay[] } {
  const repo = status.target?.fullName ?? "";
  const words = { repo, ...plain };
  switch (status.reason) {
    case "tooLarge": {
      // Only what the project uses stops a move: one only the history names stays behind.
      const files = status.files ?? [];
      if (files.length === 0)
        return {
          reason: t("move.stopped.tooLargeSome"),
          fix: t("move.fix.tooLargeSome"),
          ways: ["resumeMove", "cancelMove"],
        };
      const names = files.map((each) => `「${file(each).name}」`);
      return {
        reason:
          files.length === 1
            ? t("move.stopped.tooLargeInUse", {
                name: names[0],
                size: formatSize(files[0]!.size),
                ...plain,
              })
            : t("move.stopped.tooLargeMany", {
                names: pathList(names),
                count: files.length,
                ...plain,
              }),
        fix: t("move.fix.tooLargeInUse"),
        ways: ["resumeMove", "cancelMove"],
      };
    }
    case "githubQuota":
      return {
        reason: t("move.stopped.githubQuota"),
        fix: t("move.fix.githubQuota"),
        ways: ["resumeMove", "seeQuota", "cancelMove"],
      };
    case "repoTouched":
      return {
        reason: t("move.stopped.repoTouched", words),
        fix: t("move.fix.repoTouched"),
        ways: ["retargetMove", "cancelMove"],
      };
    case "pushRefused":
      return {
        reason: t("move.stopped.pushRefused", words),
        fix: t("move.fix.pushRefused"),
        ways: ["resumeMove", "retargetMove", "cancelMove"],
      };
    case "workflows":
      return {
        reason: t("move.stopped.workflows"),
        fix: t("move.fix.workflows"),
        ways: ["cancelMove"],
      };
    case "defaultBranch":
      return {
        reason: t("move.stopped.defaultBranch", words),
        fix: t("move.fix.defaultBranch"),
        ways: ["resumeMove", "retargetMove", "cancelMove"],
      };
    case "notThere":
      return {
        reason: t("move.stopped.notThere", words),
        fix: t("move.fix.notThere"),
        ways: ["resumeMove", "retargetMove", "cancelMove"],
      };
    case "lfsRefused":
    case "lfsChanged":
    case "linkedElsewhere":
    case "archived":
    case "gone":
      return {
        reason: t(`move.stopped.${status.reason}`, words),
        fix: t(`move.fix.${status.reason}`),
        ways: ["resumeMove", "retargetMove", "cancelMove"],
      };
    case "uninstalled":
    case "suspended":
      return {
        reason: t(`move.stopped.${status.reason}`, words),
        fix: t(`move.fix.${status.reason}`),
        ways: ["installApp", "resumeMove", "cancelMove"],
      };
    case "transferred":
      return {
        reason: t("move.stopped.transferred", words),
        fix: t("move.fix.transferred"),
        ways: ["retargetMove", "cancelMove"],
      };
    case "localBroken":
      return {
        reason: t("move.stopped.localBroken"),
        fix: t("move.fix.localBroken"),
        ways: ["cancelMove"],
      };
    case "linkChanged":
      return {
        reason: t("move.stopped.linkChanged"),
        fix: t("move.fix.linkChanged"),
        ways: ["cancelMove"],
      };
    default:
      return {
        reason: t("move.stopped.other", { reason: status.reason ?? "?", ...plain }),
        fix: t("move.fix.other"),
        ways: ["resumeMove", "cancelMove"],
      };
  }
}

/**
 * What a move that waits waits for: GitHub, which comes back by itself, or something of the
 * project, which people may have to put right (`attention`).
 */
function waitingLine(
  status: MoveStatus,
  now: number,
  t: TFunction,
): { readonly note: string; readonly attention: boolean } {
  const reason = status.reason ?? "";
  // Archiving paused, as the move found before it began or as it was about to switch.
  if (reason.startsWith("archivePaused") || reason === "paused")
    return { note: t("move.waiting.archivePaused"), attention: true };
  if (reason === "conflicts") return { note: t("move.waiting.conflicts"), attention: true };
  if (reason === "merging") return { note: t("move.waiting.merging"), attention: false };
  if (reason === "keepsChanging")
    return { note: t("move.waiting.keepsChanging"), attention: false };
  if (reason === "unavailable" || reason === "remoteMoved")
    return {
      note: t("move.waiting.unavailable", { count: inMinutes(status.retryAt, now) }),
      attention: false,
    };
  return { note: t("move.waiting.archive"), attention: false };
}

/**
 * How a move goes, for the panel, the properties and the status bar: undefined where it does not
 * go (never asked for, only counted, cancelled, or done).
 */
export function moveLine(
  status: MoveStatus | undefined,
  options: {
    readonly leftMs?: number | undefined;
    readonly now: number;
    readonly file: FileNamer;
  },
  t: TFunction,
): MoveLine | undefined {
  if (!status || !isMoving(status)) return undefined;
  const percent = movePercent(status);
  const going = t("move.bar.going", { percent });
  if (status.phase === "stopped") {
    const { reason, fix, ways } = stoppedLine(status, options.file, t);
    return {
      text: t("move.line.stopped", { reason, ...plain }),
      notes: [fix],
      attention: true,
      main: true,
      percent,
      ways,
      bar: t("move.bar.stopped"),
    };
  }
  if (status.phase === "paused")
    return {
      text: t("move.line.paused", { percent, progress: progressText(status, t), ...plain }),
      notes: [t("move.note.paused")],
      attention: false,
      main: true,
      percent,
      ways: ["resumeMove", "cancelMove"],
      bar: t("move.bar.paused"),
    };
  const progress = progressText(status, t);
  const left =
    options.leftMs !== undefined && status.phase !== "waiting"
      ? t("move.line.left", { left: leftText(options.leftMs, t) })
      : "";
  const text = t("move.line.going", { percent, progress, left, ...plain });
  // Until the project is switched over people may pause it or let it go; not while it switches.
  const ways: MoveWay[] = status.phase === "switching" ? [] : ["pauseMove", "cancelMove"];
  const behind = leftBehind(status, t);
  if (status.phase === "waiting") {
    const { note, attention } = waitingLine(status, options.now, t);
    return {
      text,
      notes: [note, ...behind],
      attention,
      main: attention,
      percent,
      ways,
      bar: attention ? t("move.bar.waits") : going,
    };
  }
  return {
    text,
    notes: [t("move.note.editing"), ...behind],
    attention: false,
    main: false,
    percent,
    ways,
    bar: going,
  };
}

/**
 * Large files that do not go along: missing in the repository here already, or not themselves
 * there (put aside, as the weekly check does). A line each, where there are any.
 */
export function leftBehind(status: Pick<MoveStatus, "progress">, t: TFunction): string[] {
  const lfs = status.progress?.lfs;
  return [
    ...(lfs && lfs.bad > 0 ? [t("move.note.bad", { count: lfs.bad })] : []),
    ...(lfs && lfs.missing > 0 ? [t("move.note.missing", { count: lfs.missing })] : []),
  ];
}

/** Why the project cannot move now, and what helps, for the dialog: one line each. */
export function blockerText(
  blocker: MoveBlocker,
  file: (path: string) => MoveFileShown,
  t: TFunction,
): string {
  const paths = blocker.paths ?? [];
  switch (blocker.code) {
    case "archivePaused":
      return t("move.blocked.archivePaused");
    case "merging":
      return t("move.blocked.merging");
    case "moving":
      return t("move.blocked.moving");
    case "largeFile":
      return t("move.blocked.largeFile", { files: pathList(paths), ...plain });
    case "workflows":
      return t("move.blocked.workflows", { files: pathList(paths), ...plain });
    case "lfsTooLarge":
      return t("move.blocked.lfsTooLarge", {
        files: pathList(paths.map((path) => `「${file(path).name}」`)),
        count: paths.length,
        ...plain,
      });
    default:
      return t("move.blocked.other", { code: blocker.code, ...plain });
  }
}

/**
 * What the project calls a large file of a move: the asset whose file it is now, by its name, or
 * where none is, its name in the history (`fileNameOf`).
 */
export const fileNamerOf =
  (
    assets:
      | Readonly<
          Record<
            string,
            {
              readonly name?: string | undefined;
              readonly path: string;
              readonly hash?: string | undefined;
            }
          >
        >
      | undefined,
  ): FileNamer =>
  (file) => {
    // An oid of Git LFS is the SHA-256 in hexadecimal; an asset says its hash as the format does.
    const oid = file.oid.toLowerCase();
    for (const [id, asset] of Object.entries(assets ?? {}))
      if (asset.hash !== undefined && hexDigestOf(asset.hash) === oid)
        return {
          name: asset.name ?? asset.path.slice(asset.path.lastIndexOf("/") + 1),
          asset: id,
        };
    return { name: fileNameOf(file) };
  };

/**
 * What a reader of the page hears of a move as it changes: where it is, never how far (that would
 * be every few seconds), and that it is done. Empty where nothing is to be said.
 */
export function moveLiveText(status: MoveStatus | undefined, t: TFunction): string {
  if (!status) return "";
  if (status.phase === "done") return t("move.live.done");
  const line = moveLine(
    status,
    { now: Date.now(), file: (file) => ({ name: fileNameOf(file) }) },
    t,
  );
  if (!line) return "";
  if (status.phase === "paused") return t("move.live.paused");
  if (status.phase === "stopped") return t("move.live.stopped");
  return line.attention ? t("move.live.waits") : t("move.live.going");
}
