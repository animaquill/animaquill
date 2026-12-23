/**
 * Where the caret of a text field is, which the browser does not say. A field has the same text
 * behind it, laid out the same, and that can be asked.
 */
export function caretRect(behind: HTMLElement, offset: number): DOMRect | undefined {
  const texts = document.createTreeWalker(behind, NodeFilter.SHOW_TEXT);
  let left = offset;
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const { length } = node.nodeValue ?? "";
    if (left <= length) {
      const range = document.createRange();
      range.setStart(node, left);
      range.collapse(true);
      return range.getClientRects()[0] ?? range.getBoundingClientRect();
    }
    left -= length;
  }
  return undefined;
}

/** Whether the caret is in the first line of a field, or in the last one. */
export function isOnEdge(behind: HTMLElement, offset: number, edge: "first" | "last"): boolean {
  const caret = caretRect(behind, offset);
  if (!caret || caret.height === 0) return true;
  const box = behind.getBoundingClientRect();
  return edge === "first"
    ? caret.top - box.top < caret.height * 0.9
    : box.bottom - caret.bottom < caret.height * 0.9;
}
