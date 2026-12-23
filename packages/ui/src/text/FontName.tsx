import type { FontFamily } from "@animaquill/core";
import type { CatalogFont } from "@animaquill/fonts";
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { useWorkbench } from "../app/context.ts";
import { nameFaces } from "./name-faces.ts";
import styles from "./FontName.module.css";

interface FontNameProps {
  readonly label: string;
  /** The file it is, where it does not come with the editor. */
  readonly hash?: string | undefined;
  readonly builtIn?: CatalogFont | undefined;
}

export const fontNameOf = ({ family, files, builtIn }: FontFamily): FontNameProps => ({
  label: builtIn?.label ?? family,
  hash: files[0]?.hash,
  builtIn,
});

/**
 * What a font is called, written in the font itself: a picture of it for those of the editor, whose
 * files need not be here for that, and the file for those people brought in.
 */
export function FontName({ label, hash, builtIn }: FontNameProps) {
  const { media } = useWorkbench();
  const family = useSyncExternalStore(nameFaces.subscribe, () => nameFaces.nameOf(hash));
  useEffect(() => {
    if (!builtIn) nameFaces.ask(hash, (file) => media.fileOf(file));
  }, [builtIn, hash, media]);
  const url =
    builtIn && `${import.meta.env.BASE_URL}fonts/${builtIn.file.replace(/\.\w+$/, ".svg")}`;
  // A mask that does not come hides what it is on: offline, the name shows in the editor's font.
  const [missing, setMissing] = useState<string>();
  useEffect(() => {
    if (url === undefined) return;
    const picture = new Image();
    picture.addEventListener("error", () => setMissing(url), { once: true });
    picture.src = url;
  }, [url]);
  if (url === undefined || missing === url) {
    return (
      <span className={styles.name} style={family === undefined ? {} : { fontFamily: family }}>
        {label}
      </span>
    );
  }
  return (
    <span className={styles.name}>
      <span className={styles.drawn} style={{ "--drawn": `url("${url}")` } as CSSProperties} />
      <span className={styles.said}>{label}</span>
    </span>
  );
}
