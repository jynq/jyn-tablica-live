import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In dev, API calls and room sockets are proxied to `wrangler dev`, so the client always talks to its own origin.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/parties": { target: "http://localhost:8787", ws: true },
      "/api": { target: "http://localhost:8787" },
    },
  },
});
