import { createApp } from "./app/app";
import "./styles/index.css";
import { startShell } from "./ui/shell";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Missing #app mount point");

startShell(root, createApp(window));
