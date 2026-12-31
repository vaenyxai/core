import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Compare the loaded JS with the running server, even if an old tab
// finishes booting after the service has already restarted.
const config = readFileSync(new URL("../server/src/config.ts", import.meta.url), "utf8");
const version = config.match(/version:\s*"(\d+\.\d+\.\d+\.\d+(?:-dev)?)"/)?.[1];
if (!version) throw Error("Missing Vaenyx build version");

export default defineConfig({
  define: { __VAENYX_BUILD__: JSON.stringify(version) },
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/health": "http://127.0.0.1:3000",
      "/v1": "http://127.0.0.1:3000",
    },
  },
});
