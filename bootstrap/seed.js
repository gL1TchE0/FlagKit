#!/usr/bin/env node
/**
 * FlagKit zero-click bootstrap (runs as the `bootstrap` compose service, or
 * locally via `npm run bootstrap`). Idempotent: safe on every `docker compose up`.
 *
 *  1. wait for Flagsmith /health
 *  2. log in as the admin user (sign up on first run, password generated)
 *  3. ensure organisation "FlagKit: <project>" -> project "<project>" -> environment "Development"
 *     then create an organisation master API key (ADMIN_API_TOKEN) and use it from here on
 *  4. create flags from shared/flags.schema.json (missing ones only)
 *  5. create the demo `crew_members` segment + override (bootstrap/segments.js)
 *  6. ensure a server-side environment key (ser.…) for local evaluation
 *  7. ensure the webhook -> backend.flagkit.local:4000 (any stack; HMAC secret)
 *  8. write CLIENT / SERVER keys + ADMIN_API_TOKEN into the shared env file(s)
 */
const crypto = require("node:crypto");
const { FlagsmithApi, FlagsmithApiError, waitForFlagsmith } = require("../cli/lib/flagsmithApi");
const { readEnvFile, writeEnvFile } = require("../cli/lib/envFile");
const { loadSchema, toFlagsmithValue } = require("../cli/lib/schema");
const { syncSchema } = require("../cli/lib/sync");
const SEGMENTS = require("./segments");
const path = require("node:path");


const ENV_FILE = process.env.FLAGKIT_ENV_FILE || path.resolve(__dirname, "../.env");
const fileEnv = readEnvFile(ENV_FILE);
const env = (key, fallback) => process.env[key] || fileEnv[key] || fallback;

const cfg = {
  flagsmithUrl: env("FLAGSMITH_URL", "http://localhost:8000"), // as reached from this process
  hostUrl: env("FLAGSMITH_HOST_URL", env("FLAGSMITH_URL", "http://localhost:8000")), // as reached from the host
  webhookUrl: env("FLAGSMITH_WEBHOOK_URL", "http://host.docker.internal:4000/api/flagsmith/webhook"),
  envFile: ENV_FILE,
  projectEnvFile: process.env.FLAGKIT_PROJECT_ENV_FILE || null,
  configFile: process.env.FLAGKIT_CONFIG_FILE || null,
  project: env("FLAGKIT_PROJECT", "FlagKit Starter"),
  environment: env("FLAGKIT_ENVIRONMENT", "Development"),
  serverKeyName: "flagkit-backend",
};
// Self-hosted Flagsmith's free plan allows ONE project per organisation
// (MAX_PROJECTS_IN_FREE_PLAN = 1, hard-coded), so every FlagKit project gets
// its own organisation. Override with FLAGKIT_ORGANISATION if you have a licence.
cfg.organisation = env("FLAGKIT_ORGANISATION", `FlagKit: ${cfg.project}`);

const log = (msg) => console.log(`[bootstrap] ${msg}`);

/** Merge-writes values into the host .env, project .env, and (in Docker) the shared config volume. */
function persist(values) {
  writeEnvFile(cfg.envFile, values);
  if (cfg.projectEnvFile) writeEnvFile(cfg.projectEnvFile, values);
  if (cfg.configFile) writeEnvFile(cfg.configFile, values);
}

function generatePassword() {
  // Random + guaranteed mix of classes to satisfy Django password validators.
  return `Fk-${crypto.randomBytes(15).toString("base64url")}9a!`;
}

async function ensureAdmin(api, existing) {
  const email = process.env.FLAGSMITH_ADMIN_EMAIL || existing.FLAGSMITH_ADMIN_EMAIL || "admin@flagkit.dev";
  const knownPassword = process.env.FLAGSMITH_ADMIN_PASSWORD || existing.FLAGSMITH_ADMIN_PASSWORD;

  if (knownPassword) {
    try {
      const { key } = await api.login(email, knownPassword);
      log(`Logged in as ${email}`);
      return { email, password: knownPassword, token: key };
    } catch (err) {
      if (!(err instanceof FlagsmithApiError) || err.status >= 500 || err.status === 0) throw err;
      log(`Login failed for ${email}; trying to create the account`);
    }
  }

  const password = knownPassword || generatePassword();
  try {
    const user = await api.signup({ email, password, firstName: "FlagKit", lastName: "Admin" });
    log(`Created admin user ${email}`);
    return { email, password, token: user.key };
  } catch (err) {
    if (err instanceof FlagsmithApiError && err.status === 400) {
      const msg = JSON.stringify(err.data || err.message);
      if (msg.includes("already exists")) {
        throw new Error(
          `Admin ${email} already exists but its password is unknown.\n` +
            `  Set FLAGSMITH_ADMIN_PASSWORD in .env, or reset everything with \`docker compose down -v\`.`,
        );
      }
      throw new Error(`Failed to create admin ${email}: ${msg}`);
    }
    throw err;
  }
}

