import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { Example } from "../../start/examples.ts";
import { wallOf } from "../../start/wall.ts";
import { useWorkbench } from "../context.ts";
import { durationText } from "../start-view.ts";
import { useWidth } from "./useWidth.ts";
import styles from "./Examples.module.css";

/**
 * Between two pictures, how high its rows are, how wide a place is so that a name has room, and the
 * words under. Higher than the wall of the projects: most are upright, and people choose by them.
 */
const WALL = { gap: 3, row: 224, least: 176, words: 26 } as const;

const isVideo = (url: string) => /\.(mp4|webm)$/i.test(url);

function Tile({
  example,
  style,
  hasSides,
  busy,
  onOpen,
}: {
  example: Example;
  style: CSSProperties;
  /** The picture leaves room at its sides, where a blur of it goes. */
  hasSides: boolean;
  busy: boolean;
  onOpen: () => void;
}) {
  const [near, setNear] = useState(false);
  const { cover, preview, name, seconds } = example;
  // It moves only for people who do not mind that things move.
  const plays = near && preview && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <li style={style} data-example={example.id}>
      <button
        type="button"
        aria-disabled={busy || undefined}
        onClick={() => !busy && onOpen()}
        onPointerEnter={() => setNear(true)}
        onPointerLeave={() => setNear(false)}
        onFocus={() => setNear(true)}
        onBlur={() => setNear(false)}
      >
        <span className={styles.picture}>
          {hasSides && <img className={styles.sides} src={cover} alt="" draggable={false} />}
          <img src={cover} alt="" draggable={false} loading="lazy" />
          {plays &&
            (isVideo(preview) ? (
              <video src={preview} autoPlay muted loop playsInline aria-hidden="true" />
            ) : (
              <img src={preview} alt="" draggable={false} />
            ))}
        </span>
        <span className={styles.words}>
          <span className={styles.name}>{name}</span>
          {seconds !== undefined && (
            <span className={styles.number}>{durationText(seconds * 1000)}</span>
          )}
        </span>
      </button>
    </li>
  );
}

/** The examples or the templates that come with the editor, or nothing where there are none. */
export function Examples({ kind }: { kind: Example["kind"] }) {
  const workbench = useWorkbench();
  const { examples } = workbench;
  const { t } = useTranslation();
  const all = useSyncExternalStore(examples.subscribe, examples.getSnapshot);
  const [busy, setBusy] = useState(false);
  const listed = all.filter((example) => example.kind === kind);
  if (listed.length === 0) return null;
  const title = t(kind === "example" ? "start.examples" : "start.templates");
  return (
    <section className={styles.examples} aria-label={title} data-kind={kind}>
      <h2>{title}</h2>
      <Wall
        listed={listed}
        busy={busy}
        onOpen={(example) => {
          setBusy(true);
          void workbench.openExample(example).finally(() => setBusy(false));
        }}
      />
    </section>
  );
}

function Wall({
  listed,
  busy,
  onOpen,
}: {
  listed: readonly Example[];
  busy: boolean;
  onOpen: (example: Example) => void;
}) {
  const [list, width] = useWidth<HTMLUListElement>();
  const { tiles, height } = wallOf(
    listed.map(({ ratio }) => ratio),
    { width, ...WALL },
  );
  return (
    <ul ref={list} className={styles.wall} style={{ height }}>
      {listed.map((example, index) => {
        const tile = tiles[index];
        if (!tile) return null;
        return (
          <Tile
            key={example.id}
            example={example}
            busy={busy}
            onOpen={() => onOpen(example)}
            hasSides={example.ratio * tile.picture < tile.width - 1}
            style={{
              left: tile.left,
              top: tile.top,
              width: tile.width,
              height: tile.picture + WALL.words,
            }}
          />
        );
      })}
    </ul>
  );
}
