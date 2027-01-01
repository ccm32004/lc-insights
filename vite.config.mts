/**
 * Vite dev server for the React page in web/.
 *
 * The page runs on http://localhost:5173. Any request to /api/... or /health
 * is forwarded to the Express server on 127.0.0.1:3000, so the browser sees
 * one origin and Express does not need CORS settings.
 */
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "web",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/health": "http://127.0.0.1:3000",
    },
  },
});
