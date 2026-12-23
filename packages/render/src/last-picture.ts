import type { RenderJoin, RenderLayer } from "@animaquill/core";
import { rangeOf } from "@animaquill/core/view";

/** Two clips meet at a cut when this little is between them, in seconds: less than any frame. */
const AT_A_CUT = 0.001;

/** What the last picture had on it, and where the playhead had jumped to by then. */
interface Shown {
  readonly layers: ReadonlyMap<string, RenderLayer>;
  readonly jumps: number;
}

/**
 * Decides when playing keeps the last picture up: a scene comes up that has none to show yet, as on
 * a slow computer, and without it people would look at an empty picture for a while. Only while time
 * goes on by itself: somebody who moves the playhead sees what is there, as ever.
 */
export class LastPicture {
  #shown: Shown | undefined;

  painted(showing: readonly RenderLayer[], jumps: number): void {
    this.#shown = { layers: new Map(showing.map((layer) => [layer.id, layer])), jumps };
  }

  /**
   * Whether the picture stays as it is for now. `opening` has the ids of the scenes that are on
   * their way to their first picture. One that comes over something that goes on, as a title over a
   * video, does not stop that: it comes when it can.
   */
  stays(
    showing: readonly RenderLayer[],
    joins: readonly Pick<RenderJoin, "from" | "to">[],
    opening: ReadonlySet<string>,
    jumps: number,
  ): boolean {
    const shown = this.#shown;
    if (!shown || shown.jumps !== jumps) return false;
    return showing.some((layer, index) => {
      if (!opening.has(layer.id) || shown.layers.has(layer.id)) return false;
      const before = joins.find(({ to }) => to === layer.id)?.from;
      const under = showing
        .slice(0, index)
        .filter(
          ({ id, source }) => id !== before && shown.layers.has(id) && isPicture(source.kind),
        );
      if (under.some(({ source }) => source.kind === "video")) return false;
      return under.length === 0 || before !== undefined || this.#takesOver(layer, showing);
    });
  }

  /** Whether it starts right where a clip that was on the picture ended. */
  #takesOver(layer: RenderLayer, showing: readonly RenderLayer[]): boolean {
    const { start } = rangeOf(layer);
    const still = new Set(showing.map(({ id }) => id));
    return [...(this.#shown?.layers.values() ?? [])].some(
      (gone) =>
        !still.has(gone.id) &&
        gone.source.kind !== "text" &&
        Math.abs(rangeOf(gone).end - start) < AT_A_CUT,
    );
  }
}

/** What fills a picture with something to look at: a color or a text leaves it as good as empty. */
const isPicture = (kind: RenderLayer["source"]["kind"]) => kind !== "color" && kind !== "text";
