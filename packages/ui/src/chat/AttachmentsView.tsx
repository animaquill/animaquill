import { ImageOff, Loader2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import type { Attachment } from "./attachments.ts";
import styles from "./ChatPanel.module.css";
import { bytesText } from "./shots.ts";

/** The address a picture kept here shows at, once it is read. */
export function usePictureUrl(image: string | undefined): string | undefined {
  return usePicture(image).url;
}

/** A picture kept here: its address once it is read, and whether it is still being read. */
export function usePicture(image: string | undefined): {
  readonly url: string | undefined;
  readonly reading: boolean;
} {
  const { chat } = useWorkbench();
  const [found, setFound] = useState<{ image: string; url: string | undefined } | undefined>();
  useEffect(() => {
    if (image === undefined) return;
    let live = true;
    void chat.attachments.holdUrl(image).then((url) => {
      if (live) setFound({ image, url });
    });
    // Taken away, sent, another conversation, or the chat closed: the address goes.
    return () => {
      live = false;
      chat.attachments.releaseUrl(image);
    };
  }, [chat, image]);
  const now = found !== undefined && found.image === image;
  return { url: now ? found.url : undefined, reading: image !== undefined && !now };
}

/**
 * The pictures that go with the next message, at the top of the input box: each small, with what
 * it is, its size and how much it takes on pointing at it; ✕ takes it out, a click shows it large.
 * A frame being made turns and can be cancelled. Where the model takes no pictures, each has a
 * yellow frame; what to do about it is at the end of the row (`end`).
 */
export function Attachments(props: {
  readonly project: string;
  readonly chat: string;
  readonly items: readonly Attachment[];
  /** The name of the model of the conversation, where it takes no pictures. */
  readonly blind: string | undefined;
  /** At the end of the row: what says why pictures cannot go, where they cannot. */
  readonly end?: ReactNode;
}) {
  const { chat } = useWorkbench();
  const [large, setLarge] = useState<{ url: string; label: string } | undefined>();
  return (
    <div className={styles.pictures} data-testid="chat-pictures">
      {props.items.map((item) => (
        <Picture
          key={item.id}
          item={item}
          blind={props.blind}
          onRemove={() => chat.attachments.remove(props.project, props.chat, item.id)}
          onOpen={(url, label) => setLarge({ url, label })}
        />
      ))}
      {props.end}
      {large && <LargePicture {...large} onClose={() => setLarge(undefined)} />}
    </div>
  );
}

function Picture(props: {
  readonly item: Attachment;
  readonly blind: string | undefined;
  readonly onRemove: () => void;
  readonly onOpen: (url: string, label: string) => void;
}) {
  const { t } = useTranslation();
  const { item } = props;
  const ref = item.state === "ready" ? item.picture.ref : undefined;
  const url = usePictureUrl(ref?.image);
  const label = item.state === "ready" ? item.picture.label : item.label;
  const info = ref
    ? t("chat.pictures.info", {
        label,
        width: ref.width,
        height: ref.height,
        size: bytesText(ref.bytes),
        interpolation: { escapeValue: false },
      })
    : item.state === "working"
      ? t(item.saving ? "chat.pictures.saving" : "chat.pictures.working")
      : item.state === "failed" && item.why !== "render"
        ? t(`chat.pictures.${item.why}`, { label, interpolation: { escapeValue: false } })
        : t("chat.pictures.failed");
  const said =
    props.blind !== undefined && item.state === "ready"
      ? t("chat.pictures.noVision", {
          model: props.blind,
          interpolation: { escapeValue: false },
        })
      : info;
  return (
    <figure
      className={styles.picture}
      data-testid="chat-picture"
      data-state={item.state}
      data-blind={props.blind !== undefined && item.state === "ready" ? "" : undefined}
    >
      <button
        type="button"
        className={styles.pictureThumb}
        aria-label={t("chat.pictures.view")}
        title={said === info ? info : `${info}\n${said}`}
        disabled={!url}
        onClick={() => url && props.onOpen(url, label)}
      >
        {url ? (
          <img src={url} alt={label} />
        ) : item.state === "working" ? (
          <Loader2 size={16} className={styles.spin} aria-hidden />
        ) : item.state === "failed" ? (
          <ImageOff size={16} aria-hidden />
        ) : null}
        {item.state === "ready" && item.picture.frame && (
          <span className={styles.pictureTime}>{item.picture.frame.timecode}</span>
        )}
      </button>
      <button
        type="button"
        className={styles.pictureRemove}
        aria-label={
          item.state === "working" ? t("chat.pictures.cancel") : t("chat.pictures.remove")
        }
        title={item.state === "working" ? t("chat.pictures.cancel") : t("chat.pictures.remove")}
        data-testid="chat-picture-remove"
        onClick={props.onRemove}
      >
        <X size={10} aria-hidden />
      </button>
      {/* Said on pointing at it, and to those who listen: the row stays one row of pictures. */}
      <figcaption className={styles.pictureInfo} data-testid="chat-picture-info">
        {said}
      </figcaption>
    </figure>
  );
}

/** A picture large, over the page, until a click or Esc. */
export function LargePicture(props: {
  readonly url: string;
  readonly label: string;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const { onClose } = props;
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [onClose]);
  return createPortal(
    <div
      className={styles.largePicture}
      role="dialog"
      aria-label={props.label}
      data-testid="chat-picture-large"
      onClick={onClose}
    >
      <img src={props.url} alt={props.label} />
      <button type="button" className={styles.largeClose} aria-label={t("chat.pictures.close")}>
        <X size={14} aria-hidden />
      </button>
    </div>,
    document.body,
  );
}
