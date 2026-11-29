import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

// This app lives at <project-dir>/frontend (e.g. workspace/<project-name>/frontend).
const frontendDir = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

const projectSchema = path.join(projectRoot, "flags.schema.json");
const fallbackSchema = path.join(repoRoot, "shared/flags.schema.json");
const schemaFile = fs.existsSync(projectSchema) ? projectSchema : fallbackSchema;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@flags": schemaFile,
      "@shared/flags.schema.json": schemaFile,
      "@shared": projectRoot,
    },
  },
  envDir: process.env.FLAGKIT_ENV_DIR || (fs.existsSync(path.join(projectRoot, ".env")) ? projectRoot : repoRoot),
  server: {
    port: 5173,
    strictPort: true,
    host: true,
    fs: { allow: [frontendDir, projectRoot, repoRoot] },
  },
});
