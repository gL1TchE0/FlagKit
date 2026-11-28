/**
 * Resolves CLI settings from process.env and the repo-root .env written by
 * bootstrap, then returns an authenticated Management API client.
 *
 * Auth precedence: ADMIN_API_TOKEN / FLAGSMITH_API_KEY (organisation
 * master "Api-Key", written by bootstrap) > FLAGSMITH_API_TOKEN (user token)
 * > login with FLAGSMITH_ADMIN_EMAIL/PASSWORD.
 */
const path = require("node:path");
const { readEnvFile } = require("./envFile");
const { FlagsmithApi, FlagsmithApiError } = require("./flagsmithApi");

const ENV_FILE = process.env.FLAGKIT_ENV_FILE || path.resolve(__dirname, "../../.env");

function settings() {
  const file = readEnvFile(ENV_FILE);
  const get = (k, d) => process.env[k] || file[k] || d;
  return {
    hostUrl: get("FLAGSMITH_HOST_URL", "http://localhost:8000"),
    apiKey: get("ADMIN_API_TOKEN") || get("FLAGSMITH_API_KEY"),
    token: get("FLAGSMITH_API_TOKEN"),
    email: get("FLAGSMITH_ADMIN_EMAIL"),
    password: get("FLAGSMITH_ADMIN_PASSWORD"),
    projectId: Number(get("FLAGSMITH_PROJECT_ID")) || null,
    environmentKey: get("FLAGSMITH_ENVIRONMENT_KEY"),
  };
}

async function connect() {
  const s = settings();
  const missing = [];
  if (!s.projectId) missing.push("FLAGSMITH_PROJECT_ID");
  if (!s.environmentKey) missing.push("FLAGSMITH_ENVIRONMENT_KEY");
  if (!s.apiKey && !s.token && !(s.email && s.password)) missing.push("FLAGSMITH_API_TOKEN (or FLAGSMITH_ADMIN_EMAIL + FLAGSMITH_ADMIN_PASSWORD)");
  if (missing.length) {
    throw new Error(`Missing ${missing.join(", ")}.\nRun \`docker compose up\` once (bootstrap writes them to ${ENV_FILE}) or set them manually.`);
  }

  if (s.apiKey) return { api: new FlagsmithApi(s.hostUrl, { apiKey: s.apiKey }), ...s };

  if (s.token) {
    const api = new FlagsmithApi(s.hostUrl, { token: s.token });
    try {
      await api.request("GET", "/organisations/");
      return { api, ...s };
    } catch (err) {
      if (!(err instanceof FlagsmithApiError) || err.status !== 401 || !(s.email && s.password)) throw err;
      // Token rotated: fall through to a fresh login.
    }
  }

  const { key } = await new FlagsmithApi(s.hostUrl).login(s.email, s.password);
  return { api: new FlagsmithApi(s.hostUrl, { token: key }), ...s };
}

/** Prints an aligned table of sync/pull results. */
function printTable(rows) {
  const w = Math.max(...rows.map((r) => r.name.length), 4);
  const icon = { created: "+", updated: "~", unchanged: "=", "remote-only": "?" };
  for (const r of rows) console.log(`  ${icon[r.action] ?? " "} ${r.name.padEnd(w)}  ${r.action}${r.detail ? `  (${r.detail})` : ""}`);
}

module.exports = { connect, settings, printTable, ENV_FILE };
