import type { TextStyleName } from "@animaquill/core";
import { Brush, Plus } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Tip } from "../parts/Tip.tsx";
import { mediaDrag } from "../timeline/media-drag.ts";
import { SamplePicture } from "./SamplePicture.tsx";
import type { Sample } from "./samples.ts";
import { moveInGrid } from "./style-grid.ts";
import { startTextDrag } from "./text-drag.ts";
import styles from "./StyleGrid.module.css";

interface TileGridProps<T extends string> {
  readonly label: string;
  readonly items: readonly T[];
  readonly nameOf: (item: T) => string;
  readonly sampleOf: (item: T) => Sample;
  /** The one that what is selected has. */
  readonly current?: T | undefined;
  readonly onChoose: (item: T) => void;
  /** Small squares, as in the properties. */
  readonly small?: boolean;
  readonly disabled?: boolean;
  /** People point at one, or no longer at any. */
  readonly onPoint?: ((item: T | undefined) => void) | undefined;
  /** More on a tile, over its picture. */
  readonly renderOver?: (item: T) => ReactNode;
  readonly dragged?: (item: T, data: DataTransfer) => void;
  /** The tiles are about the motion, and show some of it at rest. */
  readonly halfway?: boolean;
  /** Says the name in a bubble, or below the tile, where the picture does not say it. */
  readonly named?: "bubble" | "below" | undefined;
}

/**
 * Tiles of texts in different looks or on the move. One stop for Tab: the arrows go through them,
 * and Enter takes one. The one under the pointer, or that has the keyboard, plays how it comes.
 */
export function TileGrid<T extends string>({
  label,
  items,
  nameOf,
  sampleOf,
  current,
  onChoose,
  small = false,
  disabled = false,
  onPoint,
  renderOver,
  dragged,
  halfway = false,
  named,
}: TileGridProps<T>) {
  const grid = useRef<HTMLDivElement>(null);
  const [pointed, setPointed] = useState<T>();
  const [focused, setFocused] = useState<T>();
  const reachable = focused ?? current ?? items[0];
  const point = (item: T | undefined) => {
    setPointed(item);
    onPoint?.(item);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? [])];
    const index = tiles.indexOf(event.target as HTMLElement);
    if (index < 0 || event.ctrlKey || event.metaKey || event.altKey) return;
    const top = tiles[0]?.offsetTop;
    const columns = Math.max(tiles.filter((tile) => tile.offsetTop === top).length, 1);
    const next = moveInGrid(event.key, index, tiles.length, columns);
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    tiles[next]?.focus();
  };

  return (
    <div
      ref={grid}
      className={styles.grid}
      data-small={small || undefined}
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => {
        const name = nameOf(item);
        const tile = (
          <button
            type="button"
            className={styles.tile}
            data-tile={item}
            aria-label={name}
            aria-pressed={item === current}
            tabIndex={item === reachable ? 0 : -1}
            disabled={disabled}
            draggable={dragged !== undefined}
            onClick={() => onChoose(item)}
            onFocus={(event) => {
              setFocused(item);
              if (event.currentTarget.matches(":focus-visible")) point(item);
            }}
            onBlur={() => point(undefined)}
            onDragStart={(event) => {
              dragged?.(item, event.dataTransfer);
              point(undefined);
            }}
            onDragEnd={() => mediaDrag.end()}
          >
            <SamplePicture
              sample={sampleOf(item)}
              playing={item === pointed}
              halfway={halfway}
              className={styles.picture}
            />
          </button>
        );
        return (
          <div
            key={item}
            className={styles.place}
            onPointerEnter={(event) => {
              if (event.pointerType !== "touch") point(item);
            }}
            onPointerLeave={() => point(undefined)}
          >
            {named === "bubble" ? (
              <Tip name={name} usage="">
                {tile}
              </Tip>
            ) : (
              tile
            )}
            {named === "below" && (
              <span className={styles.name} aria-hidden>
                {name}
              </span>
            )}
            {renderOver?.(item)}
          </div>
        );
      })}
    </div>
  );
}

interface StyleGridProps {
  readonly label: string;
  readonly items: readonly TextStyleName[];
  readonly current?: TextStyleName | undefined;
  readonly onChoose: (style: TextStyleName) => void;
  readonly small?: boolean;
  readonly disabled?: boolean;
  readonly onPoint?: (style: TextStyleName | undefined) => void;
  /** A click gives something that is there the style, which a small brush says. */
  readonly brush?: boolean;
  /** Where a click changes what is selected: this adds a new one of the style. */
  readonly onAdd?: ((style: TextStyleName) => void) | undefined;
  readonly draggable?: boolean;
}

/** The words of a style: what it is for, which is also what a new text of it says at first. */
export function useStyleWords(): (style: TextStyleName) => string {
  const { t } = useTranslation();
  return (style) => t(`text.words.${style}`);
}

/** Tiles of styles, each with what it is for in its own look. */
export function StyleGrid({
  onAdd,
  brush = false,
  draggable = false,
  small,
  ...rest
}: StyleGridProps) {
  const { t } = useTranslation();
  const samples = useMemo(
    () =>
      new Map<TextStyleName, Sample>(
        rest.items.map((style) => [
          style,
          { text: small ? t("text.one") : t(`text.words.${style}`), style },
        ]),
      ),
    [rest.items, small, t],
  );
  return (
    <TileGrid<TextStyleName>
      {...rest}
      small={small ?? false}
      named={small ? "bubble" : undefined}
      nameOf={(style) => t(`text.styles.${style}`)}
      sampleOf={(style) => samples.get(style) as Sample}
      {...(draggable && {
        dragged: (style, data) => startTextDrag(data, style, t(`text.words.${style}`)),
      })}
      renderOver={(style) => (
        <>
          {brush && (
            <span className={styles.brush} aria-hidden>
              <Brush size={11} />
            </span>
          )}
          {onAdd && (
            <button
              type="button"
              className={styles.add}
              tabIndex={-1}
              aria-label={t("text.addStyled", { name: t(`text.styles.${style}`) })}
              title={t("text.addNew")}
              onClick={() => onAdd(style)}
            >
              <Plus size={13} />
            </button>
          )}
        </>
      )}
    />
  );
}
