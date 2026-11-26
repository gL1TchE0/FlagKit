import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// The frontend reads the locked flag contract straight from the repo-level
// `shared/` folder (single source of truth for offline fallbacks).
const sharedDir = fileURLToPath(new URL("../shared", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@shared": sharedDir },
  },
  server: {
    port: 5173,
    strictPort: true,
    host: true, // listen on 0.0.0.0 so the Docker container is reachable
    fs: { allow: [".", sharedDir] },
  },
  preview: { port: 5173, strictPort: true, host: true },
});
