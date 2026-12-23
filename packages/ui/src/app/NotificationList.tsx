import { X } from "lucide-react";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { Notification } from "../workbench/notifications.ts";
import { liftClearOf } from "./clear-of.ts";
import { useWorkbench } from "./context.ts";
import styles from "./NotificationList.module.css";

/** What a notification is about, one by one, once people ask for it. */
function Details({ items }: { readonly items: NonNullable<Notification["details"]> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.details}>
      <button
        type="button"
        className={styles.action}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t(open ? "mediaImport.lessDetails" : "mediaImport.details")}
      </button>
      {open && (
        <ul className={styles.lines}>
          {items.map(({ name, text }, index) => (
            // Two files can have the same name.
            <li key={index}>
              <strong>{name}</strong>
              <span>{text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What of the panels messages leave free: the box of the chat, and the list of captions. */
const WORKING = '[data-panel="chat"] [data-ref-drop], [data-panel="captions"]';

/**
 * Keeps the list clear of where people write and drag things to in the corner they share, as in the
 * box of the chat, or right after an import among the captions.
 */
function useClearOfWork(shown: boolean) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = list.current;
    if (!element || !shown) return;
    const place = () => {
      const lifted = Number.parseFloat(element.style.translate.split(" ")[1] ?? "") || 0;
      const { left, right, top, bottom } = element.getBoundingClientRect();
      const working = [...document.querySelectorAll(WORKING)].filter((each) =>
        each.checkVisibility({ visibilityProperty: true }),
      );
      const boxes = working
        .map((each) => each.getBoundingClientRect())
        .toSorted((a, b) => b.bottom - a.bottom);
      const home = { left, right, top: top - lifted, bottom: bottom - lifted };
      const lift = liftClearOf(home, boxes);
      element.style.translate = lift > 0 ? `0 ${-lift}px` : "";
      return working;
    };
    const sizes = new ResizeObserver(place);
    sizes.observe(element);
    for (const each of place() ?? []) sizes.observe(each);
    window.addEventListener("resize", place);
    document.addEventListener("focusin", place);
    return () => {
      sizes.disconnect();
      window.removeEventListener("resize", place);
      document.removeEventListener("focusin", place);
    };
  });
  return list;
}

export function NotificationList() {
  const { layout, notifications } = useWorkbench();
  // Panels come and go under the list: it looks again where it can be.
  useSyncExternalStore(layout.subscribe, layout.getSnapshot);
  const { t } = useTranslation();
  const items = useSyncExternalStore(notifications.subscribe, notifications.getSnapshot);

  const list = useClearOfWork(items.length > 0);

  return (
    <div className={styles.list} data-notifications="" ref={list}>
      <div className={styles.items} role="status">
        {items.map((item) => (
          <div
            key={item.id}
            className={styles.item}
            onPointerEnter={() => notifications.hold(item.id)}
            onPointerLeave={() => notifications.release(item.id)}
            onFocus={() => notifications.hold(item.id)}
            onBlur={() => notifications.release(item.id)}
          >
            {/* What it says on top and across, the buttons in a row of their own under it. */}
            <div className={styles.message}>
              {item.message}
              {item.warning && (
                <span className={styles.warning} data-testid="notification-warning">
                  {item.warning.text}
                  {item.warning.action && (
                    <button
                      type="button"
                      className={styles.action}
                      onClick={() => {
                        notifications.dismiss(item.id);
                        item.warning?.action?.run();
                      }}
                    >
                      {item.warning.action.label}
                    </button>
                  )}
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label={t("notice.dismiss")}
              onClick={() => notifications.dismiss(item.id)}
            >
              <X size={14} />
            </button>
            {item.details && <Details items={item.details} />}
            {item.actions && item.actions.length > 0 && (
              <div className={styles.actions} data-testid="notification-actions">
                {item.actions.map(({ label, run }) => (
                  <button
                    key={label}
                    type="button"
                    className={styles.action}
                    onClick={() => {
                      notifications.dismiss(item.id);
                      run();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
