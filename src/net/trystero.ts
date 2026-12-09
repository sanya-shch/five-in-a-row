import { joinRoom } from "trystero";
import { createTrysteroTransportFactory } from "./trystero-transport";
import type { TransportFactory } from "./transport";

// The only file that imports the real Trystero library. It uses the default
// (Nostr) signaling strategy, which needs no accounts or API keys.
export function createTrysteroFactory(options: {
  appId: string;
  turnServers: readonly RTCIceServer[];
  onDiagnostic?: (message: string) => void;
}): TransportFactory {
  return createTrysteroTransportFactory({ joinRoom, ...options });
}
