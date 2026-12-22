/** What to watch, to be able to take it all back. */
export const WATCHED: MutationObserverInit = {
  subtree: true,
  childList: true,
  attributes: true,
  attributeOldValue: true,
  characterData: true,
  characterDataOldValue: true,
};

/**
 * Takes back what happened to a page, last thing first, so that every step finds what it left. It
 * is what makes `scene()` forgiving: code that adds rows, writes text and splits it can run again on
 * the page it started with, and does not have to clean up.
 */
export function undo(records: readonly MutationRecord[]): void {
  for (const record of records.toReversed()) {
    const { target } = record;
    if (record.type === "characterData") {
      (target as CharacterData).data = record.oldValue ?? "";
      continue;
    }
    if (record.type === "attributes") {
      const name = record.attributeName ?? "";
      const element = target as Element;
      if (record.oldValue === null) element.removeAttributeNS(record.attributeNamespace, name);
      else element.setAttributeNS(record.attributeNamespace, name, record.oldValue);
      continue;
    }
    for (const node of record.addedNodes) if (node.parentNode === target) target.removeChild(node);
    // Something that ran on a frame may have taken the neighbor away. Then the end has to do.
    const next = record.nextSibling?.parentNode === target ? record.nextSibling : null;
    for (const node of record.removedNodes) target.insertBefore(node, next);
  }
}
