// Adapted from pi-web (https://github.com/agegr/pi-web), lib/tool-call-expansion.ts, commit 57cea50.
// Copyright (c) 2026 agegr. MIT License; see LICENSES/pi-web.txt.
import { useSyncExternalStore, useState } from "react";
import { Emitter } from "../workbench/emitter.ts";

/**
 * What people opened in the chat, by the id of what they opened: a call of a tool, the process of
 * a turn, a thought. A turn moves from running to done and its parts are drawn again; plain state
 * of a component would close what people just opened. Kept outside React for that, as long as the
 * page is open.
 */
const opened = new Map<string, boolean>();
const changes = new Emitter();

/** Whether people opened or closed something, or undefined when they left it as it came. */
export function openedOf(id: string | undefined): boolean | undefined {
  return id === undefined ? undefined : opened.get(id);
}

export function setOpened(id: string | undefined, open: boolean): void {
  if (!id || opened.get(id) === open) return;
  opened.set(id, open);
  changes.emit();
}

/** Open or closed as people left it, else as it comes: a failed call comes open. */
export function useOpened(id: string, byDefault: boolean): [boolean, (open: boolean) => void] {
  const left = useSyncExternalStore(changes.subscribe, () => openedOf(id));
  const [came] = useState(byDefault);
  // What comes open may change once, such as a call that fails after it showed.
  return [left ?? (byDefault || came), (next: boolean) => setOpened(id, next)];
}
