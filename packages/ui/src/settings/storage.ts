import { readEntry } from "@animaquill/agent";
import type { ChatImageStore, ChatStore } from "@animaquill/host";

/** How many conversations this browser keeps, of how many projects, and how much they take. */
export interface ChatsUsage {
  readonly count: number;
  readonly projects: number;
  readonly bytes: number;
  /** The pictures of conversations and drafts kept here. */
  readonly images: { readonly count: number; readonly bytes: number };
}

/** What reading and clearing the conversations needs of the workbench. */
export interface ChatsPlace {
  readonly chatStore: ChatStore | undefined;
  readonly chatImages?: ChatImageStore | undefined;
  readonly chat: {
    readonly projectKey: string | undefined;
    readonly running: boolean;
    newConversation(): void;
    reloadList(): Promise<void>;
    /** The pictures of the drafts this window has open, which stay. */
    readonly attachments?: { draftImages(): ReadonlySet<string> };
  };
}

export async function usageOfChats(place: ChatsPlace): Promise<ChatsUsage> {
  const store = place.chatStore;
  if (!store?.usage) throw new Error("This browser cannot say what its conversations take");
  const usage = await store.usage();
  const kept = (await place.chatImages?.keys().catch(() => [])) ?? [];
  return {
    count: usage.reduce((sum, each) => sum + each.count, 0),
    projects: usage.length,
    bytes: usage.reduce((sum, each) => sum + each.bytes, 0),
    images: { count: kept.length, bytes: kept.reduce((sum, each) => sum + each.bytes, 0) },
  };
}

/**
 * Takes away the pictures that no conversation kept here has, nor a draft this window has open.
 * A draft of another window can lose its pictures, which it then says when it is sent.
 */
export async function clearUnusedImages(place: ChatsPlace): Promise<number> {
  const store = place.chatStore;
  const images = place.chatImages;
  if (!store?.usage || !images) return 0;
  const used = new Set(place.chat.attachments?.draftImages() ?? []);
  for (const { project } of await store.usage()) {
    for (const { id } of await store.list(project)) {
      const chat = await store.load(project, id);
      for (const value of chat?.entries ?? []) {
        const entry = readEntry(value);
        // What people attached, and what tools gave, such as the frames AI looked at.
        if (entry?.role === "user" || entry?.role === "tool")
          for (const image of entry.images ?? []) used.add(image.image);
        // An entry this editor cannot read may have pictures too, which stay.
        if (!entry) for (const image of picturesIn(value)) used.add(image);
      }
    }
  }
  const gone = (await images.keys()).map(({ image }) => image).filter((image) => !used.has(image));
  await images.delete(gone);
  return gone.length;
}

/**
 * Takes away the conversations of every project. Those of the project whose conversation is running
 * in this window stay, and are counted as `kept`; the window's chat starts a new conversation where
 * its project's went.
 */
export async function clearChats(
  place: ChatsPlace,
): Promise<{ readonly cleared: number; readonly kept: number }> {
  const store = place.chatStore;
  if (!store?.usage) return { cleared: 0, kept: 0 };
  let cleared = 0;
  let kept = 0;
  const here = place.chat.projectKey;
  for (const each of await store.usage()) {
    if (each.project === here && place.chat.running) {
      kept += each.count;
      continue;
    }
    await store.forget(each.project);
    cleared += each.count;
    if (each.project === here) {
      place.chat.newConversation();
      await place.chat.reloadList();
    }
  }
  // Their pictures go with them, unless something else still has them.
  await clearUnusedImages(place);
  return { cleared, kept };
}

/** The pictures an entry names, by what kept pictures are named by, whatever kind it is of. */
function picturesIn(value: unknown): string[] {
  const images = (value as { readonly images?: unknown } | null)?.images;
  if (!Array.isArray(images)) return [];
  return images.flatMap((image: { readonly image?: unknown } | null) =>
    typeof image?.image === "string" ? [image.image] : [],
  );
}
