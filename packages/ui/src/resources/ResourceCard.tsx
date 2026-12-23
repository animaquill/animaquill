import { Star } from "lucide-react";
import { memo, type ComponentType, type DragEvent, type MouseEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AiObjectDot } from "../app/AiDot.tsx";
import type { ClipKind } from "../parts/Chip.tsx";
import { RenameField } from "./RenameField.tsx";
import type { Notice, ResourceBrowserProps, ResourceIconProps } from "./ResourceBrowser.tsx";
import type { Resource } from "./resources.ts";
import styles from "./ResourceBrowser.module.css";

/** What people do with a card, by its key in the list. The same functions for every card, always. */
export interface CardHandlers<T> {
  focus(key: string, resource: Resource<T>): void;
  enter(key: string, resource: Resource<T>): void;
  leave(key: string): void;
  click(key: string, resource: Resource<T>, event: MouseEvent<HTMLElement>): void;
  press(event: MouseEvent<HTMLElement>): void;
  contextMenu(key: string, resource: Resource<T>, event: MouseEvent<HTMLElement>): void;
  dragStart(key: string, resource: Resource<T>, event: DragEvent<HTMLElement>): void;
  dragEnd(resource: Resource<T>, event: DragEvent<HTMLElement>): void;
  /** Marks it as one that people like, or takes the mark away. */
  favorite(resource: Resource<T>, favorite: boolean): void;
  renamed(resource: Resource<T>, name: string | undefined): void;
}

export interface ResourceCardProps<T> {
  readonly entry: string;
  readonly resource: Resource<T>;
  /** Tab goes to it: the only one of the list. */
  readonly active: boolean;
  readonly selected: boolean;
  readonly current: boolean;
  /** The pointer is on it. */
  readonly under: boolean;
  /** Something else points at it, see `ResourceBrowserProps.pointed`. */
  readonly pointed: boolean;
  /** Why it cannot be used here, and under which id screen readers find that. */
  readonly why?: string | undefined;
  readonly whyId: string;
  readonly draggable: boolean;
  readonly renaming: boolean;
  readonly kind?: ClipKind | undefined;
  readonly about?: string | undefined;
  /** Whether people marked it. Undefined where they cannot. */
  readonly favorite?: boolean | undefined;
  /** What a click on it just did. */
  readonly notice?: Notice | undefined;
  readonly Icon: ComponentType<ResourceIconProps<T>>;
  readonly Tools?: ComponentType<{ readonly resource: Resource<T> }> | undefined;
  /** What of the project it is, see `ResourceBrowserProps.markOf`. */
  readonly markOf?: ResourceBrowserProps<T>["markOf"];
  readonly on: CardHandlers<T>;
}

/** Marks what people like. Its menu has the same, for the keyboard. */
function FavoriteStar({
  favorite,
  onChange,
}: {
  readonly favorite: boolean;
  readonly onChange: (favorite: boolean) => void;
}) {
  const { t } = useTranslation();
  const mark = t(favorite ? "resources.unfavorite" : "resources.favorite");
  return (
    <button
      type="button"
      tabIndex={-1}
      className={styles.star}
      aria-pressed={favorite}
      aria-label={mark}
      title={mark}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!favorite);
      }}
    >
      <Star size={13} aria-hidden />
    </button>
  );
}

function Card<T>(props: ResourceCardProps<T>): ReactNode {
  const { entry, resource, active, selected, why, notice, favorite, Icon, Tools, on } = props;
  const thing = props.markOf?.(resource);
  return (
    <div
      role="option"
      tabIndex={active ? 0 : -1}
      aria-label={resource.name}
      aria-selected={selected}
      aria-disabled={why === undefined ? undefined : true}
      aria-current={props.current ? true : undefined}
      aria-describedby={why === undefined ? undefined : props.whyId}
      className={styles.item}
      data-shake={notice?.failed ? "" : undefined}
      data-resource={resource.id}
      data-pointed={props.pointed ? "" : undefined}
      title={why === undefined ? resource.name : `${resource.name}：${why}`}
      draggable={props.draggable}
      onFocus={() => on.focus(entry, resource)}
      onPointerEnter={() => on.enter(entry, resource)}
      onPointerLeave={() => on.leave(entry)}
      onClick={(event) => on.click(entry, resource, event)}
      onMouseDown={on.press}
      onContextMenu={(event) => on.contextMenu(entry, resource, event)}
      onDragStart={(event) => on.dragStart(entry, resource, event)}
      onDragEnd={(event) => on.dragEnd(resource, event)}
    >
      <div className={styles.picture}>
        <Icon resource={resource} playing={props.under} focused={active} />
        {Tools && (
          <div className={styles.over}>
            <Tools resource={resource} />
          </div>
        )}
        {favorite !== undefined && (
          <FavoriteStar favorite={favorite} onChange={(marked) => on.favorite(resource, marked)} />
        )}
      </div>
      <div className={styles.words}>
        {props.renaming ? (
          <RenameField
            name={resource.name}
            className={styles.rename}
            onDone={(name) => on.renamed(resource, name)}
          />
        ) : (
          <span className={styles.name} data-kind={props.kind}>
            {thing && <AiObjectDot of={thing} inText />}
            {resource.name}
          </span>
        )}
        {props.about !== undefined && <span className={styles.about}>{props.about}</span>}
      </div>
      {notice?.badge !== undefined && (
        <span key={notice.at} className={styles.badge} aria-hidden>
          {notice.badge}
        </span>
      )}
      {why !== undefined && (
        <span id={props.whyId} className={styles.hidden}>
          {why}
        </span>
      )}
    </div>
  );
}

/**
 * One resource of a list. A project has hundreds of them, and the pointer goes over many on its
 * way: it only renders again when something about this one changes, so everything it is given has
 * to stay the same while that does not.
 */
export const ResourceCard = memo(Card) as typeof Card;
