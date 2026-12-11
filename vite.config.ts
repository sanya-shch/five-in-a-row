import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

// A static host cannot send security headers, so the policy travels in a meta
// tag. It forbids inline scripts and anything not served from the site itself,
// except secure websockets and HTTPS for the public signaling relays.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' wss: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

// Production only: the dev server needs inline styles and a websocket for hot
// reload, which this policy would block.
function contentSecurityPolicy(): Plugin {
  return {
    name: "five-in-a-row:content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: {
          "http-equiv": "Content-Security-Policy",
          content: CONTENT_SECURITY_POLICY,
        },
        injectTo: "head-prepend",
      },
    ],
  };
}

export default defineConfig({
  // relative base keeps the build deployable under any GitHub Pages path
  base: "./",
  plugins: [contentSecurityPolicy()],
  build: {
    sourcemap: true,
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
