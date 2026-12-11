import { createApp } from "./app/app";
import { readConfig } from "./app/config";
import { createStorageGuestStore } from "./app/guest-identity";
import { createStorageRoomStore } from "./app/room-snapshot";
import { createBroadcastTransportFactory } from "./net/broadcast-transport";
import { systemScheduler } from "./net/scheduler";
import { createTrysteroFactory } from "./net/trystero";
import "./styles/index.css";
import { startShell } from "./ui/shell";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Missing #app mount point");

const config = readConfig({
  env: import.meta.env as Record<string, string | undefined>,
  dev: import.meta.env.DEV,
  search: window.location.search,
});

const createTransport =
  config.transport === "tabs"
    ? createBroadcastTransportFactory(config.appId)
    : createTrysteroFactory({
        appId: config.appId,
        turnServers: config.turnServers,
        onDiagnostic: (message) => {
          console.warn("[network]", message);
        },
      });

startShell(
  root,
  createApp(window, {
    createTransport,
    scheduler: systemScheduler,
    hostStore: createStorageRoomStore(
      localStorage,
      `${config.appId}:host-room`,
    ),
    guestStore: createStorageGuestStore(
      localStorage,
      `${config.appId}:guest-seat`,
    ),
  }),
);
