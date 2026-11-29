/**
 * FlagKit frontend helpers: the whole Flagsmith integration lives here.
 *
 * 1. The official `flagsmith` browser SDK evaluates flags with the
 *    client-side key (VITE_FLAGSMITH_CLIENT_KEY), falling back to the
 *    defaults in shared/flags.schema.json when Flagsmith is unreachable.
 * 2. `onHotReload()` listens to the backend's SSE stream. When Flagsmith fires
 *    its webhook, the backend pushes `flag_update`, and we re-fetch the
 *    client-side flags, so the UI updates with no polling and no refresh.
 */
import flagsmith from "flagsmith";
import schema from "@shared/flags.schema.json";

export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:4000").replace(/\/+$/, "");
const FLAGSMITH_API = import.meta.env.VITE_FLAGSMITH_API_URL || "http://localhost:8000/api/v1/";
const CLIENT_KEY = import.meta.env.VITE_FLAGSMITH_CLIENT_KEY;

// Offline fallbacks (Flagsmith stores JSON remote config as strings).
const defaultFlags = Object.fromEntries(
  Object.entries(schema).map(([name, def]) => [
    name,
    { enabled: def.defaultEnabled, value: def.type === "json" ? JSON.stringify(def.defaultValue) : def.defaultValue },
  ]),
);

export { flagsmith };

/** Starts the SDK. Resolves to true if live flags were loaded from Flagsmith. */
export async function initFlagsmith(onChange) {
  if (!CLIENT_KEY) console.warn("[flagkit] VITE_FLAGSMITH_CLIENT_KEY not set: using schema defaults");
  try {
    await flagsmith.init({
      environmentID: CLIENT_KEY || "offline",
      api: FLAGSMITH_API,
      defaultFlags,
      preventFetch: !CLIENT_KEY,
      onChange,
    });
    return Boolean(CLIENT_KEY);
  } catch (err) {
    console.warn("[flagkit] Flagsmith unreachable, using schema defaults:", err?.message || err);
    return false;
  }
}

/** Reads a JSON remote-config flag, falling back to the schema default. */
export function getJson(name) {
  return flagsmith.getValue(name, { json: true, fallback: schema[name]?.defaultValue }) ?? schema[name]?.defaultValue;
}

/**
 * Subscribes to the backend SSE stream. On each `flag_update` the client
 * SDK refetches, then `onUpdate({ backendFlags, latencyMs, trigger })` runs.
 * `latencyMs` = webhook received by backend -> flags refreshed in the browser.
 * Returns an unsubscribe function.
 */
export function onHotReload(onUpdate, onStatus = () => {}) {
  const source = new EventSource(`${API_URL}/api/flags/stream`);
  source.onopen = () => onStatus(true);
  source.onerror = () => onStatus(false); // EventSource reconnects by itself
  source.addEventListener("flag_update", async (event) => {
    const payload = JSON.parse(event.data);
    if (payload.trigger !== "connect") await flagsmith.getFlags().catch(() => {});
    onUpdate({
      backendFlags: payload.flags,
      trigger: payload.trigger,
      latencyMs: payload.trigger === "connect" ? null : Date.now() - payload.serverTimestamp,
    });
  });
  return () => source.close();
}
