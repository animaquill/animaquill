import { INSTRUCTIONS_FILE } from "./import-file.ts";

/**
 * How AGENTS.md of a new project starts: what the project is, where the manual is, how changes are
 * made and checked. It points the way and says nothing that changes with a version of the editor,
 * so it stays right as it is. Below it go the ways of this project, which people and AI add.
 * English, as everything AnimaQuill says to AI.
 */
export const INSTRUCTIONS_START = `# Instructions for AI

This folder is an AnimaQuill project: a video made of timelines, clips, HTML scenes and code. The project format and the scene runtime are described in the AnimaQuill manual, which the aq_guide tool reads (topics "format/..." and "scene-runtime/...").

- Timelines, clips, keyframes, transitions and effects are changed with the aq_edit tool, not by writing their JSON files: aq_edit checks every change against the format and what others changed, and the user can undo it as one step.
- Code of scenes and sounds (files under scenes/, sounds/ and code/) and this file are text: aq_file_edit changes them, and so do your own file tools where you have them.
- After a change, aq_check_run lists what is wrong with the project.

## This project

`;

/** The heading that the ways of a project go below, in `INSTRUCTIONS_START`. */
const NOTES_HEADING = /^##[ \t]+This project[ \t]*\r?$/im;

/** How much of the notes of a project AI gets with its overview, in characters. */
export const MAX_PROJECT_NOTES = 4000;

/** Where the notes of a project begin in its AGENTS.md: below their heading, or all of it without. */
function notesFrom(text: string): number {
  const heading = NOTES_HEADING.exec(text);
  return heading ? heading.index + heading[0].length : 0;
}

/**
 * What AGENTS.md says of this very project, which AI gets in every conversation: what is below
 * "## This project", or the whole file where people wrote one of their own without that heading.
 */
export const projectNotes = (text: string | undefined): string =>
  text === undefined ? "" : text.slice(notesFrom(text)).trim();

/** AGENTS.md with other notes: the rest stays as it is. A project without the file gets a new one. */
export function withProjectNotes(text: string | undefined, notes: string): string {
  const file = text ?? INSTRUCTIONS_START;
  const from = notesFrom(file);
  const said = notes.trim();
  const body = said === "" ? "" : `${said}\n`;
  return from === 0 ? body : `${file.slice(0, from).trimEnd()}\n\n${body}`;
}

/** The files a new project starts with, besides its documents. */
export const startingFiles = (): Readonly<Record<string, string>> => ({
  [INSTRUCTIONS_FILE]: INSTRUCTIONS_START,
});
