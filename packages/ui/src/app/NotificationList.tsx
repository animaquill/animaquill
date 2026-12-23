import { X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { Notification } from "../workbench/notifications.ts";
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

export function NotificationList() {
  const { notifications } = useWorkbench();
  const { t } = useTranslation();
  const items = useSyncExternalStore(notifications.subscribe, notifications.getSnapshot);

  return (
    <div className={styles.list} data-notifications="">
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
