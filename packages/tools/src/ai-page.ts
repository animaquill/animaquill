import { z } from "zod";
import { BRIDGE_MAX_BYTES, type BridgeResult } from "./bridge.ts";

/**
 * What the backend says with the page of a workroom of cloud AI, and with `animaquill mcp --task`
 * (the AI tool of a task), over two WebSockets of the editor's site: the backend relays the tool's
 * calls to the page, which runs them with the same tools as the assistant in the browser, and the
 * results back. Every message is one JSON object with a type `t`; each side checks what it gets
 * with these schemas.
 *
 * - `/api/ai/page`: the page, with the grant of its workroom in `Sec-WebSocket-Protocol`, as
 *   `aiPageProtocols` makes it; one page a workroom, a new one takes the place of the one before.
 * - `/api/ai/relay`: `animaquill mcp --task`, with the token of its task in `Authorization:
 *   Bearer`, never from a page (no `Origin`).
 * - The WebSocket of syncing (`/api/sync`) takes the grant as the page's sync, as
 *   `aiSyncProtocols` makes it.
 *
 * Neither token goes in an address: the page cannot add a header to a WebSocket, so it offers the
 * grant as a subprotocol, which the backend never answers with.
 */

/** A new version where either side would misread the other. */
export const AI_PAGE_PROTOCOL = 1;

/** The subprotocol of the page's channel, and of the sync of the page of a workroom. */
export const AI_PAGE_SUBPROTOCOL = "aq-ai-page-1";
export const AI_SYNC_SUBPROTOCOL = "aq-sync-1";
/** What the grant is offered after, as a subprotocol: never one the backend answers with. */
export const GRANT_SUBPROTOCOL = "aq-grant.";

/** Where the page's channel and the relay are, on the editor's site. */
export const AI_PAGE_PATH = "/api/ai/page";
export const AI_RELAY_PATH = "/api/ai/relay";

/** Larger messages close the connection, as on the bridge on this computer. */
export const AI_MAX_BYTES = BRIDGE_MAX_BYTES;

/** The subprotocols the page offers for its channel. */
export const aiPageProtocols = (grant: string): string[] => [
  AI_PAGE_SUBPROTOCOL,
  `${GRANT_SUBPROTOCOL}${grant}`,
];
/** The subprotocols the page offers for syncing. */
export const aiSyncProtocols = (grant: string): string[] => [
  AI_SYNC_SUBPROTOCOL,
  `${GRANT_SUBPROTOCOL}${grant}`,
];

const id = z.string().min(1).max(200);
/** What the tool gives a call: letters, digits and dashes. */
const callId = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/);

const image = z.object({ type: z.string().max(100), data: z.string() });
const result = z.object({
  text: z.string(),
  isError: z.boolean(),
  images: z.array(image).max(64).optional(),
});

/** A task as the page has it: what runs, as whom, on which document. */
const pageTask = z.object({
  task: id,
  tool: z.string().max(100),
  /** Its turn now, which its batch of changes goes by. */
  turn: z.number().int().min(0),
  /** The document it writes: its workroom's project, or a draft in its place. */
  project: id,
});
export type AiPageTask = z.infer<typeof pageTask>;

/** What the backend sends to the page. */
export const toAiPage = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("welcome"),
    protocol: z.number(),
    workroom: id,
    /** The project of the workroom. */
    project: id,
    tasks: z.array(pageTask).max(100),
  }),
  /** The tasks that run, whenever they change. */
  z.object({ t: z.literal("tasks"), tasks: z.array(pageTask).max(100) }),
  z.object({
    t: z.literal("call"),
    /** The id of the call on this page: of its task and of the tool's own. */
    call: id,
    task: id,
    /** Which answer of the model the call is of, see the bridge on this computer. */
    answer: id,
    tool: z.string().max(100),
    args: z.unknown(),
    /** It comes again, as after the tool lost its connection: see `toPage` of the bridge. */
    again: z.boolean().optional(),
  }),
  z.object({ t: z.literal("cancel"), call: id }),
  /** The workroom closes: no call comes any more. */
  z.object({ t: z.literal("closing") }),
  z.object({ t: z.literal("ping") }),
]);
export type ToAiPage = z.infer<typeof toAiPage>;

/** What the page sends to the backend. */
export const fromAiPage = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("hello"),
    protocol: z.number(),
    /** The version of the editor, and of its tools: `TOOLSET_VERSION` and the hash of the list. */
    editor: z.string().max(100),
    toolset: z.string().max(100),
    list: z.string().max(200),
    /** It started again, and has caught up with what it had. */
    restarted: z.boolean().optional(),
  }),
  z.object({ t: z.literal("result"), call: id, result }),
  /** How it is, now and then, for the people who look after the server: no arguments of calls. */
  z.object({
    t: z.literal("status"),
    documents: z.array(z.object({ project: id, sync: z.string().max(100) })).max(100),
    calls: z
      .array(z.object({ tool: z.string().max(100), ms: z.number(), ok: z.boolean() }))
      .max(20),
  }),
  z.object({ t: z.literal("pong") }),
]);
export type FromAiPage = z.infer<typeof fromAiPage>;

/** The protocol of the relay, `animaquill mcp --task` with the backend. */
export const AI_RELAY_PROTOCOL = 1;

/** What the tool says it is, as MCP has it. */
const client = z.object({ name: z.string().max(200), version: z.string().max(200).optional() });

/** What `animaquill mcp --task` sends to the backend. */
export const toAiRelay = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("hello"),
    protocol: z.number(),
    toolset: z.string().max(100),
    list: z.string().max(200),
    client: client.optional(),
  }),
  z.object({
    t: z.literal("call"),
    /** Its own id of the call, the same when it sends it again. */
    call: callId,
    answer: callId,
    tool: z.string().max(100),
    args: z.unknown(),
    /** Sent again after the connection went, with the same id. */
    again: z.boolean().optional(),
  }),
  z.object({ t: z.literal("cancel"), call: callId }),
]);
export type ToAiRelay = z.infer<typeof toAiRelay>;

/** What the backend sends to `animaquill mcp --task`. */
export const fromAiRelay = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("welcome"),
    protocol: z.number(),
    task: id,
    /** The project it works on, as the first result says it. */
    project: z.object({ id, name: z.string().max(500) }),
  }),
  z.object({ t: z.literal("progress"), call: callId, message: z.string().max(1000) }),
  z.object({ t: z.literal("answer"), call: callId, result }),
]);
export type FromAiRelay = z.infer<typeof fromAiRelay>;

/** A message as one side reads it, or undefined for one it cannot. */
export function readAiMessage<T>(schema: z.ZodType<T>, raw: string): T | undefined {
  if (raw.length > AI_MAX_BYTES) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** A result that says what went wrong, as the tools say it. */
export const aiFailed = (text: string): BridgeResult => ({ text, isError: true });

/**
 * The close codes of both channels, besides those of WebSocket: why it ended, which says whether
 * to come back.
 */
export const AI_CLOSE = {
  /** The grant or token does not work (any more): the workroom closed, or the task ended. */
  ended: 4401,
  /** Another page of the workroom took this one's place. */
  replaced: 4409,
  /** Something came that is not of the protocol. */
  protocol: 4400,
  /** More connections than one may have at once: come back later. */
  tooMany: 4429,
  /** The backend stops, or is not ready: come back. */
  unavailable: 4503,
} as const;
