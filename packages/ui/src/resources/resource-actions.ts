import {
  missingIn,
  usesOf,
  type MissingResource,
  type ProjectState,
  type ResourceUse,
} from "@animaquill/core";
import { DEFAULT_FONT, builtInFont } from "@animaquill/fonts";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { MenuItem } from "../parts/Menu.tsx";
import { useSession, useWorkbench } from "../app/context.ts";
import { soundUsesOf } from "../media/import-report.ts";
import { commandFailedText } from "../i18n/failures.ts";
import type { ResourceItem } from "./catalog.ts";
import { usedOf } from "./catalog.ts";
import { parseTags, type ProjectItem } from "./project-resources.ts";
import type { Resource } from "./resources.ts";
import { placeOfUse } from "./use-text.ts";
import { familiesOf } from "../text/font-families.ts";

const noSubscription = () => () => {};
const noProxies = () => undefined;

/** At most this many places are in the menu: the details have all of them. */
const USES_IN_MENU = 12;
/** So many places are named before something in use goes, and the rest is a number. */
const USES_IN_DIALOG = 20;

const plain = { interpolation: { escapeValue: false } } as const;

type Owned = Resource<ResourceItem> & { readonly data: { readonly kind: "project" } };

const isOwned = (resource: Resource<ResourceItem>): resource is Owned =>
  resource.data.kind === "project";

const isFontItem = (item: ProjectItem | undefined): boolean =>
  item?.kind === "asset" && item.asset.kind === "font";

/** What is missing in a state, kept for as long as the state is the same. */
const missingByState = new WeakMap<object, readonly MissingResource[]>();
function missingOf(state: ProjectState): readonly MissingResource[] {
  let known = missingByState.get(state);
  if (!known) {
    known = missingIn(state);
    missingByState.set(state, known);
  }
  return known;
}

/** Looking after resources: what their menu, their details and the keys of the panel have. */
export interface ResourceActions {
  /** What can be done to look after them. Putting them on the timeline is up to who shows them. */
  readonly menu: (
    resources: readonly Resource<ResourceItem>[],
    rename: (resource: Resource<ResourceItem>) => void,
  ) => readonly (readonly MenuItem[])[];
  readonly rename: (resource: Resource<ResourceItem>, name: string) => void;
  readonly setTags: (resource: Resource<ResourceItem>, tags: readonly string[]) => void;
  readonly setFontWeight: (resource: Resource<ResourceItem>, weight: number) => void;
  readonly remove: (resources: readonly Resource<ResourceItem>[]) => Promise<void>;
}

