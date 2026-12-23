import { useLayoutEffect, useRef, useState } from "react";

// oxlint-disable-next-line typescript/no-explicit-any -- each keeps the arguments it has
type Handlers = { readonly [name: string]: (...args: any[]) => unknown };

/**
 * Functions for what happens later, such as a click: the same ones every time, each doing what the
 * last one given under its name does. What they are handed to need not render again for them.
 */
export function useStable<H>(handlers: H & { [K in keyof H]: Handlers[string] }): H {
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });
  const [stable] = useState(
    () =>
      Object.fromEntries(
        Object.keys(handlers).map((name) => [
          name,
          (...args: unknown[]) => (latest.current as Handlers)[name]?.(...args),
        ]),
      ) as H,
  );
  return stable;
}
