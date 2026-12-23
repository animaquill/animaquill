/**
 * Takes away what opens connections, in the realm it runs in, before any code of the project. The
 * headers of the page keep a scene off the network, see `policy.ts`, and this is the second door: it
 * says in words what is wrong, and in a browser that does not know all of those headers it is the
 * only thing in the way of WebRTC. Frames are realms of their own, see `sealFrames`.
 *
 * This function travels as text, so it has to stay on its own, with nothing from outside.
 */
export function sealRealm(): void {
  const scope = globalThis as unknown as Record<string, unknown>;
  for (const name of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "RTCDataChannel",
    "RTCIceTransport",
    "WebTransport",
    "WebSocket",
    "WebSocketStream",
    "EventSource",
    "TCPSocket",
    "TCPServerSocket",
    "UDPSocket",
    "Notification",
    "PaymentRequest",
    "PresentationRequest",
  ]) {
    const real = scope[name] as { readonly prototype?: object } | undefined;
    if (!real) continue;
    // There to be found, because libraries look for these without using them.
    const closed = function closed() {
      throw new Error(`场景里不能联网：${name}`);
    };
    Object.defineProperty(closed, "name", { value: name });
    if (real.prototype) Object.defineProperty(real.prototype, "constructor", { value: closed });
    Object.defineProperty(scope, name, { configurable: true, writable: true, value: closed });
  }
  if (typeof document === "undefined") return;

  // The system shows the picture of what plays, and gets it on its own.
  Reflect.deleteProperty(Navigator.prototype, "mediaSession");
}
