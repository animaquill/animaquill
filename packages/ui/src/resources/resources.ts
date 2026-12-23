import { fuzzyMatch } from "../workbench/fuzzy.ts";

/**
 * Resources, as the tabs that find and use them show them: everything that can be used again. What
 * they are and where they come from is plain data here, so that the transitions tab, the effects
 * and assets tabs list them the same way. Nothing here touches the DOM.
 */

/** Where a resource is: with the editor, or in the project. */
export interface ResourceSource {
  readonly kind: "built-in" | "project";
}

export interface Resource<T = unknown> {
  /** Unique among all resources, and the same from one session to the next: recent use goes by it. */
  readonly id: string;
  readonly source: ResourceSource;
  /**
   * Its type, which says how it is used and where it can go: one of a fixed list, such as
   * `transition.enter`.
   */
  readonly type: string;
  /** What kind of thing it does, for the smaller headings within the group of its type. */
  readonly section?: string | undefined;
  readonly name: string;
  /** Free words for finding it, from whoever made it. */
  readonly tags: readonly string[];
  /** Other words it is found by that people do not see, such as how the project writes it. */
  readonly keywords?: readonly string[];
  /** How long it plays, in seconds, where it has a length. */
  readonly length?: number;
  /** What the tab that shows it needs to use it. */
  readonly data: T;
}

/** How a list is grouped. What people marked and what they used recently always come first. */
export type Grouping = "tag" | "type" | "none";

export const GROUPINGS: readonly Grouping[] = ["type", "tag", "none"];

/** The order of the resources in each group: what came in last, or by name, length or type. */
export type Sorting = "added" | "name" | "length" | "type";

export const SORTINGS: readonly Sorting[] = ["added", "name", "length", "type"];

/** As cards with a large picture, or one under the other with more words. */
export type ListView = "grid" | "list";

/** What a group of resources is, for its heading. */
export type GroupKey =
  | { readonly kind: "favorites" }
  | { readonly kind: "recent" }
  /** Without a tag for the resources that have none. */
  | { readonly kind: "tag"; readonly tag: string | undefined }
  | { readonly kind: "type"; readonly type: string }
  /** Everything together. */
  | { readonly kind: "all" };

export interface ResourceGroup<T> {
  /** Unique among the groups of a list. */
  readonly id: string;
  readonly key: GroupKey;
  readonly items: readonly Resource<T>[];
}

/** How many recently used resources show first. */
export const RECENT_SHOWN = 6;

/** How well a resource fits what people typed, or undefined when it does not. */
function scoreOf(resource: Resource, query: string): number | undefined {
  const scores = [resource.name, ...resource.tags, ...(resource.keywords ?? [])].flatMap(
    (text, index) => {
      const match = fuzzyMatch(query, text);
      // The name counts most: people see it.
      return match ? [match.score * (index === 0 ? 1 : 0.6)] : [];
    },
  );
  return scores.length > 0 ? Math.max(...scores) : undefined;
}

export interface BrowseOptions {
  readonly query: string;
  readonly grouping: Grouping;
  /** Ids of what was used, the most recent first. */
  readonly recent: readonly string[];
  /** Ids of what people marked, in the order they did. */
  readonly favorites?: readonly string[];
  /** Types in the order they show, see `GroupKey`. Others come after them. */
  readonly types?: readonly string[];
  /** A type that what is selected is about, which comes first after what was used recently. */
  readonly firstType?: string | undefined;
  /** Without it they stay in the order they are given in. */
  readonly sorting?: Sorting | undefined;
  /** Ids of what came in, the last one first, for sorting by that. */
  readonly added?: readonly string[];
}

const byName = (a: Resource, b: Resource) =>
  a.name.localeCompare(b.name, "zh-CN", { numeric: true }) || (a.id < b.id ? -1 : 1);

/** Resources in an order people chose. What an order says nothing about goes by name, at the end. */
export function sorted<T>(
  resources: readonly Resource<T>[],
  sorting: Sorting,
  { added = [], types = [] }: Pick<BrowseOptions, "added" | "types">,
): readonly Resource<T>[] {
  const place = (list: readonly string[]) => {
    const places = new Map(list.map((key, index) => [key, index]));
    return (key: string) => places.get(key) ?? list.length;
  };
  const addedAt = place(added);
  const typeAt = place(types);
  const order: Readonly<Record<Sorting, (a: Resource, b: Resource) => number>> = {
    added: (a, b) => addedAt(a.id) - addedAt(b.id),
    name: () => 0,
    length: (a, b) => (b.length ?? -1) - (a.length ?? -1),
    type: (a, b) => typeAt(a.type) - typeAt(b.type),
  };
  return resources.toSorted((a, b) => order[sorting](a, b) || byName(a, b));
}

/** What of some resources shows as used recently, the most recent first. */
function recentOf<T>(resources: readonly Resource<T>[], recent: readonly string[]) {
  const byId = new Map(resources.map((resource) => [resource.id, resource]));
  return recent
    .flatMap((id) => {
      const resource = byId.get(id);
      return resource ? [resource] : [];
    })
    .slice(0, RECENT_SHOWN);
}

