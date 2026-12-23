import {
  objectKey,
  objectOfPath,
  pathOfObject,
  type ObjectRef,
  type Path,
  type ProjectState,
} from "@animaquill/core";
import { failed, nameOf, objectText } from "./context.ts";
import type { ToolHost, ToolResult } from "./types.ts";

declare const setTimeout: (run: () => void, ms: number) => unknown;

/**
 * What people hold in the editor, such as a clip they drag, is theirs until they let go: a change
 * of AI that touches it waits, and is then checked against what they made of it as any other
 * change. It waits a while at most, and never where the task stopped. Hosts say what is held
 * (`ToolHost.held`); one that says nothing never makes a change wait.
 */

/** How long a change waits for people to let go. */
export const HANDS_MS = 10_000;
/** How often it looks whether they did. */
const LOOK_MS = 50;

/** How waiting ended: they let go, they still hold something it touches, or the task stopped. */
export type HandsEnd =
  | { readonly end: "free" }
  | { readonly end: "busy"; readonly objects: readonly ObjectRef[] }
  | { readonly end: "stopped" };

const FREE: HandsEnd = { end: "free" };

/** Whether one path is the other, or lies under it. */
export function pathsMeet(a: Path, b: Path): boolean {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) if (a[index] !== b[index]) return false;
  return true;
}

/**
 * Those of the held objects that writing these paths touches: in, under or around them. A timeline
 * that is held is what it is itself, such as its master volume, and not every clip on it.
 */
export function touched(held: readonly ObjectRef[], paths: readonly Path[]): readonly ObjectRef[] {
  return held.filter((ref) => {
    const at = pathOfObject(ref);
    return paths.some(
      (path) =>
        objectKey(objectOfPath(path)) === objectKey(ref) ||
        (ref.kind !== "timeline" && pathsMeet(path, at)),
    );
  });
}

/** What waiting asks of the host. */
export type Hands = Pick<ToolHost, "held" | "waiting" | "stopped">;

/**
 * Waits until people hold nothing that a change touches. `paths` is where it would write, worked
 * out only while something is held, and again once they let go of what it touched, as what they did
 * may lead it elsewhere; undefined where it writes nothing, such as a change that fails anyway.
 */
export async function untilFree(
  hands: Hands,
  paths: () => Promise<readonly Path[] | undefined>,
): Promise<HandsEnd> {
  const held = () => hands.held?.() ?? [];
  if (held().length === 0) return FREE;
  const until = Date.now() + HANDS_MS;
  let said: string | undefined;
  try {
    for (;;) {
      const at = await paths();
      let objects = touched(held(), at ?? []);
      if (objects.length === 0) return FREE;
      while (objects.length > 0) {
        if (hands.stopped?.() === true) return { end: "stopped" };
        if (Date.now() >= until) return { end: "busy", objects };
        const now = objects.map(objectKey).join("\n");
        if (now !== said) hands.waiting?.(objects);
        said = now;
        await new Promise<void>((resolve) => setTimeout(resolve, LOOK_MS));
        objects = touched(held(), at ?? []);
      }
      if (hands.stopped?.() === true) return { end: "stopped" };
    }
  } finally {
    if (said !== undefined) hands.waiting?.(undefined);
  }
}

/** What a change answers that people held an object of for too long. */
export function busyResult(state: ProjectState, objects: readonly ObjectRef[]): ToolResult {
  const names = objects.map((ref) => objectText(state, ref)).join(", ");
  const them = objects.length === 1 ? "it" : "them";
  return failed(
    `error busy: the user is changing ${names} in the editor right now, so this change waited ${HANDS_MS / 1000} seconds and was not made. Once the user let go of ${them}, read ${them} again before deciding whether to make the change still: the user may have just decided this. Other objects can be changed meanwhile. Nothing was written.`,
    {
      busy: objects.map((ref) => {
        const name = nameOf(state, ref);
        return { ...ref, ...(name !== undefined && name !== "" && { name }) };
      }),
    },
  );
}
