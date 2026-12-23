import { useEffect, useRef, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { loadLater, PartLoader, styleAgain } from "./part-loader.ts";

interface LazyPartOptions<P> {
  /** What shows until it is here, and where it does not come: nothing by default. */
  readonly waiting?: (props: P) => ReactNode;
}

export interface LazyPart<P> {
  (props: P & { readonly onMissing?: () => void }): ReactNode;
  /** Gets it before anybody wants it, for when there is no network later. */
  load(): Promise<void>;
}

/**
 * A component whose code loads when it first shows, not with the page. Use this and not `lazy` of
 * React: where the code does not come, that one breaks everything around it, which without a
 * network took the whole editor away. This one shows what `waiting` says, tells `onMissing`, and
 * tries again once there is a network, or the next time it shows.
 */
export function lazyPart<P extends object>(
  load: () => Promise<{ readonly default: ComponentType<P> }>,
  { waiting }: LazyPartOptions<P> = {},
): LazyPart<P> {
  let tried = false;
  const loader = new PartLoader(async () => {
    if (tried) await styleAgain();
    tried = true;
    return (await load()).default;
  });
  loadLater(loader.want);

  function Part({ onMissing, ...rest }: P & { readonly onMissing?: () => void }) {
    const props = rest as unknown as P;
    const state = useSyncExternalStore(loader.subscribe, loader.getSnapshot);
    const missing = useRef(onMissing);
    useEffect(() => {
      missing.current = onMissing;
    });
    useEffect(() => {
      let shows = true;
      const want = () =>
        void loader.want().then(() => {
          if (shows && loader.getSnapshot().kind === "missing") missing.current?.();
        });
      want();
      addEventListener("online", want);
      return () => {
        shows = false;
        removeEventListener("online", want);
      };
    }, []);
    if (state.kind !== "here") return waiting?.(props);
    const { part: Loaded } = state;
    return <Loaded {...props} />;
  }
  Part.load = loader.want;
  return Part;
}
