import { Agent } from "node:http";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev only: Vite serves the UI and proxies /api to the local FastAPI server.
// Production serves the UI and /api from the same FastAPI origin, with no proxy.
//
// The keep-alive agent is deliberate. With Vite's default (no agent, so `Connection: close`
// upstream), about 9 of 12 one-megabyte /api/restore responses stalled after their headers
// on this Windows machine, while the same requests sent straight to uvicorn all completed
// (measured 2 Dec 2026). See kiro-build-log.md.
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        agent: new Agent({ keepAlive: true, maxSockets: 8 }),
      },
    },
  },
});
