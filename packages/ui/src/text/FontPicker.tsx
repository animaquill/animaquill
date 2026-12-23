import { fontFamilyOf, type FontFamily, type ProjectState } from "@animaquill/core";
import { DEFAULT_FONT, sameName } from "@animaquill/fonts";
import { ChevronDown, CloudDownload, LoaderCircle, Plus, Search } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { Bubble } from "../parts/Bubble.tsx";
import { Button } from "../parts/Button.tsx";
import { TextField } from "../parts/TextField.tsx";
import type { ControlProps } from "../properties/controls.tsx";
import { familiesOf } from "./font-families.ts";
import { matchesFont } from "./font-search.ts";
import { FontName, fontNameOf } from "./FontName.tsx";
import styles from "./FontPicker.module.css";

const NOTHING: Pick<ProjectState, "assets"> = {};

/** The font of texts: a click opens all there are. */
export function FontControl({
  row,
  label,
  readOnly,
  mixed,
  onPreview,
  onCommit,
  onCancel,
}: ControlProps) {
  const { recentFonts } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store) ?? NOTHING;
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect>();
  const name = typeof row.value === "string" ? row.value : DEFAULT_FONT.family;
  const font = fontFamilyOf(state, name);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.current}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={anchor !== undefined}
        disabled={readOnly}
        data-unknown={(!mixed && font === undefined) || undefined}
        title={
          mixed ? undefined : font ? (font.builtIn?.label ?? font.family) : t("text.font.unknown")
        }
        onClick={({ currentTarget }) => setAnchor(currentTarget.getBoundingClientRect())}
      >
        {mixed ? t("property.mixed") : font ? <FontName {...fontNameOf(font)} /> : name}
        <ChevronDown size={12} aria-hidden />
      </button>
      {anchor && (
        <FontPicker
          anchor={anchor}
          current={mixed ? undefined : font?.family}
          onPreview={(family) => (family === undefined ? onCancel() : onPreview(family))}
          onChoose={(family) => {
            recentFonts.used(family);
            onCommit(family);
          }}
          onClose={() => {
            setAnchor(undefined);
            onCancel();
          }}
        />
      )}
    </>
  );
}

interface FontPickerProps {
  readonly anchor: DOMRect;
  readonly current: string | undefined;
  /** Shows a font on the picture, or the one of before. */
  readonly onPreview: (family: string | undefined) => void;
  readonly onChoose: (family: string) => void;
  readonly onClose: () => void;
}

interface Entry {
  readonly id: string;
  readonly font: FontFamily;
}

/** A font people took whose file is not here yet, or could not be had. */
interface Coming {
  readonly id: string;
  readonly state: "coming" | "failed";
}

interface Group {
  readonly id: "recent" | "project" | "builtIn";
  readonly entries: readonly Entry[];
}

/**
 * All fonts there are, each written in itself. Typing finds them, the arrows go through them, and
 * the picture shows the one people are at, where its file is here already: nothing downloads until
 * they take it.
 */
