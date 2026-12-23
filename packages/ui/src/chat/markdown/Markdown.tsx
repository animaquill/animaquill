import { lazyPart } from "../../app/lazy-part.tsx";
import styles from "./Markdown.module.css";
import type { MarkdownProps } from "./MarkdownBody.tsx";

/** The library that reads Markdown, loaded the first time an answer shows, not with the page. */
const Body = lazyPart(() => import("./MarkdownBody.tsx"), {
  waiting: ({ text }) => <div className={styles.plain}>{text}</div>,
});

/** What AI wrote, as Markdown: as plain text until the library is there. See `MarkdownBody`. */
export function Markdown(props: MarkdownProps) {
  return <Body {...props} />;
}
