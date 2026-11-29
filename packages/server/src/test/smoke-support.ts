import {
  Reassembler,
  SYNC_LIMITS,
  framesOf,
  readSyncServerMessage,
  type SyncClientMessage,
  type SyncServerMessage,
} from "@animaquill/host/sync";
import { WebSocket } from "ws";

/** What the runs of a whole server against its API share (smoke.ts, team-smoke.ts). */

export const step = (what: string) => process.stdout.write(`smoke: ${what}\n`);

/**
 * A WebSocket of syncing, as the editor opens one, and what it is sent: at `address` (ws: or
 * wss:), with the headers a browser of the editor's site sends (its `Origin`, its cookie).
 */
export const connect = async (address: string, headers: Readonly<Record<string, string>>) => {
  const socket = new WebSocket(address, { headers });
  const messages: SyncServerMessage[] = [];
  let closed: string | undefined;
  socket.on("close", (code, reason) => {
    closed = `${code} ${reason.toString()}`;
  });
  const frames = new Reassembler(SYNC_LIMITS.state);
  socket.on("message", (data) => {
    const whole = frames.take(new Uint8Array(data as Buffer));
    if (whole === "more") return;
    const message = whole && readSyncServerMessage(whole);
    if (message) messages.push(message);
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
  const send = (message: SyncClientMessage) => {
    for (const frame of framesOf(message)) socket.send(frame);
  };
  const until = async <T extends SyncServerMessage["t"]>(t: T) => {
    for (let turn = 0; turn < 1000; turn++) {
      const found = messages.find((message) => message.t === t);
      if (found) return found as Extract<SyncServerMessage, { t: T }>;
      if (socket.readyState === WebSocket.CLOSED) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(
      `no "${t}" came: ${JSON.stringify(messages.map((message) => message.t))}, closed ${closed}`,
    );
  };
  return { socket, messages, send, until };
};