function FontPicker({ anchor, current, onPreview, onChoose, onClose }: FontPickerProps) {
  const { recentFonts, fonts, media, session } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store) ?? NOTHING;
  const recent = useSyncExternalStore(recentFonts.subscribe, recentFonts.getSnapshot);
  // Those used last stay where they are while people try one after the other.
  const [usedLast] = useState(recent);
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const base = useId();

  const groups = useMemo((): readonly Group[] => {
    const { own, builtIn } = familiesOf(state);
    const last = usedLast.flatMap((name) => fontFamilyOf(state, name) ?? []);
    const of = (id: Group["id"], all: readonly FontFamily[]): Group => ({
      id,
      entries: all
        .filter((font) => matchesFont([...font.names, font.builtIn?.label ?? ""], typed))
        .map((font) => ({ id: `${id} ${font.family}`, font })),
    });
    const used = new Set(own.map(({ family }) => family));
    return [
      // While people search, each font is there once.
      ...(typed === "" ? [of("recent", last)] : []),
      of("project", own),
      of(
        "builtIn",
        builtIn.filter(({ family }) => !used.has(family)),
      ),
    ].filter(({ entries }) => entries.length > 0);
  }, [state, typed, usedLast]);
  const entries = useMemo(() => groups.flatMap(({ entries: all }) => all), [groups]);
  const here = entries.find(({ id }) => id === at) ?? (typed === "" ? undefined : entries[0]);

  // Whichever people are at now: a file that takes a moment to look up does not show later.
  const wanted = useRef<string>(undefined);
  const show = (entry: Entry | undefined) => {
    wanted.current = entry?.id;
    if (!entry) {
      onPreview(undefined);
      return;
    }
    const { builtIn } = entry.font;
    if (!builtIn) {
      onPreview(entry.font.family);
      return;
    }
    void fonts.has(builtIn).then((isHere) => {
      if (wanted.current === entry.id) onPreview(isHere ? entry.font.family : undefined);
    });
  };
  const goTo = (entry: Entry | undefined) => {
    setAt(entry?.id);
    show(entry);
  };

  // One at a time: the one people took last is the one the text gets.
  const [coming, setComing] = useState<Coming>();
  const last = useRef<string>(undefined);
  const take = async (entry: Entry) => {
    const { builtIn, family } = entry.font;
    last.current = entry.id;
    if (builtIn && !(await fonts.has(builtIn))) {
      setComing({ id: entry.id, state: "coming" });
      const isHere = await fonts.file(builtIn).then(
        () => true,
        () => false,
      );
      if (last.current !== entry.id) return;
      setComing(isHere ? undefined : { id: entry.id, state: "failed" });
      if (!isHere) return;
    }
    if (last.current !== entry.id) return;
    wanted.current = undefined;
    onChoose(family);
    onClose();
  };
  useEffect(
    () => () => {
      wanted.current = undefined;
      last.current = undefined;
    },
    [],
  );
  // The one the text has now is in sight at first.
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, []);
  const bringIn = async () => {
    const [asset] = await media.pickFonts();
    const family = asset && session.store?.getState().assets?.[asset]?.font?.family;
    if (family === undefined || session.store !== store) return;
    onChoose(family);
    onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      const from = here ? entries.indexOf(here) : step > 0 ? -1 : 0;
      const to = (from + step + entries.length) % entries.length;
      goTo(entries[to]);
      document.getElementById(`${base} ${to}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && here) {
      event.preventDefault();
      void take(here);
    }
  };

  return (
    <Bubble
      anchor={anchor}
      title={t("text.font.choose")}
      onClose={onClose}
      className={styles.bubble}
    >
      <TextField
        type="search"
        label={t("text.font.search")}
        placeholder={t("text.font.search")}
        icon={<Search size={13} />}
        value={typed}
        onChange={(text) => {
          setTyped(text);
          setAt(undefined);
        }}
        role="combobox"
        aria-expanded
        aria-controls={base}
        {...(here && { "aria-activedescendant": `${base} ${entries.indexOf(here)}` })}
        onKeyDown={onKeyDown}
      />
      <div
        ref={list}
        id={base}
        className={styles.list}
        role="listbox"
        aria-label={t("text.font.choose")}
        data-scroll
        onPointerLeave={() => goTo(undefined)}
      >
        {entries.length === 0 && <p className={styles.none}>{t("text.font.none")}</p>}
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={t(`text.font.${group.id}`)}>
            <p className={styles.heading} aria-hidden>
              {t(`text.font.${group.id}`)}
            </p>
            {group.entries.map((entry) => (
              <FontRow
                key={entry.id}
                id={`${base} ${entries.indexOf(entry)}`}
                entry={entry}
                isHere={entry === here}
                isCurrent={sameName(entry.font.family) === sameName(current ?? "")}
                onPoint={() => goTo(entry)}
                state={coming?.id === entry.id ? coming.state : undefined}
                onTake={() => void take(entry)}
              />
            ))}
          </div>
        ))}
      </div>
      <Button kind="bare" size="small" icon={<Plus size={13} />} onClick={() => void bringIn()}>
        {t("text.font.import")}
      </Button>
    </Bubble>
  );
}

function FontRow({
  id,
  entry: { font },
  isHere,
  isCurrent,
  state,
  onPoint,
  onTake,
}: {
  readonly id: string;
  readonly entry: Entry;
  readonly isHere: boolean;
  readonly isCurrent: boolean;
  readonly state: Coming["state"] | undefined;
  readonly onPoint: () => void;
  readonly onTake: () => void;
}) {
  const { fonts } = useWorkbench();
  const { builtIn } = font;
  const [comes, setComes] = useState(false);
  const { t } = useTranslation();
  // One that is not here yet says so: taking it takes a moment, and a network.
  useEffect(() => {
    if (!builtIn) return;
    let gone = false;
    void fonts.has(builtIn).then((isIn) => {
      if (!gone) setComes(!isIn);
    });
    return () => {
      gone = true;
    };
  }, [builtIn, fonts]);
  const label = builtIn?.label ?? font.family;
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- the search field has the keys
    <div
      id={id}
      className={styles.row}
      role="option"
      aria-label={label}
      aria-selected={isCurrent}
      data-at={isHere}
      title={label}
      onPointerMove={() => {
        if (!isHere) onPoint();
      }}
      onClick={onTake}
    >
      <FontName {...fontNameOf(font)} />
      {state === "coming" && (
        <span className={styles.note} role="status">
          <LoaderCircle size={12} className={styles.turning} aria-hidden />
          {t("text.font.coming")}
        </span>
      )}
      {state === "failed" && (
        <span className={styles.note} role="alert">
          {t(navigator.onLine ? "text.font.failed" : "text.font.offline")}
          <b>{t("text.font.again")}</b>
        </span>
      )}
      {state === undefined && comes && (
        <CloudDownload size={14} className={styles.comes} aria-hidden />
      )}
    </div>
  );
}
