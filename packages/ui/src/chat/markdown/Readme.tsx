import { lazyPart } from "../../app/lazy-part.tsx";
import styles from "./Markdown.module.css";
import type { ReadmeProps } from "./ReadmeBody.tsx";

/** The library that reads Markdown, loaded the first time a README shows, not with the page. */
const Body = lazyPart(() => import("./ReadmeBody.tsx"), {
  waiting: ({ text }) => <div className={styles.plain}>{text}</div>,
});

/** The README of a model pack, as Markdown: as plain text until the library is there. */
export function Readme(props: ReadmeProps) {
  return <Body {...props} />;
}
