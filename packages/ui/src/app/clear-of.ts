/** A box on the screen, as `getBoundingClientRect` gives it. */
export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const GAP = 8;

/**
 * How far the notifications, whose place in the corner is `home`, have to move up to leave where
 * people work free: none where they do not lie on it, or where there is no room above it. Above one
 * they can lie on the next, which `places` has from the bottom up.
 */
export function liftClearOf(home: Box, places: readonly Box[]): number {
  let lift = 0;
  for (const place of places) {
    lift += liftOver({ ...home, top: home.top - lift, bottom: home.bottom - lift }, place);
  }
  return lift;
}

function liftOver(home: Box, writing: Box): number {
  const apart =
    writing.right <= home.left ||
    writing.left >= home.right ||
    writing.bottom <= home.top ||
    writing.top >= home.bottom;
  if (apart) return 0;
  const lift = Math.ceil(home.bottom - writing.top + GAP);
  return home.top - lift < GAP ? 0 : lift;
}
