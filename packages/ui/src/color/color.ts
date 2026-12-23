/**
 * Colors as projects write them, `#rrggbb` or `#rrggbbaa`, and as people pick them: a hue, how much
 * of it there is, how bright it is and how much of it shows. No DOM.
 */

export interface PickedColor {
  /** From 0 to 360. */
  readonly hue: number;
  /** The rest from 0 to 1. */
  readonly saturation: number;
  readonly brightness: number;
  readonly alpha: number;
}

const HEX = /^#?([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu;
const RGB = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/iu;

const within = (value: number, high = 1) => Math.min(Math.max(value, 0), high);

const byteOf = (value: number) => Math.round(within(value, 255)).toString(16).padStart(2, "0");

/** What shows all the way needs no alpha. */
const written = (rgb: string, alpha: number) => {
  const byte = byteOf(alpha * 255);
  return byte === "ff" ? rgb : `${rgb}${byte}`;
};

/**
 * What people type or paste for a color, as projects write it, or undefined: `#ff8800`, `f80`, with
 * two more digits for how much shows, or `rgb(255, 136, 0)`.
 */
export function parseColor(text: string): string | undefined {
  const plain = text.normalize("NFKC").trim();
  const hex = HEX.exec(plain)?.[1]?.toLowerCase();
  if (hex !== undefined) {
    const whole = hex.length < 6 ? [...hex].map((digit) => digit + digit).join("") : hex;
    return whole.length === 8 && whole.endsWith("ff") ? `#${whole.slice(0, 6)}` : `#${whole}`;
  }
  const rgb = RGB.exec(plain);
  if (!rgb) return undefined;
  const [, red, green, blue, alpha = "1"] = rgb;
  const shows = alpha.endsWith("%") ? Number(alpha.slice(0, -1)) / 100 : Number(alpha);
  const parts = [red, green, blue].map(Number);
  if (![...parts, shows].every((part) => Number.isFinite(part))) return undefined;
  return written(`#${parts.map(byteOf).join("")}`, within(shows));
}

/** A color as people pick it. A gray has no hue and black nothing at all: those are 0 then. */
export function pickedOf(color: string): PickedColor {
  const hex = parseColor(color) ?? "#000000";
  const part = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  const [red, green, blue] = [part(1), part(3), part(5)];
  const brightness = Math.max(red, green, blue);
  const reach = brightness - Math.min(red, green, blue);
  let turn = 0;
  if (reach > 0) {
    if (brightness === red) turn = (green - blue) / reach;
    else if (brightness === green) turn = (blue - red) / reach + 2;
    else turn = (red - green) / reach + 4;
  }
  return {
    hue: ((turn + 6) % 6) * 60,
    saturation: brightness === 0 ? 0 : reach / brightness,
    brightness,
    alpha: hex.length === 9 ? part(7) : 1,
  };
}

/** A picked color as projects write it. */
export function colorOf({ hue, saturation, brightness, alpha }: PickedColor): string {
  const part = (offset: number) => {
    const turn = (offset + hue / 60) % 6;
    const share = within(Math.min(turn, 4 - turn));
    return byteOf((brightness - brightness * saturation * share) * 255);
  };
  return written(`#${part(5)}${part(3)}${part(1)}`, alpha);
}
