import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// W dev Vite przekazuje WebSockety /parties/* do `wrangler dev` na :8787,
// więc klient łączy się zawsze z własnym hostem (tak jak po wdrożeniu).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/parties": { target: "http://localhost:8787", ws: true },
      "/api": { target: "http://localhost:8787" },
    },
  },
});
