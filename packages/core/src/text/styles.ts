import type { Properties } from "@animaquill/schema";
import type { ProjectState } from "../model.ts";

/** A look for texts: what it sets, which a text has from then on as if people had set it. */
export interface TextStyle {
  readonly properties: Properties;
  /** What it sets instead where the picture is higher than wide. */
  readonly portrait?: Properties;
}

/**
 * The looks that come with the editor, by name. The names are what operations take and never change;
 * what people call them comes from the interface texts. Fonts are those of the catalog of fonts.
 */
export const TEXT_STYLES = {
  title: {
    properties: {
      "text.font": "得意黑",
      "text.size": 150,
      "text.shadow.color": "#00000080",
      "text.shadow.y": 6,
      "text.shadow.blur": 18,
      "text.place": "center",
    },
    portrait: { "text.size": 130 },
  },
  subtitle: {
    properties: {
      "text.size": 60,
      "text.weight": 500,
      "text.spacing": 0.04,
      "text.shadow.color": "#00000080",
      "text.place": "top",
    },
  },
  "lower-third": {
    properties: {
      "text.size": 48,
      "text.align": "left",
      "text.background.color": "#111827e6",
      "text.background.padding": 22,
      "text.background.radius": 8,
      "text.place": "bottom-left",
    },
  },
  note: {
    properties: {
      "text.font": "霞鹜文楷 Lite",
      "text.size": 46,
      "text.color": "#ffe9a8",
      "text.align": "left",
      "text.shadow.color": "#00000099",
      "text.place": "top-right",
    },
  },
  big: {
    properties: {
      "text.size": 220,
      "text.weight": 900,
      "text.lineHeight": 1.15,
      "text.stroke.color": "#000000",
      "text.stroke.width": 14,
      "text.place": "center",
    },
    portrait: { "text.size": 170 },
  },
  number: {
    properties: {
      "text.font": "得意黑",
      "text.size": 260,
      "text.lineHeight": 1.1,
      "text.color": "#ffd84d",
      "text.shadow.color": "#00000080",
      "text.shadow.y": 8,
      "text.shadow.blur": 24,
      "text.place": "center",
    },
    portrait: { "text.size": 220 },
  },
  quote: {
    properties: {
      "text.font": "Noto Serif SC",
      "text.size": 72,
      "text.weight": 600,
      "text.lineHeight": 1.6,
      "text.spacing": 0.04,
      "text.shadow.color": "#00000080",
      "text.place": "center",
    },
  },
  variety: {
    properties: {
      "text.font": "站酷快乐体",
      "text.size": 120,
      "text.color": "#ffe14d",
      "text.stroke.color": "#d6249f",
      "text.stroke.width": 18,
      "text.shadow.color": "#00000066",
      "text.shadow.y": 8,
      "text.shadow.blur": 0,
      "text.place": "center",
    },
  },
  "caption-outline": {
    properties: { "text.size": 54, "text.stroke.color": "#000000", "text.place": "bottom" },
    portrait: { "text.size": 64 },
  },
  "caption-bar": {
    properties: {
      "text.size": 50,
      "text.weight": 500,
      "text.background.color": "#000000b3",
      "text.background.padding": 14,
      "text.background.radius": 8,
      "text.background.shape": "line",
      "text.place": "bottom",
    },
    portrait: { "text.size": 60 },
  },
} as const satisfies Readonly<Record<string, TextStyle>>;

export type TextStyleName = keyof typeof TEXT_STYLES;

/** What a look sets in a project, whose first format says which way its picture goes. */
export function textStyleOf(state: ProjectState, name: TextStyleName): Properties {
  const { properties, portrait }: TextStyle = TEXT_STYLES[name];
  const format = state.manifest.formats[0];
  return format && format.height > format.width ? { ...properties, ...portrait } : properties;
}

/** How a new track of captions has them look, whoever makes it. */
export const NEW_CAPTIONS: TextStyleName = "caption-outline";
