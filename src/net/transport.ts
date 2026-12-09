// What the game needs from a peer-to-peer connection, and nothing more. A
// WebRTC library implements it for real play; tests use an in-memory version.
export type PeerId = string;
export type Unsubscribe = () => void;

export interface Transport {
  // this peer's own id inside the room
  readonly selfId: PeerId;
  // peers currently reachable
  peers(): readonly PeerId[];
  send(to: PeerId, data: string): void;
  broadcast(data: string): void;
  onMessage(handler: (from: PeerId, data: string) => void): Unsubscribe;
  onPeerJoin(handler: (peer: PeerId) => void): Unsubscribe;
  onPeerLeave(handler: (peer: PeerId) => void): Unsubscribe;
  // leaves the room; no handler fires afterwards
  close(): void;
}

// Opens a transport inside the matchmaking room with the given id.
export type TransportFactory = (roomId: string) => Transport;
