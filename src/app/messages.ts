import type { NetError } from "../net/protocol";
import type { CloseReason } from "./session";

// User-facing wording for network problems. Codes are stable; text is not.
const ERROR_TEXT: Readonly<Record<string, string>> = {
  "room-not-found":
    "No room answered to that code. Check the code and make sure the host still has the game open.",
  "version-mismatch":
    "This room runs a different version of the game. Reload the page and try again.",
  "color-taken": "That color is already taken. Pick another one.",
  "room-full": "The room is full.",
  "wrong-phase": "The game in this room has already started.",
  banned: "The host banned you from this room.",
  "invalid-name": "Pick a name of 1 to 12 characters.",
  "bad-secret": "That seat belongs to somebody else.",
  "no-free-code": "Could not create a room right now. Please try again.",
  "connection-lost": "The connection was lost.",
  offline: "You are not connected to the room.",
};

export function describeNetError(error: NetError): string {
  return ERROR_TEXT[error.code] ?? error.message;
}

// Leaving on your own needs no explanation, so it has no message.
export function describeCloseReason(reason: CloseReason): string | null {
  switch (reason) {
    case "left":
      return null;
    case "kicked":
      return "The host removed you from the room.";
    case "banned":
      return "The host banned you from this room.";
    case "room-closed":
      return "The host closed the room.";
    case "host-lost":
      return "Lost the connection to the host.";
  }
}
