/** The message that ends the waiting for more. */
const OVER = "完";

/**
 * The messages in a file, with a line of `---` between two. In a file that is still `growing` the
 * last one counts only once it ends in a new line: it can still be on its way in.
 */
export function messagesIn(
  text: string,
  growing = false,
): {
  readonly messages: readonly string[];
  readonly over: boolean;
} {
  const all = text
    .replaceAll("\r\n", "\n")
    .split(/^---$/m)
    .map((message) => message.trim());
  if (growing && !text.endsWith("\n")) all.pop();
  const said = all.filter((message) => message !== "");
  const end = said.indexOf(OVER);
  return end < 0 ? { messages: said, over: false } : { messages: said.slice(0, end), over: true };
}
