import {
  USER,
  objectOfPath,
  pathOfObject,
  type ChangeRecord,
  type Origin,
  type Path,
  type ProjectState,
  type UndoObstacle,
} from "@animaquill/core";
import type { TFunction } from "i18next";
import type { Dialogs } from "./dialogs.ts";
import type { Notifications } from "./notifications.ts";
import { fieldName } from "../chat/change-line.ts";
import type { Describe } from "../chat/change-value.ts";
import { changeName } from "../chat/objectName.ts";

/**
 * A place of the project in a few words, as people know it: "片段「标题」 透明度", "项目 名称". For
 * the list of what stayed when something was taken back.
 */
export function placeText(
  t: TFunction,
  state: ProjectState,
  path: readonly string[],
  describe?: Describe,
): string {
  const ref = objectOfPath(path);
  const kind = t(`chat.kinds.${ref.kind}`);
  const name = ref.kind === "project" ? undefined : changeName(t, ref, state);
  const what = name === undefined ? kind : `${kind}「${name}」`;
  const about = { change: ref, state, describe };
  const inner = path.slice(ref.kind === "project" ? 1 : pathOfObject(ref).length);
  const at = inner.indexOf("properties");
  const field =
    at >= 0 && inner[at + 1] !== undefined
      ? fieldName(t, `properties.${inner[at + 1]}`, about)
      : inner[0] !== undefined
        ? fieldName(t, inner[0], about)
        : undefined;
  return field === undefined ? what : `${what} ${field}`;
}

/**
 * Who changed the places that stayed when something was taken back, as far as this window keeps a
 * record: the person, one other conversation of the chat (by its title), or others.
 */
export type KeptBy =
  | { readonly kind: "you" }
  | { readonly kind: "chat"; readonly title: string }
  | { readonly kind: "others" };

const meets = (a: readonly string[], b: readonly string[]) =>
  a.length <= b.length ? a.every((key, at) => b[at] === key) : b.every((key, at) => a[at] === key);

/**
 * Who changed the places of `kept` after `origin` last did, from the records of changes: for each
 * place the last change of somebody else that wrote it, or above or below it. Several conversations
 * of the chat can change the project at once, so "you changed it" is said only where the person
 * did. `chatOf` names the conversation of an origin of AI, where it is one of the chat. A place no
 * record says anything of (too long ago, or from before the page was opened) counts as others;
 * nothing where no record says anything of any of them, which people hear as before: that they
 * changed it.
 */
export function keptByOf(
  records: readonly ChangeRecord[],
  origin: Origin,
  kept: readonly (readonly string[])[],
  chatOf: (origin: Origin) => string | undefined,
): KeptBy | undefined {
  if (kept.length === 0) return undefined;
  const from = records.findLastIndex(
    (record) => record.origin === origin && record.takesBack === undefined,
  );
  const after = from < 0 ? [] : records.slice(from + 1);
  const who = new Set<string>();
  let unknown = 0;
  for (const path of kept) {
    const last = after.findLast(
      (record) => record.origin !== origin && record.paths.some((written) => meets(written, path)),
    );
    // No record of it: nobody can be named, and it is not said to be the person's either.
    if (!last) {
      unknown += 1;
      who.add("others");
      continue;
    }
    if (last.takesBack !== undefined || last.origin === USER) who.add("you");
    else {
      const title = chatOf(last.origin);
      who.add(title === undefined ? "others" : `chat:${title}`);
    }
  }
  // No record of any of it: as people heard it before records were kept.
  if (unknown === kept.length) return undefined;
  if (who.size !== 1) return { kind: "others" };
  const [only] = who;
  if (only === "you") return { kind: "you" };
  if (only?.startsWith("chat:")) return { kind: "chat", title: only.slice("chat:".length) };
  return { kind: "others" };
}

/** Something taken back, or done again, as people hear of it, see `tellTakenBack`. */
export interface TakenBack {
  readonly direction: "undo" | "redo";
  /** What went, where that is one step of several: "AI 的「标题上移」". Else it says how many places. */
  readonly what?: string;
  /** How many places went, as the card of the task counts them. */
  readonly count: number;
  /** Some of it had gone before: this was the rest. */
  readonly isRest?: boolean;
  /** Where it stayed as it was, as it was changed since (`obstacle`), and how many places that is. */
  readonly kept: readonly Path[];
  readonly keptCount: number;
  readonly obstacle?: UndoObstacle | undefined;
  /** Who changed what stayed, where that is known, see `keptByOf`. */
  readonly keptBy?: KeptBy | undefined;
}

/**
 * What taking back came to, or doing again: what went back, and how many places stayed because they
 * were changed since, with the way to see which, and to do it again (`again`). It says so in place
 * of `notice` where that is still there. Returns the id of what it said, if anything.
 */
export function tellTakenBack(
  {
    t,
    notifications,
    dialogs,
    describe,
  }: {
    readonly t: TFunction;
    readonly notifications: Notifications;
    readonly dialogs: Dialogs;
    readonly describe?: Describe;
  },
  state: ProjectState | undefined,
  taken: TakenBack,
  again: (() => void) | undefined,
  notice?: number,
): number | undefined {
  const { what, count, keptCount } = taken;
  const asText = { interpolation: { escapeValue: false } };
  if (taken.direction === "redo") {
    if (keptCount === 0) return undefined;
    return notifications.push(
      what === undefined
        ? t("notice.takenBack.redonePartly", { count, kept: keptCount })
        : t("notice.takenBack.redoneStepPartly", { what, kept: keptCount, ...asText }),
    );
  }
  const message =
    what === undefined
      ? t(taken.isRest ? "notice.takenBack.undoneRest" : "notice.takenBack.undone", { count })
      : t("notice.takenBack.undoneStep", { what, ...asText });
  const actions = again ? [{ label: t("notice.takenBack.redo"), run: again }] : [];
  if (keptCount === 0) return notifications.update(notice, message, { actions });
  const why =
    taken.obstacle === "inUse"
      ? "inUse"
      : taken.keptBy?.kind === "chat"
        ? "changedByChat"
        : taken.keptBy?.kind === "others"
          ? "changedLater"
          : "changed";
  const title = taken.keptBy?.kind === "chat" ? { title: taken.keptBy.title, ...asText } : {};
  const places = state ? taken.kept.map((path) => placeText(t, state, path, describe)) : [];
  // One that stays until people close it is a new one: the one before goes by itself.
  if (notice !== undefined) notifications.dismiss(notice);
  return notifications.push(message, {
    stays: true,
    warning: {
      text: t(`notice.takenBack.kept.${why}`, { count: keptCount, ...title }),
      action: {
        label: t("notice.takenBack.showKept", { count: keptCount }),
        run: () =>
          void dialogs.confirm({
            title: t("notice.takenBack.keptTitle", { count: keptCount }),
            message: t(`notice.takenBack.kept.${why}`, { count: keptCount, ...title }),
            confirm: t("dialog.close"),
            noticeOnly: true,
            details: [{ title: t("notice.takenBack.keptList"), items: [...new Set(places)] }],
          }),
      },
    },
    actions,
  });
}
