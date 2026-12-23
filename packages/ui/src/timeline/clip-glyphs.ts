/*
 * The small marks of the kinds of clips, before their names on the timeline: colour alone does not
 * tell them apart for everybody. Drawn in lines, as the icons of the rest of the editor.
 */

/** The marks are in a box of this size, as those of the icons are. */
export const GLYPH_BOX = 24;

const SHAPES: Readonly<Record<string, string>> = {
  // A piece of film.
  video: "M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4",
  // Code between two brackets.
  scene: "M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14",
  // A picture with a mountain and the sun.
  image: "M3 5h18v14H3zM4 17l5-5 4 4 3-3 4 4M15.5 9.5h.01",
  // Waves of sound.
  audio: "M3 10v4M7.5 7v10M12 4v16M16.5 8v8M21 10.5v3",
  // A note: sound that code makes.
  sound: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  text: "M5 6h14M12 6v13",
  caption: "M5 6h14M12 6v13",
  // A snowflake: it stands still, whatever it is.
  frozen:
    "M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17M9 4l3 3 3-3M9 20l3-3 3 3M4 11l4-1.7L7.3 5M20 13l-4 1.7.7 4.3M20 11l-4-1.7.7-4.3M4 13l4 1.7L7.3 19",
  // An eye with a line through it: turned off, whatever it is.
  off: "M4 4l16 16M9.5 5.5C16 4 20 8.5 22 12a17 17 0 0 1-3 4M6 7.5A17 17 0 0 0 2 12c2 4 6 7 10 7a10 10 0 0 0 4-1",
};

const paths = new Map<string, Path2D>();

/** The mark of a kind of clip. A colour has none: it is what it shows. */
export function glyphOf(kind: string): Path2D | undefined {
  const shape = Object.hasOwn(SHAPES, kind) ? SHAPES[kind] : undefined;
  if (shape === undefined || typeof Path2D === "undefined") return undefined;
  let path = paths.get(kind);
  if (!path) paths.set(kind, (path = new Path2D(shape)));
  return path;
}
