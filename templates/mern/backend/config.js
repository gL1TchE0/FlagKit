/**
 * Runtime configuration.
 *
 * Values come from (highest priority first):
 *   1. process.env                  (docker-compose `environment:`, shell exports)
 *   2. the shared FlagKit env file  (written by bootstrap/seed.js)
 *   3. hard-coded local-dev defaults
 *
 * The env file is re-read on every call so the backend picks up the server
 * key the moment the bootstrap container writes it, with no restart needed.
 */
const fs = require("node:fs");
const path = require("node:path");

// This file lives at <project-dir>/backend (e.g. workspace/<project-name>/backend).
const PROJECT_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(__dirname, "../../..");
const DEFAULT_ENV = fs.existsSync(path.join(PROJECT_ROOT, ".env"))
  ? path.join(PROJECT_ROOT, ".env")
  : path.join(REPO_ROOT, ".env");
const ENV_FILE = process.env.FLAGKIT_ENV_FILE || DEFAULT_ENV;

/** Minimal KEY=VALUE parser (ignores comments/blank lines, strips quotes). */
function parseEnvFile(text) {
  const vars = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    vars[match[1]] = value;
  }
  return vars;
}

function readEnvFile() {
  try {
    return parseEnvFile(fs.readFileSync(ENV_FILE, "utf8"));
  } catch {
    return {}; // not written yet: that's fine, we keep polling
  }
}

function getConfig() {
  const file = readEnvFile();
  const get = (key, fallback) => process.env[key] ?? file[key] ?? fallback;

  return {
    port: Number(get("BACKEND_PORT", get("PORT", 4000))),
    corsOrigins: get("CORS_ORIGIN", "http://localhost:5173,http://127.0.0.1:5173")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    mongoUrl: get("MONGO_URL", "mongodb://localhost:27017/flagkit"),
    flagsmithApiUrl: ensureTrailingSlash(get("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/")),
    flagsmithServerKey: get("FLAGSMITH_SERVER_KEY", "") || null,
    flagsmithRefreshSeconds: Number(get("FLAGSMITH_REFRESH_SECONDS", 30)),
    webhookSecret: get("FLAGSMITH_WEBHOOK_SECRET", "") || null,
    schemaPath: get(
      "FLAGKIT_SCHEMA_PATH",
      fs.existsSync(path.join(PROJECT_ROOT, "flags.schema.json"))
        ? path.join(PROJECT_ROOT, "flags.schema.json")
        : path.join(REPO_ROOT, "shared/flags.schema.json")
    ),
  };
}

function ensureTrailingSlash(url) {
  return url.endsWith("/") ? url : `${url}/`;
}

module.exports = { getConfig, parseEnvFile, ENV_FILE };
