import { DEFAULT_PACK } from "./apply.ts";
import { checkPack } from "./check.ts";
import { MANIFEST, type ModelPack } from "./format.ts";

/**
 * The packs that come with AnimaQuill, as their pack.json would be: read with the same check as any
 * other pack. "animaquill/default" is the words of the tools themselves, see `DEFAULT_PACK`.
 */
export const BUILTIN_MANIFESTS: readonly Readonly<Record<string, unknown>>[] = [
  {
    format: 1,
    id: "animaquill/claude-5",
    name: "Claude 5",
    version: "1.1.0",
    description:
      "How to call the Claude 5 models, as Anthropic's documentation says: how hard they think, room for long answers with their thinking, and a summary of it.",
    author: { name: "AnimaQuill" },
    license: "AGPL-3.0-only",
    models: [
      "claude-fable-5*",
      "claude-mythos-5*",
      "claude-opus-5*",
      "claude-sonnet-5*",
      "claude-haiku-5*",
    ],
    // As platform.claude.com has it: all of these write 128,000 tokens at most, their thinking
    // counted in, and that much, streamed, is what it asks for with work of many steps
    // ("Prompting Claude Opus 5.6", "Models overview"). "medium" is what the newer ones think
    // with by themselves, "high" the others ("Effort").
    call: {
      reasoning: "medium",
      maxOutputTokens: 128_000,
      anthropic: { thinkingDisplay: "summarized" },
    },
    variants: [
      {
        models: ["claude-fable-5*", "claude-mythos-5*", "claude-opus-5", "claude-sonnet-5"],
        call: { reasoning: "high" },
      },
    ],
  },
];

let builtins: readonly ModelPack[] | undefined;

/**
 * The packs that come with AnimaQuill, the default one first. The words of toolset 2026.1, to compare
 * with while developing (`DIRECTIVE_PACK`), are not among them.
 */
export function builtinPacks(): readonly ModelPack[] {
  builtins ??= [
    DEFAULT_PACK,
    ...BUILTIN_MANIFESTS.map((manifest) => {
      const { pack, problems } = checkPack(new Map([[MANIFEST, JSON.stringify(manifest)]]), {
        builtin: true,
      });
      if (!pack) throw new Error(`A built-in pack does not pass: ${JSON.stringify(problems)}`);
      return pack;
    }),
  ];
  return builtins;
}
