/** Where people are in the middle of something: a menu, a question, or words on their way. */
const IN_USE =
  '[role="menu"], dialog, [role="dialog"], [role="alertdialog"], input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * Whether people are using what has the keyboard. What moves the keyboard by itself, such as a
 * panel that comes in, leaves it there then: taking it would close the menu, and what is typed next
 * would go to the panel as shortcuts.
 */
export const keyboardInUse = (page: Document = document): boolean =>
  page.activeElement?.closest(IN_USE) != null;
