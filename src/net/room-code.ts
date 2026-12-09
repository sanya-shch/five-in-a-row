// No 0/O, 1/I or L: codes get read aloud and typed by hand.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 4;

// Uniform integer in [0, max) from the platform's secure random source;
// rejection sampling avoids the modulo bias.
export function secureRandomInt(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    const value = buffer[0] ?? 0;
    if (value < limit) return value % max;
  }
}

export function generateRoomCode(
  randomInt: (max: number) => number = secureRandomInt,
): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ALPHABET.charAt(randomInt(ALPHABET.length));
  }
  return code;
}

// The matchmaking room a code maps to. The version segment keeps clients that
// speak different protocols out of each other's rooms.
export function roomIdFor(code: string): string {
  return `five-in-a-row/v1/${code}`;
}

// Hex token for player ids and secrets.
export function randomToken(bytes = 16): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return [...buffer].map((b) => b.toString(16).padStart(2, "0")).join("");
}
