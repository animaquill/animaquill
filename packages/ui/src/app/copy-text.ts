/**
 * Puts text on the clipboard, and says whether it could. The clipboard of the browser is only
 * there on pages of a secure context (https, or this computer), and may say no even there; a page
 * of a server reached over plain http copies the old way, through a selection that nobody sees
 * (`execCommand("copy")`, which still works in a click). Whoever asks says what came of it: where
 * neither worked, the words to copy are best shown selected, for Ctrl+C.
 */
export async function copyText(text: string): Promise<boolean> {
  const clipboard = window.isSecureContext ? navigator.clipboard : undefined;
  if (!clipboard) return copiedTheOldWay(text);
  try {
    await clipboard.writeText(text);
    return true;
  } catch (error) {
    console.warn("The clipboard said no", error);
    // A click lets copying the old way go on for a few seconds still.
    return copiedTheOldWay(text);
  }
}

/**
 * Copies through a selection of a box nobody sees: whether it went. The focus and what was selected
 * come back afterwards.
 */
function copiedTheOldWay(text: string): boolean {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const selection = document.getSelection();
  const ranges = selection
    ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))
    : [];
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.setAttribute("aria-hidden", "true");
  box.style.position = "fixed";
  box.style.top = "0";
  box.style.left = "0";
  box.style.opacity = "0";
  box.style.pointerEvents = "none";
  document.body.append(box);
  let done = false;
  try {
    box.select();
    done = document.execCommand("copy");
  } catch {
    done = false;
  } finally {
    box.remove();
    before?.focus({ preventScroll: true });
    if (selection) {
      selection.removeAllRanges();
      for (const range of ranges) selection.addRange(range);
    }
  }
  return done;
}

/** Selects the words of `element`, for people to copy them themselves (Ctrl+C). */
export function selectWords(element: Element): void {
  const selection = document.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
}
