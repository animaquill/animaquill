import { SERVICE_GROUPS, SERVICE_KINDS, recommendedOf, type ServiceKind } from "@animaquill/agent";
import { Search } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { ServiceAvatar } from "./aiParts.tsx";
import { RunHere } from "./setup/OwnComputer.tsx";
import styles from "./AiSettings.module.css";

/**
 * Adding a service in the settings: over the page, a search on top, then a card for each kind of
 * service, in groups that say what people choose by (in China or not, on this computer, their own),
 * each with a few words on what it is; those already added greyed. A card picked adds the service
 * at once, with the models recommended for it on, and opens it to fill in the rest (the key, the
 * address), and it goes again once people leave the services with it as it came; one that works
 * from no page alone says what does it instead. The chat has a way of its own, which keeps nothing
 * before it works: see `Setup`.
 */
export function AddServicePicker(props: {
  /** A kind asked for from elsewhere, such as the chat: added right away. */
  readonly picked: string | undefined;
  /**
   * In the page, where there is no service yet: the same, not over it, so that the settings around
   * it still search and close as ever.
   */
  readonly inline?: boolean;
  readonly onClose: () => void;
  readonly onAdded: (id: string) => void;
}) {
  const { ai } = useWorkbench();
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const adding = useRef(false);
  /** One that does not work from here, which says so in place of being added. */
  const [told, setTold] = useState<ServiceKind>();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open && !props.inline) element.showModal();
  }, [props.inline]);
  // The models of each kind, to search by.
  useEffect(() => {
    for (const kind of SERVICE_KINDS) void ai.loadKnown(kind.id);
  }, [ai]);

  const add = async (kind: ServiceKind) => {
    if (adding.current) return;
    adding.current = true;
    const existing = snapshot.services.filter((service) => service.kind === kind.id).length;
    const base = kind.custom ? t("ai.add.ownName") : kind.name;
    const name = existing > 0 ? `${base} ${existing + 1}` : base;
    const enabled = kind.custom ? [] : recommendedOf(kind, await ai.loadKnown(kind.id));
    const id = ai.add(kind.id, name, { enabled, tentative: true });
    adding.current = false;
    if (id === undefined) return;
    dialog.current?.close();
    props.onAdded(id);
  };

  // Asked for by its kind, as the chat does: no need to pick it again.
  const asked = props.picked;
  useEffect(() => {
    const kind = SERVICE_KINDS.find((each) => each.id === asked);
    if (kind) void add(kind);
    // Once, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    dialog.current?.close();
    props.onClose();
  };

  const needle = query.trim().toLowerCase();
  const matches = (kind: ServiceKind) =>
    !needle ||
    kind.name.toLowerCase().includes(needle) ||
    kind.id.includes(needle) ||
    t(`ai.about.${kind.id}` as "ai.about.deepseek")
      .toLowerCase()
      .includes(needle) ||
    (snapshot.known.get(kind.id) ?? []).some(
      (model) =>
        model.id.toLowerCase().includes(needle) ||
        (model.name ?? "").toLowerCase().includes(needle),
    );
  const found = SERVICE_KINDS.filter(matches);
  const away = (kind: ServiceKind) => ai.isBlocked({ kind: kind.id, baseUrl: kind.baseUrl });
  const groups = [
    ...SERVICE_GROUPS.map((group) => ({
      group,
      kinds: found.filter((kind) => kind.group === group && !away(kind)),
    })),
    { group: "away" as const, kinds: found.filter(away) },
  ].filter(({ kinds }) => kinds.length > 0);

  const body = (
    <>
      <label className={styles.pickerSearch}>
        <Search size={14} aria-hidden />
        <input
          type="search"
          aria-label={t("ai.add.search")}
          placeholder={t("ai.add.search")}
          value={query}
          autoFocus={!props.inline}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className={styles.pickerBody}>
        {groups.map(({ group, kinds }) => (
          <section key={group} aria-label={t(`ai.group.${group}`)}>
            <h3 className={styles.kicker}>{t(`ai.group.${group}`)}</h3>
            <div className={styles.cards}>
              {kinds.map((kind) => {
                // One of a kind is enough, but for servers of one's own.
                const added =
                  !kind.custom && snapshot.services.some((service) => service.kind === kind.id);
                return (
                  <button
                    key={kind.id}
                    type="button"
                    className={styles.card}
                    data-testid="ai-kind"
                    data-kind={kind.id}
                    disabled={added}
                    aria-expanded={group === "away" ? told === kind : undefined}
                    onClick={() => (group === "away" ? setTold(kind) : void add(kind))}
                  >
                    <span className={styles.cardText}>
                      <span>{kind.name}</span>
                      <span className={styles.cardSub}>
                        {added
                          ? t("ai.add.added")
                          : t(`ai.about.${kind.id}` as "ai.about.deepseek")}
                      </span>
                    </span>
                    <ServiceAvatar kind={kind.id} name={kind.name} large />
                  </button>
                );
              })}
            </div>
            {group === "away" && told && kinds.includes(told) && (
              <div className={styles.awayNote} role="status" data-testid="ai-away">
                <span>{t("ai.setup.away", { service: told.name })}</span>
                <RunHere />
              </div>
            )}
          </section>
        ))}
        {groups.length === 0 && <p className={styles.muted}>{t("ai.add.none")}</p>}
      </div>
    </>
  );
  if (props.inline)
    return (
      <div className={styles.pickerInline} data-testid="ai-add" aria-label={t("ai.addService")}>
        {body}
      </div>
    );
  return (
    <dialog
      ref={dialog}
      className={styles.picker}
      data-testid="ai-add"
      aria-label={t("ai.addService")}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        // A click on the dim around it.
        if (event.target === dialog.current) close();
      }}
    >
      {body}
    </dialog>
  );
}