async function findOrCreate(kind, items, match, create) {
  const found = items.find(match);
  if (found) {
    log(`${kind} exists: ${found.name} (#${found.id})`);
    return found;
  }
  const created = await create();
  log(`${kind} created: ${created.name} (#${created.id})`);
  return created;
}

async function ensureSegments(api, { projectId, environment, schema }) {
  const features = new Map((await api.listFeatures(projectId)).map((f) => [f.name, f]));
  const segments = await api.listSegments(projectId);

  for (const def of SEGMENTS) {
    // Skip segments whose flags this project doesn't have (e.g. Minimal mode).
    if (!Object.keys(def.overrides).some((name) => features.has(name))) continue;
    const segment =
      segments.find((s) => s.name === def.name) ??
      (await api.createSegment(projectId, { name: def.name, description: def.description, conditions: def.conditions }));

    for (const [flagName, override] of Object.entries(def.overrides)) {
      const feature = features.get(flagName);
      if (!feature) continue;
      const existing = await api.listFeatureSegments(feature.id, environment.id);
      if (existing.some((fs) => fs.segment === segment.id)) continue;

      const featureSegment = await api.createFeatureSegment(feature.id, segment.id, environment.id);
      const value =
        override.value === undefined ? null : toFlagsmithValue({ type: schema[flagName]?.type ?? "string", defaultValue: override.value });
      await api.createSegmentOverride(environment.api_key, {
        featureId: feature.id,
        featureSegmentId: featureSegment.id,
        enabled: override.enabled,
        value,
      });
      log(`Segment override: ${def.name} -> ${flagName} (enabled=${override.enabled}${value ? `, value=${value}` : ""})`);
    }
  }
}

/** Reuses ADMIN_API_TOKEN from .env if it still works, else creates a new master API key. */
async function ensureAdminApiToken(userApi, organisationId, existingToken) {
  if (existingToken) {
    try {
      // A master key belongs to exactly one organisation: only reuse it for that one.
      const orgs = await new FlagsmithApi(cfg.flagsmithUrl, { apiKey: existingToken }).listOrganisations();
      if (orgs.some((o) => o.id === organisationId)) {
        log("Admin API key exists (ADMIN_API_TOKEN)");
        return existingToken;
      }
      log("Stored ADMIN_API_TOKEN belongs to another organisation; creating one for this project");
    } catch {
      log("Stored ADMIN_API_TOKEN no longer valid; creating a new one");
    }
  }
  const created = await userApi.createMasterApiKey(organisationId, "flagkit-admin");
  log(`Admin API key created (${created.prefix}…)`);
  return created.key;
}

async function ensureServerKey(api, environmentKey, existingKey) {
  const keys = await api.listServerKeys(environmentKey);
  const reusable = keys.find((k) => k.active && k.key === existingKey) ?? keys.find((k) => k.active && k.name === cfg.serverKeyName);
  if (reusable) {
    log(`Server-side key exists (${reusable.key.slice(0, 8)}…)`);
    return reusable.key;
  }
  const created = await api.createServerKey(environmentKey, cfg.serverKeyName);
  log(`Server-side key created (${created.key.slice(0, 8)}…)`);
  return created.key;
}

async function ensureWebhook(api, environmentKey, secret) {
  const hooks = await api.listWebhooks(environmentKey);
  const hook = hooks.find((h) => h.url === cfg.webhookUrl);
  if (!hook) {
    await api.createWebhook(environmentKey, { url: cfg.webhookUrl, secret });
    log(`Webhook created -> ${cfg.webhookUrl}`);
  } else if (!hook.enabled || hook.secret !== secret) {
    await api.updateWebhook(environmentKey, hook.id, { enabled: true, secret });
    log(`Webhook updated -> ${cfg.webhookUrl}`);
  } else {
    log(`Webhook exists -> ${cfg.webhookUrl}`);
  }
}

