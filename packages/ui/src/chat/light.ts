/** How long something stays lit: long enough to find it, see `[data-lit]` in the styles. */
const LIT_MS = 1200;

/** Lights something up for a moment, for people whose click leads to it: "here it goes on". */
export function lightUp(element: Element | null | undefined): void {
  if (!element) return;
  // From the start again, where it is lit already.
  element.removeAttribute("data-lit");
  requestAnimationFrame(() => {
    element.setAttribute("data-lit", "");
    setTimeout(() => element.removeAttribute("data-lit"), LIT_MS);
  });
}
