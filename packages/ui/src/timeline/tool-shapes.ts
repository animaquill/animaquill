/*
 * The shapes of the editing tools, each of another outline so that they are told apart at a glance:
 * the open end of a clip with an arrow that takes the rest along for ripple, a cut between two
 * triangles for roll, a clip with a double arrow inside for slip, whose content moves, and a narrow
 * clip between two arrows for slide, which moves itself. The toolbar draws them as icons, and the
 * pointer has them as cursors.
 */

/** The lines of each shape, as SVG path data in a box of 24 by 24. */
export const TOOL_SHAPES = {
  ripple: "M10 4H4v16h6M11 12h10M17 8l4 4-4 4",
  roll: "M12 3v18M8 7.5v9L2.5 12zM16 7.5v9l5.5-4.5z",
  slip: "M2.5 5h19v14h-19zM7 12h10M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5",
  slide: "M9 5h6v14H9zM6 12H1.5M4 9.5 1.5 12 4 14.5M18 12h4.5M20 9.5l2.5 2.5-2.5 2.5",
} as const;

export type ShapedTool = keyof typeof TOOL_SHAPES;

/**
 * The two ways of following the playhead, in the same lines: the playhead with an arrow that turns
 * the page, and the playhead held between two brackets in the middle.
 */
export const FOLLOW_SHAPES = {
  page: "M6 4h6M9 4v16M14 12h7M18 9l3 3-3 3",
  center: "M6 5H4v14h2M18 5h2v14h-2M9 4h6M12 4v16",
} as const;

/**
 * A cursor of a shape: black lines on a white outline, which shows on any colour of clip, with
 * its hot spot in the middle; a plain cursor where a browser cannot show it.
 */
function cursorOf(path: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${path}" stroke="#ffffff" stroke-width="4"/>` +
    `<path d="${path}" stroke="#000000" stroke-width="1.6"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, ew-resize`;
}

export const TOOL_CURSORS: Readonly<Record<ShapedTool, string>> = {
  ripple: cursorOf(TOOL_SHAPES.ripple),
  roll: cursorOf(TOOL_SHAPES.roll),
  slip: cursorOf(TOOL_SHAPES.slip),
  slide: cursorOf(TOOL_SHAPES.slide),
};