/** The ids that a list shows as used recently, in the order it shows them. */
export const recentShown = <T>(
  resources: readonly Resource<T>[],
  { query, recent }: Pick<BrowseOptions, "query" | "recent">,
): readonly string[] =>
  recentOf(query.trim() ? browseFound(resources, query.trim()) : resources, recent).map(
    ({ id }) => id,
  );

/** What fits what people typed, the best first. */
function browseFound<T>(resources: readonly Resource<T>[], typed: string): readonly Resource<T>[] {
  const scored = resources.flatMap((resource) => {
    const score = scoreOf(resource, typed);
    return score === undefined ? [] : [{ resource, score }];
  });
  return scored.toSorted((a, b) => b.score - a.score).map(({ resource }) => resource);
}

/**
 * The groups of resources that people see: what they marked, what was used recently, then by
 * their tags (one can be in several) or by their type. A query keeps those that fit, the best ones
 * first, in groups as they would be. Empty groups go.
 */
export function browse<T>(
  resources: readonly Resource<T>[],
  {
    query,
    grouping,
    recent,
    favorites = [],
    types = [],
    firstType,
    sorting,
    added = [],
  }: BrowseOptions,
): readonly ResourceGroup<T>[] {
  const typed = query.trim();
  // What fits best comes first, whatever order people chose for the whole list.
  const found = typed
    ? browseFound(resources, typed)
    : sorting
      ? sorted(resources, sorting, { added, types })
      : resources;
  const recentItems = recentOf(found, recent);
  const groups: ResourceGroup<T>[] = [];
  const marked = favorites.flatMap((id) => found.filter((resource) => resource.id === id));
  if (marked.length > 0) {
    groups.push({ id: "favorites", key: { kind: "favorites" }, items: marked });
  }
  if (recentItems.length > 0) {
    groups.push({ id: "recent", key: { kind: "recent" }, items: recentItems });
  }
  const by = new Map<string, { id: string; key: GroupKey; items: Resource<T>[] }>();
  const add = (id: string, key: GroupKey, resource: Resource<T>) => {
    const group = by.get(id) ?? { id, key, items: [] };
    by.set(id, group);
    group.items.push(resource);
  };
  for (const resource of found) {
    if (grouping === "none") {
      add("all", { kind: "all" }, resource);
    } else if (grouping === "type") {
      add(`type:${resource.type}`, { kind: "type", type: resource.type }, resource);
    } else if (resource.tags.length === 0) {
      add("tag:", { kind: "tag", tag: undefined }, resource);
    } else {
      for (const tag of new Set(resource.tags)) add(`tag:${tag}`, { kind: "tag", tag }, resource);
    }
  }
  const order = (key: GroupKey): readonly [number, string] => {
    if (key.kind === "type") {
      const index = types.indexOf(key.type);
      const placed = key.type === firstType ? -1 : index === -1 ? types.length : index;
      return [placed, key.type];
    }
    if (key.kind === "tag") return [key.tag === undefined ? 1 : 0, key.tag ?? ""];
    return [0, ""];
  };
  const rest = [...by.values()].toSorted((a, b) => {
    const [first, firstName] = order(a.key);
    const [second, secondName] = order(b.key);
    return first - second || firstName.localeCompare(secondName, "zh-CN");
  });
  return [...groups, ...rest];
}

/** Recent use, the most recent first: what was used goes to the front, and the oldest go. */
export function usedNow(recent: readonly string[], id: string, limit: number): readonly string[] {
  return [id, ...recent.filter((known) => known !== id)].slice(0, limit);
}

/**
 * Recent use in the order an open list keeps, so that what people click does not move under the
 * mouse: what was used since `before` and is not among what the list shows (`showing`) comes first,
 * the most recent first; the rest stays in the order the list had (`order`), and what it did not
 * have goes after that. The list takes the order of `after` as it is when it is opened again.
 */
export function steadyRecent(
  order: readonly string[],
  before: readonly string[],
  after: readonly string[],
  showing: ReadonlySet<string>,
): readonly string[] {
  const was = new Map(before.map((id, index) => [id, index]));
  // Used since: new, or now in front of something that was in front of it. What was dropped
  // leaves the rest in the order they were.
  const used = new Set<string>();
  let behind = Number.POSITIVE_INFINITY;
  for (let index = after.length - 1; index >= 0; index--) {
    const id = after[index] as string;
    const place = was.get(id);
    if (place === undefined || place > behind) used.add(id);
    if (place !== undefined) behind = Math.min(behind, place);
  }
  const fresh = after.filter((id) => used.has(id) && !showing.has(id));
  const placed = new Set(fresh);
  const kept = new Set(after);
  const rest = order.filter((id) => kept.has(id) && !placed.has(id));
  for (const id of rest) placed.add(id);
  return [...fresh, ...rest, ...after.filter((id) => !placed.has(id))];
}
