import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// This app lives at <repo>/workspace/mern/frontend (or templates/mern/frontend).
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const sharedDir = fileURLToPath(new URL("../../../shared", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@shared": sharedDir } },
  // Read VITE_* values (e.g. VITE_FLAGSMITH_CLIENT_KEY) from the repo-root .env
  // that bootstrap writes. Only VITE_-prefixed variables reach the browser.
  envDir: process.env.FLAGKIT_ENV_DIR || repoRoot,
  server: {
    port: 5173,
    strictPort: true,
    host: true,
    fs: { allow: [".", sharedDir] },
  },
});
