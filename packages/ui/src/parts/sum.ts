/**
 * What a sum comes to, as `100/3` or `(1920 - 80) / 2`, or undefined when it is none: numbers, the
 * four signs and brackets, and nothing else.
 */
export function sumOf(text: string): number | undefined {
  const parts =
    text
      .normalize("NFKC")
      .replaceAll("−", "-")
      .replaceAll("×", "*")
      .replaceAll("÷", "/")
      .match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[-+*/()]|\S/giu) ?? [];
  let at = 0;
  const one = (): number => {
    const part = parts[at];
    at += 1;
    if (part === "-") return -one();
    if (part === "+") return one();
    if (part !== "(") return part === undefined ? Number.NaN : Number(part);
    const inside = sum();
    if (parts[at] !== ")") return Number.NaN;
    at += 1;
    return inside;
  };
  const product = (): number => {
    let value = one();
    while (parts[at] === "*" || parts[at] === "/") {
      at += 1;
      value = parts[at - 1] === "*" ? value * one() : value / one();
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (parts[at] === "+" || parts[at] === "-") {
      at += 1;
      value = parts[at - 1] === "+" ? value + product() : value - product();
    }
    return value;
  };
  const value = sum();
  return at === parts.length && Number.isFinite(value) ? value : undefined;
}
