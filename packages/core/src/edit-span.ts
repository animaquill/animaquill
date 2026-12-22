const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

/**
 * What changes when `current` becomes `next`, as little as possible: what stays at the start and at
 * the end, by their lengths, and what goes in between, which is cut and written anew. A character
 * made of two code units stays whole.
 */
export function editSpan(
  current: string,
  next: string,
): { readonly start: number; readonly end: number } {
  const shortest = Math.min(current.length, next.length);
  let start = 0;
  while (start < shortest && current[start] === next[start]) start++;
  if (start > 0 && isHighSurrogate(current.charCodeAt(start - 1))) start--;
  let end = 0;
  while (
    end < shortest - start &&
    current[current.length - 1 - end] === next[next.length - 1 - end]
  ) {
    end++;
  }
  if (end > 0 && isHighSurrogate(next.charCodeAt(next.length - end - 1))) end--;
  return { start, end };
}