export function useResourceActions(): ResourceActions {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const { dialogs, notifications, library, proxies, missingFiles } = workbench;
  const missing = useSyncExternalStore(missingFiles.subscribe, missingFiles.getSnapshot);
  const proxySnapshot = useSyncExternalStore(
    proxies?.subscribe ?? noSubscription,
    proxies?.getSnapshot ?? noProxies,
  );

  const run = (...calls: readonly { readonly type: string; readonly params: object }[]) => {
    const result = store?.executeBatch(calls as never);
    if (result && !result.ok) notifications.push(commandFailedText(t, result.error));
    return result?.ok ?? false;
  };

  const update = (item: ProjectItem, changes: object, clear?: readonly string[]) => ({
    type: `${item.kind}.update`,
    params: { [item.kind]: item.id, changes, ...(clear && { clear }) },
  });

  const rename = (resource: Resource<ResourceItem>, name: string) => {
    if (!isOwned(resource)) return;
    const { item } = resource.data;
    const font = item.kind === "asset" ? item.asset.font : undefined;
    // One that people brought in is called that by texts as well, which go along.
    const renamed = font && !builtInFont(font.family) && { font: { ...font, family: name } };
    run(update(item, { name, ...renamed }));
  };

  /** How heavy a font is that does not say so itself. */
  const setFontWeight = (resource: Resource<ResourceItem>, weight: number) => {
    const item = isOwned(resource) ? resource.data.item : undefined;
    if (item?.kind !== "asset" || !item.asset.font) return;
    run(update(item, { font: { ...item.asset.font, weight: [weight, weight] } }));
  };

  const tagCall = (item: ProjectItem, tags: readonly string[]) =>
    // An asset without tags is told so; a scene or a sound has them taken away.
    item.kind === "asset" || tags.length > 0 ? update(item, { tags }) : update(item, {}, ["tags"]);

  const setTags = (resource: Resource<ResourceItem>, tags: readonly string[]) => {
    if (!isOwned(resource) || tags.join("\n") === resource.tags.join("\n")) return;
    run(tagCall(resource.data.item, tags));
  };

  /** Of one its tags as they are, to change; of several the ones to add to all of them. */
  const editTags = async (resources: readonly Owned[]) => {
    const [only, more] = resources;
    if (!only) return;
    const next = await dialogs.prompt({
      title: more
        ? t("library.tags.several", { count: resources.length })
        : t("library.tags.title", { name: only.name, ...plain }),
      value: more ? "" : only.tags.join("、"),
      hint: t(more ? "library.tags.addHint" : "library.tags.hint"),
      allowEmpty: !more,
      confirm: t("library.tags.confirm"),
    });
    if (next === undefined) return;
    const tags = parseTags(next);
    if (!more) {
      setTags(only, tags);
      return;
    }
    const calls = resources.flatMap(({ data, tags: has }) => {
      const all = [...new Set([...has, ...tags])];
      return all.length === has.length ? [] : [tagCall(data.item, all)];
    });
    if (calls.length > 0) run(...calls);
  };

  /** Which font texts get in place of those that go. */
  const askForFont = async (
    state: ProjectState,
    count: number,
    gone: ReadonlySet<string>,
    name: string | undefined,
  ): Promise<string | undefined> => {
    const { own, builtIn } = familiesOf(state);
    const stay = [
      ...own.filter(({ files }) => !files.some(({ asset }) => asset && gone.has(asset))),
      ...builtIn,
    ];
    const options = [...new Map(stay.map((font) => [font.family, font])).values()].map((font) => ({
      id: font.family,
      label: font.builtIn?.label ?? font.family,
    }));
    const usual = options.find(({ id }) => id === DEFAULT_FONT.family) ?? options[0];
    if (!usual) return undefined;
    const answer = await dialogs.form({
      title:
        name === undefined
          ? t("text.font.removeSeveral")
          : t("library.remove.title", { name, ...plain }),
      notes: [t("text.font.inUse", { count })],
      notesFirst: true,
      fields: [{ id: "to", label: t("text.font.instead"), options, value: usual.id }],
      confirm: t("text.font.replaceAndRemove"),
    });
    return answer?.["to"];
  };

  /** What nothing uses goes right away, as undo brings it back. What is in use says where first. */
  const remove = async (resources: readonly Resource<ResourceItem>[]) => {
    const state = store?.getState();
    const owned = resources.filter(isOwned);
    const [first, more] = owned;
    if (!state || !first) return;
    const uses = owned.map(({ data }) => usesOf(state, { kind: data.item.kind, id: data.item.id }));
    const isFont = (index: number) => isFontItem(owned[index]?.data.item);
    const places = uses.flatMap((some, index) => (isFont(index) ? [] : some));
    // The texts of a font stay, in another one.
    const written = uses.flatMap((some, index) => (isFont(index) ? some : []));
    let replaceWith: string | undefined;
    if (written.length > 0) {
      const gone = new Set(owned.map(({ data }) => data.item.id));
      replaceWith = await askForFont(state, written.length, gone, more ? undefined : first.name);
      if (replaceWith === undefined) return;
    }
    if (places.length > 0) {
      const count = places.length;
      const shown: readonly ResourceUse[] = places.slice(0, USES_IN_DIALOG);
      const confirmed = await dialogs.confirm({
        title: more
          ? t("library.remove.severalTitle", { count: owned.length })
          : t("library.remove.title", { name: first.name, ...plain }),
        message: t("library.remove.inUse", { count }),
        confirm: t("library.remove.confirm"),
        danger: true,
        details: [
          {
            title: t("library.remove.uses"),
            items: [
              ...shown.map((use) => ({
                label: placeOfUse(t, state, use),
                show: () => void workbench.goToUse(use),
              })),
              ...(count > shown.length
                ? [t("library.uses.more", { count: count - shown.length })]
                : []),
            ],
          },
        ],
      });
      if (!confirmed) return;
    }
    const done = run(
      ...owned.map(({ data: { item } }, index) => ({
        type: `${item.kind}.remove`,
        params: {
          [item.kind]: item.id,
          ...((uses[index]?.length ?? 0) > 0 &&
            (isFont(index) ? { replaceWith } : { withUses: true })),
        },
      })),
    );
    if (!done) return;
    library.forget();
    if (places.length === 0) {
      notifications.push(
        more
          ? t("library.remove.severalDone", { count: owned.length })
          : t("library.remove.done", { name: first.name, ...plain }),
        {
          actions: [
            {
              label: t("library.remove.undo"),
              run: () => void workbench.actions.get("edit.undo")?.run(),
            },
          ],
        },
      );
    }
  };

  const swap = async (
    name: string,
    kind: ProjectItem["kind"],
    from: string,
    assetKind?: string,
  ) => {
    const state = store?.getState();
    if (!state) return;
    const uses =
      missingOf(state).find((each) => "id" in each && each.kind === kind && each.id === from)
        ?.uses ?? usesOf(state, { kind, id: from });
    const candidates =
      kind === "asset"
        ? Object.entries(state.assets ?? {}).flatMap(([id, asset]) =>
            id !== from &&
            (assetKind === undefined
              ? ["video", "image", "audio"].includes(asset.kind)
              : asset.kind === assetKind)
              ? [{ id, label: asset.name ?? asset.path }]
              : [],
          )
        : Object.entries(kind === "scene" ? state.scenes : state.sounds).flatMap(
            ([id, manifest]) => (id === from ? [] : [{ id, label: manifest.name }]),
          );
    const [first] = candidates;
    if (!first) {
      await dialogs.confirm({
        title: t("library.swap.title", { name, ...plain }),
        message: t("library.swap.none"),
        confirm: t("dialog.close"),
        noticeOnly: true,
      });
      return;
    }
    const answer = await dialogs.form({
      title: t("library.swap.title", { name, ...plain }),
      fields: [{ id: "to", label: t("library.swap.field"), options: candidates, value: first.id }],
      notes: [t("library.swap.note", { count: uses.length })],
      confirm: t("library.swap.confirm"),
    });
    const to = answer?.["to"];
    if (to === undefined) return;
    if (kind === "asset" && state.assets?.[to]?.info?.hasAudio === false) {
      const silent = soundUsesOf(state, from);
      if (silent.length > 0 && !(await workbench.askAboutLostSounds(from, silent, false))) return;
    }
    run({ type: "source.replace", params: { kind, from, to } });
  };

  const afterFile = (done: Promise<boolean>) =>
    void done.then((changed) => changed && workbench.projectFolders?.checkAssetsSoon());

  /** Where it is used, each place a click away. */
  const usesItem = (resource: Resource<ResourceItem>): MenuItem => {
    const state = store?.getState();
    const used = usedOf(resource.data);
    const uses =
      state && resource.data.kind === "missing"
        ? resource.data.missing.uses
        : state && used
          ? usesOf(state, used)
          : [];
    return {
      id: "uses",
      label: t("library.actions.uses"),
      note:
        uses.length > 0 ? t("library.uses.count", { count: uses.length }) : t("library.uses.none"),
      disabled: uses.length === 0,
      run: () => {},
      ...(state &&
        uses.length > 0 && {
          items: [
            uses.slice(0, USES_IN_MENU).map((use, index) => ({
              id: `use-${index}`,
              label: placeOfUse(t, state, use),
              run: () => void workbench.goToUse(use),
            })),
            ...(uses.length > USES_IN_MENU
              ? [
                  [
                    {
                      id: "more-uses",
                      label: t("library.uses.more", { count: uses.length - USES_IN_MENU }),
                      run: () => workbench.inspectResource(resource.id),
                    },
                  ],
                ]
              : []),
          ],
        }),
    };
  };

  const removeItem = (resources: readonly Resource<ResourceItem>[]): MenuItem => ({
    id: "remove",
    label:
      resources.length > 1
        ? t("library.actions.removeSeveral", { count: resources.length })
        : t("library.actions.remove"),
    shortcut: "Delete",
    danger: true,
    run: () => void remove(resources),
  });

  const fileItems = (resource: Resource<ResourceItem>, item: ProjectItem): MenuItem[] => {
    if (item.kind !== "asset") return [];
    const file = missing.get(item.id);
    if (!file) {
      return [
        {
          id: "replace",
          label: t("library.actions.replace"),
          run: () => afterFile(workbench.replaceAssetFile(item.id)),
        },
      ];
    }
    const { found } = file;
    return [
      ...(found === undefined
        ? []
        : [
            {
              id: "usePlace",
              label: t("library.actions.usePlace", { path: found, ...plain }),
              run: () => afterFile(workbench.moveAssetTo(item.id, found)),
            },
          ]),
      {
        id: "refind",
        label: t("library.actions.refind"),
        run: () => afterFile(workbench.replaceAssetFile(item.id)),
      },
      {
        id: "swap",
        label: t("library.actions.swap"),
        run: () => void swap(resource.name, "asset", item.id, item.asset.kind),
      },
    ];
  };

  const proxyItems = (item: ProjectItem): MenuItem[] => {
    const hash = item.kind === "asset" ? item.asset.hash : undefined;
    const proxy = hash === undefined ? undefined : proxySnapshot?.states.get(hash);
    if (!proxies || hash === undefined || !proxy || missing.has(item.id)) return [];
    switch (proxy.kind) {
      case "ready":
      case "checking":
        return [];
      case "none":
      case "stopped":
      case "failed":
        return proxySnapshot?.elsewhere
          ? []
          : [{ id: "proxy", label: t("proxy.make"), run: () => proxies.make(hash) }];
      default:
        return [{ id: "proxy", label: t("proxy.stop"), run: () => proxies.stop(hash) }];
    }
  };

  const menu: ResourceActions["menu"] = (resources, startRename) => {
    const [resource, more] = resources;
    if (!resource) return [];
    const { data } = resource;
    const owned = resources.filter(isOwned);
    if (more) {
      if (owned.length === 0) return [];
      return [
        [
          {
            id: "tags",
            label: t("library.actions.addTags"),
            run: () => void editTags(owned),
          },
        ],
        [removeItem(owned)],
      ];
    }
    if (data.kind === "missing") {
      const { missing: gone } = data;
      const own = gone.kind === "asset" || gone.kind === "scene" || gone.kind === "sound";
      return [
        [
          ...(own
            ? [
                {
                  id: "swap",
                  label: t("library.actions.swap"),
                  run: () => void swap(resource.name, gone.kind, gone.id),
                },
              ]
            : []),
          usesItem(resource),
        ],
      ];
    }
    if (!isOwned(resource)) return [[usesItem(resource)]];
    const { item } = resource.data;
    const files = [...fileItems(resource, item), ...proxyItems(item)];
    return [
      [
        {
          id: "rename",
          label: t("library.actions.rename"),
          shortcut: "F2",
          run: () => startRename(resource),
        },
        { id: "tags", label: t("library.actions.tags"), run: () => void editTags([resource]) },
        usesItem(resource),
      ],
      ...(files.length > 0 ? [files] : []),
      [removeItem([resource])],
    ];
  };

  return { menu, rename, setTags, setFontWeight, remove };
}
