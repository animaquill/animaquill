import { entryOf, sceneFilesOf, soundFilesOf, type ProjectState } from "@animaquill/core";

export interface FileTitle {
  /** What people call it: the scene or the sound it belongs to, or its path where it is of none. */
  readonly name: string;
  /** Which of the files of that it is, where there is more than one. */
  readonly file?: string;
}

/** What a file of the project is called on screen: its folder is an id, which says nothing. */
export function fileTitle(state: ProjectState | undefined, path: string): FileTitle {
  const [, kind, id = "", file] = /^(scenes|sounds)\/([^/]+)\/(.+)$/.exec(path) ?? [];
  if (!state || file === undefined) return { name: path };
  const scene = kind === "scenes";
  const owner = scene ? entryOf(state.scenes, id) : entryOf(state.sounds, id);
  if (!owner) return { name: path };
  const files = scene ? sceneFilesOf(state, id) : soundFilesOf(state, id);
  return { name: owner.name, ...(files.length > 1 && { file }) };
}
