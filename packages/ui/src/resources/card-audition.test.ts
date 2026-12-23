import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditionTarget } from "../audition/plan.ts";
import type { AuditionPlayer } from "../audition/player.ts";
import { CardAuditions, REST_MS, projectCards } from "./card-audition.ts";
import type { ResourceItem } from "./catalog.ts";
import type { Resource } from "./resources.ts";

const resource = (kind: "scene" | "asset", id: string, asset?: string) =>
  ({
    id: `${kind}:${id}`,
    data: { kind: "project", item: { kind, id, asset: { kind: asset } } },
  }) as unknown as Resource<ResourceItem>;
const song = resource("asset", "song", "audio");
const other = resource("asset", "other", "audio");
const picture = resource("asset", "picture", "image");
const scene = resource("scene", "scene");

describe("playing the cards of the assets tab", () => {
  const play = vi.fn<(id: string, aside: boolean) => void>();
  const dispose = vi.fn<(id: string) => void>();
  let cards: CardAuditions;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    const open = ({ id }: AuditionTarget) => {
      let playing = false;
      return {
        play: (aside = false) => {
          playing = true;
          play(id, aside);
        },
        pause: () => (playing = false),
        dispose: () => dispose(id),
        getSnapshot: () => ({ playing, waiting: false, failed: false }),
      } as unknown as AuditionPlayer;
    };
    cards = new CardAuditions(projectCards({ open } as never));
  });
  afterEach(() => vi.useRealTimers());

  it("is of one at a time, and of nothing for what does not play", () => {
    cards.toggle(song, "keys");
    expect(cards.getSnapshot()).toMatchObject({ resource: song.id, by: "keys" });
    // A picture has nothing to listen to: what plays goes on.
    cards.toggle(picture, "keys");
    expect(play).toHaveBeenCalledOnce();
    expect(cards.getSnapshot()?.resource).toBe(song.id);
    cards.toggle(other, "keys");
    expect(dispose).toHaveBeenCalledWith("song");
    cards.toggle(other, "keys");
    expect(cards.getSnapshot()).toBeUndefined();
  });

  it("moves a scene aside once the pointer rests on it, and people playing it do so for real", () => {
    cards.hover(scene);
    vi.advanceTimersByTime(REST_MS - 1);
    expect(play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(play).toHaveBeenLastCalledWith("scene", true);
    cards.toggle(scene, "pointer");
    cards.toggle(scene, "pointer");
    expect(play).toHaveBeenLastCalledWith("scene", false);
    cards.hover(undefined);
    expect(cards.getSnapshot()).toBeUndefined();
  });

  it("lets what the keys play go on as the pointer passes", () => {
    cards.toggle(song, "keys");
    cards.hover(scene);
    vi.advanceTimersByTime(REST_MS * 2);
    cards.hover(undefined);
    expect(cards.getSnapshot()?.resource).toBe(song.id);
  });

  it("stops with the card it plays on, and with no other", () => {
    cards.toggle(song, "keys");
    const before = cards.playerOf(song.id) as AuditionPlayer;
    cards.toggle(other, "keys");
    // The card before goes only now: what plays is not its any more.
    cards.left(before);
    expect(cards.getSnapshot()?.resource).toBe(other.id);
    cards.left(cards.playerOf(other.id) as AuditionPlayer);
    expect(cards.getSnapshot()).toBeUndefined();
    expect(dispose).toHaveBeenLastCalledWith("other");
  });
});
