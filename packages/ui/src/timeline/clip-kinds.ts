import type { ClipState } from "@animaquill/core";

/**
 * The seven kinds of clips as people tell them apart, each with a colour (`--aq-clip-…`): what
 * shows a picture is cool, what is heard is warm, and words have none.
 */
export const CLIP_KINDS = ["video", "scene", "image", "text", "voice", "music", "sfx"] as const;
export type ClipKind = (typeof CLIP_KINDS)[number];

/** What a track of sound is for, as the project says it. */
const ROLES = new Map<unknown, ClipKind>([
  ["voice", "voice"],
  ["music", "music"],
  ["effects", "sfx"],
]);

/** What a track says of itself. */
interface OnTrack {
  readonly name?: string | undefined;
  readonly role?: unknown;
}

/** What people call the tracks they put sounds on, and those sounds. */
const NAMES: readonly (readonly [RegExp, ClipKind])[] = [
  [/配音|旁白|人声|解说|对白|voice|narrat|dialog/i, "voice"],
  [/音效|效果音|\bsfx\b|effect/i, "sfx"],
  [/音乐|配乐|bgm|music/i, "music"],
];

const kindByName = (name: string) => NAMES.find(([words]) => words.test(name))?.[1];

/**
 * The kind of a clip, by what it shows and, for a sound, by what its track is for: as the project
 * says, or as the name of the track tells. What nothing tells is music, and sound that code makes
 * an effect, unless its own name says that it is music.
 */
export function clipKindOf(clip: Pick<ClipState, "source" | "name">, track: OnTrack): ClipKind {
  switch (clip.source.kind) {
    case "scene":
      return "scene";
    case "image":
      return "image";
    case "text":
      return "text";
    case "audio":
    case "sound": {
      const { name = "", role } = track;
      const said = ROLES.get(role) ?? kindByName(name);
      if (said || clip.source.kind === "audio") return said ?? "music";
      return kindByName(clip.name ?? "") ?? "sfx";
    }
    default:
      return "video";
  }
}
