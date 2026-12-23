/** The themes of `kit.css` as a control shows them: what is behind, the words, and what stands out. */
export interface KitTheme {
  readonly id: string;
  readonly bg: string;
  readonly fg: string;
  readonly accent: string;
}

export const THEMES: readonly KitTheme[] = [
  { id: "ink", bg: "#0b1020", fg: "#f6f3ec", accent: "#ffb454" },
  { id: "paper", bg: "#f7f2e8", fg: "#211c16", accent: "#c2370f" },
  { id: "mono", bg: "#ffffff", fg: "#0c0c0c", accent: "#0c0c0c" },
  { id: "mint", bg: "#eaf8f0", fg: "#0d3328", accent: "#00805a" },
  { id: "candy", bg: "#fff0f5", fg: "#3a1246", accent: "#d01765" },
  { id: "blueprint", bg: "#0d3a72", fg: "#f1f7ff", accent: "#ffd84d" },
];
