// Settings that differ per deployment, read from build-time environment
// variables (VITE_*) so nothing needs a code change to deploy elsewhere.
export interface RuntimeConfig {
  // keeps this game's rooms apart from every other app using the same relays
  readonly appId: string;
  readonly turnServers: RTCIceServer[];
  // "tabs" links tabs of one browser without any network, for trying the game
  // alone and for end-to-end tests
  readonly transport: "trystero" | "tabs";
}

const STUN = /^stuns?:/i;
const TURN = /^turns?:/i;

// STUN needs no credentials; TURN does, and a TURN entry without them makes
// the browser throw, so such entries are skipped instead.
export function parseIceServers(
  urls: string | undefined,
  username: string | undefined,
  credential: string | undefined,
): RTCIceServer[] {
  const list = (urls ?? "")
    .split(/[\s,]+/)
    .map((url) => url.trim())
    .filter((url) => url !== "");

  const servers: RTCIceServer[] = [];
  const stun = list.filter((url) => STUN.test(url));
  const turn = list.filter((url) => TURN.test(url));
  if (stun.length > 0) servers.push({ urls: stun });
  if (turn.length > 0 && username && credential) {
    servers.push({ urls: turn, username, credential });
  }
  return servers;
}

export function readConfig(input: {
  env: Readonly<Record<string, string | undefined>>;
  dev: boolean;
  search: string;
}): RuntimeConfig {
  const { env, dev, search } = input;
  const configured = env["VITE_APP_ID"]?.trim();

  return {
    // development gets its own namespace so it never meets real players
    appId:
      configured !== undefined && configured.length > 0
        ? configured
        : dev
          ? "five-in-a-row-dev"
          : "five-in-a-row",
    turnServers: parseIceServers(
      env["VITE_TURN_URLS"],
      env["VITE_TURN_USERNAME"],
      env["VITE_TURN_CREDENTIAL"],
    ),
    transport:
      new URLSearchParams(search).get("net") === "tabs" ? "tabs" : "trystero",
  };
}