async function main() {
  const existing = { ...readEnvFile(cfg.envFile), ...(cfg.configFile ? readEnvFile(cfg.configFile) : {}) };
  const schema = loadSchema();

  await waitForFlagsmith(cfg.flagsmithUrl, { log });
  log(`Flagsmith is healthy at ${cfg.flagsmithUrl}`);

  const anon = new FlagsmithApi(cfg.flagsmithUrl);
  const admin = await ensureAdmin(anon, existing);
  // Persist credentials right away: if a later step fails, the retry must
  // still be able to log in with the password generated on this run.
  persist({ FLAGSMITH_ADMIN_EMAIL: admin.email, FLAGSMITH_ADMIN_PASSWORD: admin.password });
  const userApi = new FlagsmithApi(cfg.flagsmithUrl, { token: admin.token });

  const org = await findOrCreate("Organisation", await userApi.listOrganisations(), (o) => o.name === cfg.organisation, () =>
    userApi.createOrganisation(cfg.organisation),
  );

  // From here on, authenticate like the CLI does: `Api-Key <ADMIN_API_TOKEN>`.
  const adminApiToken = await ensureAdminApiToken(userApi, org.id, existing.ADMIN_API_TOKEN);
  persist({ ADMIN_API_TOKEN: adminApiToken });
  const api = new FlagsmithApi(cfg.flagsmithUrl, { apiKey: adminApiToken });
  const project = await findOrCreate("Project", await userApi.listProjects(org.id), (p) => p.name === cfg.project, () =>
    userApi.createProject(cfg.project, org.id),
  );
  const environment = await findOrCreate("Environment", await userApi.listEnvironments(project.id), (e) => e.name === cfg.environment, () =>
    userApi.createEnvironment(cfg.environment, project.id),
  );

  const results = await syncSchema(api, { projectId: project.id, environmentKey: environment.api_key, schema });
  log(`Flags: ${results.map((r) => `${r.name}=${r.action}`).join(", ")}`);

  await ensureSegments(api, { projectId: project.id, environment, schema });

  const serverKey = await ensureServerKey(api, environment.api_key, existing.FLAGSMITH_SERVER_KEY);
  const webhookSecret = existing.FLAGSMITH_WEBHOOK_SECRET || crypto.randomBytes(24).toString("hex");
  await ensureWebhook(api, environment.api_key, webhookSecret);

  const values = {
    FLAGSMITH_HOST_URL: cfg.hostUrl,
    FLAGSMITH_API_URL: `${cfg.hostUrl.replace(/\/+$/, "")}/api/v1/`,
    FLAGSMITH_ADMIN_EMAIL: admin.email,
    FLAGSMITH_ADMIN_PASSWORD: admin.password,
    FLAGSMITH_API_TOKEN: admin.token,
    FLAGSMITH_ORGANISATION_ID: org.id,
    FLAGSMITH_PROJECT_ID: project.id,
    FLAGSMITH_ENVIRONMENT_ID: environment.id,
    FLAGSMITH_ENVIRONMENT_KEY: environment.api_key,
    // Client-side key: public by design, used by the browser SDK.
    FLAGSMITH_CLIENT_KEY: environment.api_key,
    VITE_FLAGSMITH_CLIENT_KEY: environment.api_key,
    // Server-side key: required for local evaluation in every backend.
    FLAGSMITH_SERVER_KEY: serverKey,
    // Organisation master API key for the Management API (bootstrap + CLI).
    ADMIN_API_TOKEN: adminApiToken,
    FLAGSMITH_WEBHOOK_SECRET: webhookSecret,
  };

  persist(values);
  log(`Wrote keys to ${[cfg.envFile, cfg.projectEnvFile, cfg.configFile].filter(Boolean).join(" and ")}`);

  log("Done ✔");
  log(`  Flagsmith dashboard: ${cfg.hostUrl}  (login: ${admin.email} / see FLAGSMITH_ADMIN_PASSWORD in .env)`);
}

main().catch((err) => {
  console.error(`[bootstrap] FAILED: ${err.message}`);
  process.exit(1); // compose `restart: on-failure` retries
});
