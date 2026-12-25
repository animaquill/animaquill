import styles from "./card.module.css";
import { isShort } from "./columns.ts";

/**
 * What a field is called, in one line. Where it is of a thing in a scene (`of`, as the text has it)
 * and there is no room for all of it, the name of the thing gives way: "“她和朋友合照…”的左右" still
 * says which of its values it is.
 */
export function FieldLabel({
  text,
  of,
}: {
  readonly text: string;
  readonly of?: string | undefined;
}) {
  const at = of === undefined ? -1 : text.indexOf(of);
  if (of === undefined || at < 0) return <span className={styles.what}>{text}</span>;
  return (
    <span className={`${styles.what} ${styles.inScene}`} data-testid="chat-field">
      <span>{text.slice(0, at)}</span>
      <span data-short={isShort(of) || undefined}>{of}</span>
      <span>{text.slice(at + of.length)}</span>
    </span>
  );
}
