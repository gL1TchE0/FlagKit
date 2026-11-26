/**
 * Flagsmith local-evaluation service.
 *
 * - Uses flagsmith-nodejs with `enableLocalEvaluation: true`: the whole
 *   environment document (flags + segments) is cached in RAM and every
 *   evaluation runs in-process (no network hop per request).
 * - Requires a *server-side* environment key (`ser.…`). The key is read from
 *   the shared env file, so the service waits patiently until the bootstrap
 *   container has written it.
 * - `refreshFromWebhook()` is called by POST /api/flagsmith/webhook to pull the
 *   new environment document immediately.
 * - Emits `change` when the environment changes outside a webhook (background
 *   poll, or Flagsmith coming back online) so SSE clients are always in sync.
 * - If Flagsmith has never been reachable, evaluation falls back to
 *   shared/flags.schema.json defaults (`source: "offline_fallback"`). Once an
 *   environment has been cached, flags keep evaluating from RAM even if
 *   Flagsmith later goes down.
 */
const { EventEmitter } = require("node:events");
const { Flagsmith } = require("flagsmith-nodejs");
const { getConfig } = require("../config");
const { getDefaultFlags, toFlagMap } = require("../lib/schema");

const CONFIG_POLL_MS = 5000;
const RETRY_DELAYS_MS = [2000, 4000, 8000, 15000, 30000];

/** Quiet logger for the SDK: one line per failure instead of stack traces. */
const sdkLogger = {
  error: (err, msg) => console.warn(`[flagsmith] ${msg || "error"}: ${err?.message || err}`),
  warn: (obj, msg) => console.warn(`[flagsmith] ${msg || obj}`),
  info: () => {},
  debug: () => {},
};

class FlagsmithService extends EventEmitter {
  client = null;
  serverKey = null;
  apiUrl = null;
  connected = false; // last environment fetch succeeded
  cacheLoadedAt = null; // Date of last successful environment fetch
  lastError = null;
  fingerprint = null;
  webhookRefreshes = 0; // >0 while a webhook refresh is running (it broadcasts itself)
  retryAttempt = 0;
  retryTimer = null;

  start() {
    this.syncConfig();
    this.configTimer = setInterval(() => this.syncConfig(), CONFIG_POLL_MS);
    this.configTimer.unref();
  }

  /** (Re)creates the SDK client whenever the key or API URL changes. */
  syncConfig() {
    const { flagsmithServerKey: key, flagsmithApiUrl: apiUrl, flagsmithRefreshSeconds } = getConfig();
    if (key === this.serverKey && apiUrl === this.apiUrl) return;

    this.client?.close();
    clearTimeout(this.retryTimer);
    this.client = null;
    this.serverKey = key;
    this.apiUrl = apiUrl;
    this.cacheLoadedAt = null;
    this.fingerprint = null;
    this.setConnected(false, key ? null : "Waiting for FLAGSMITH_SERVER_KEY (run bootstrap)");

    if (!key) {
      console.log("[flagsmith] No FLAGSMITH_SERVER_KEY yet; serving schema defaults until bootstrap writes one");
      return;
    }
    if (!key.startsWith("ser.")) {
      console.warn("[flagsmith] FLAGSMITH_SERVER_KEY should be a server-side key (ser.…); local evaluation needs it");
    }

    console.log(`[flagsmith] Local evaluation client -> ${apiUrl}`);
    this.client = new Flagsmith({
      environmentKey: key,
      apiUrl,
      enableLocalEvaluation: true,
      environmentRefreshIntervalSeconds: flagsmithRefreshSeconds, // safety net if a webhook is missed
      requestTimeoutSeconds: 5,
      retries: 1,
      enableAnalytics: false,
      logger: sdkLogger,
      onEnvironmentChange: (error, environment) => this.handleEnvironmentChange(error, environment),
    });
    this.client.updateEnvironment(); // initial load (errors arrive via onEnvironmentChange)
  }

  handleEnvironmentChange(error, environment) {
    if (error) {
      this.setConnected(false, error.message);
      this.scheduleRetry();
      return;
    }

    const wasConnected = this.connected;
    this.retryAttempt = 0;
    this.cacheLoadedAt = new Date();
    this.setConnected(true, null);

    const fingerprint = fingerprintOf(environment);
    const changed = fingerprint !== this.fingerprint;
    this.fingerprint = fingerprint;

    if (this.webhookRefreshes > 0) return; // the webhook route broadcasts with richer context
    if (!wasConnected) this.emit("change", { trigger: "flagsmith_connected" });
    else if (changed) this.emit("change", { trigger: "poll" });
  }

  /** Faster reconnects than the SDK's poll interval while Flagsmith is down. */
  scheduleRetry() {
    clearTimeout(this.retryTimer);
    const client = this.client;
    const delay = RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)];
    this.retryAttempt += 1;
    this.retryTimer = setTimeout(() => {
      if (client && client === this.client && !this.connected) client.updateEnvironment();
    }, delay);
    this.retryTimer.unref();
  }

  setConnected(connected, error) {
    const changed = connected !== this.connected;
    this.connected = connected;
    this.lastError = error;
    if (changed) console.log(`[flagsmith] ${connected ? "Connected: environment cached in RAM" : `Disconnected (${error})`}`);
  }

  /**
   * Called by the webhook route: refresh the in-memory environment right now.
   * If a background poll was already in flight, `updateEnvironment()` just
   * awaits that fetch, which may predate the change, so we fetch once more.
   */
  async refreshFromWebhook() {
    if (!this.client) return false;
    this.webhookRefreshes += 1;
    try {
      const pollInFlight = Boolean(this.client.environmentPromise);
      await this.client.updateEnvironment();
      if (pollInFlight) await this.client.updateEnvironment();
    } finally {
      this.webhookRefreshes -= 1;
    }
    return this.connected;
  }

  /**
   * Evaluates all flags locally.
   * @param {string|null} identifier  identity (MongoDB userId) or null for environment flags
   * @param {object} traits           identity traits used by segment rules
   */
  async evaluate(identifier, traits = {}) {
    if (this.client && this.cacheLoadedAt) {
      try {
        const flags = identifier
          ? await this.client.getIdentityFlags(identifier, traits)
          : await this.client.getEnvironmentFlags();
        return { source: "local_cache", flags: toFlagMap(flags) };
      } catch (err) {
        console.warn(`[flagsmith] Local evaluation failed, using schema defaults: ${err.message}`);
      }
    }
    return { source: "offline_fallback", flags: getDefaultFlags() };
  }

  status() {
    return {
      flagsmithConnected: this.connected,
      cacheLoadedAt: this.cacheLoadedAt ? this.cacheLoadedAt.toISOString() : null,
      lastError: this.lastError,
    };
  }
}

/** Cheap change detector over the environment document. */
function fingerprintOf(environment) {
  try {
    return JSON.stringify(environment);
  } catch {
    return String(Date.now());
  }
}

module.exports = new FlagsmithService();
