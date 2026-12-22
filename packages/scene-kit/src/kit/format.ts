import type { CountUpOptions } from "aq/kit";

const GROUPS = /\B(?=(\d{3})+(?!\d))/g;

/** How many digits a number has after its point, up to 6. */
export const digitsOf = (value: number) => {
  const [, digits = ""] = String(value).split(".");
  return Math.min(digits.length, 6);
};

export type NumberFormat = Pick<CountUpOptions, "digits" | "separator" | "prefix" | "suffix">;

export function formatNumber(
  value: number,
  { digits = 0, separator = ",", prefix = "", suffix = "" }: NumberFormat,
): string {
  const [whole = "", part] = Math.abs(value).toFixed(digits).split(".");
  const sign = value < 0 && /[1-9]/.test(`${whole}${part ?? ""}`) ? "-" : "";
  const point = part === undefined ? "" : `.${part}`;
  return `${prefix}${sign}${whole.replaceAll(GROUPS, separator)}${point}${suffix}`;
}
