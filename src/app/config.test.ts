import { describe, expect, it } from "vitest";

import { parseIceServers, readConfig } from "./config";

describe("parseIceServers", () => {
  it("returns nothing when nothing is configured", () => {
    expect(parseIceServers(undefined, undefined, undefined)).toEqual([]);
    expect(parseIceServers("", "u", "c")).toEqual([]);
  });

  it("splits STUN and TURN servers and keeps credentials on TURN only", () => {
    expect(
      parseIceServers(
        "stun:stun.example.com:3478, turn:relay.example.com:3478  turns:relay.example.com:443",
        "user",
        "secret",
      ),
    ).toEqual([
      { urls: ["stun:stun.example.com:3478"] },
      {
        urls: ["turn:relay.example.com:3478", "turns:relay.example.com:443"],
        username: "user",
        credential: "secret",
      },
    ]);
  });

  it("skips TURN entries without credentials instead of breaking the browser", () => {
    expect(
      parseIceServers("turn:relay.example.com", undefined, undefined),
    ).toEqual([]);
    expect(parseIceServers("turn:relay.example.com", "user", "")).toEqual([]);
    expect(
      parseIceServers("stun:a.example.com turn:b.example.com", "", ""),
    ).toEqual([{ urls: ["stun:a.example.com"] }]);
  });

  it("ignores anything that is not a STUN or TURN address", () => {
    expect(
      parseIceServers("http://example.com, ftp:x, stun:ok.example", "u", "c"),
    ).toEqual([{ urls: ["stun:ok.example"] }]);
  });
});

describe("readConfig", () => {
  const base = { env: {}, dev: false, search: "" };

  it("uses the production app id by default and a separate one in development", () => {
    expect(readConfig(base).appId).toBe("five-in-a-row");
    expect(readConfig({ ...base, dev: true }).appId).toBe("five-in-a-row-dev");
  });

  it("lets a deployment choose its own app id", () => {
    expect(
      readConfig({ ...base, env: { VITE_APP_ID: "  my-fork " } }).appId,
    ).toBe("my-fork");
    expect(readConfig({ ...base, env: { VITE_APP_ID: "  " } }).appId).toBe(
      "five-in-a-row",
    );
  });

  it("reads TURN settings from the environment", () => {
    const config = readConfig({
      ...base,
      env: {
        VITE_TURN_URLS: "turn:t.example",
        VITE_TURN_USERNAME: "u",
        VITE_TURN_CREDENTIAL: "c",
      },
    });
    expect(config.turnServers).toEqual([
      { urls: ["turn:t.example"], username: "u", credential: "c" },
    ]);
  });

  it("selects the tab-to-tab transport only when asked for", () => {
    expect(readConfig(base).transport).toBe("trystero");
    expect(readConfig({ ...base, search: "?net=tabs" }).transport).toBe("tabs");
    expect(readConfig({ ...base, search: "?net=other" }).transport).toBe(
      "trystero",
    );
  });
});
