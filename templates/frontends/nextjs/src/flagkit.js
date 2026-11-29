/**
 * FlagKit frontend helpers (Next.js): the whole Flagsmith integration lives here.
 *
 * 1. The official `flagsmith` browser SDK evaluates flags with the
 *    client-side key (NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY), falling back to the
 *    defaults in the project's flags.schema.json when Flagsmith is unreachable.
 *    (The schema is read on the server in app/page.jsx and passed in.)
 * 2. `onHotReload()` listens to the backend's SSE stream. When Flagsmith fires
 *    its webhook, the backend pushes `flag_update`, and we re-fetch the
 *    client-side flags, so the UI updates with no polling and no refresh.
 */
import flagsmith from "flagsmith";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, "");
const FLAGSMITH_API = process.env.NEXT_PUBLIC_FLAGSMITH_API_URL || "http://localhost:8000/api/v1/";
const CLIENT_KEY = process.env.NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY;

export { flagsmith };

/** Starts the SDK. Resolves to true if live flags were loaded from Flagsmith. */
export async function initFlagsmith(onChange, schema) {
  // Offline fallbacks (Flagsmith stores JSON remote config as strings).
  const defaultFlags = Object.fromEntries(
    Object.entries(schema).map(([name, def]) => [
      name,
      { enabled: def.defaultEnabled, value: def.type === "json" ? JSON.stringify(def.defaultValue) : def.defaultValue },
    ]),
  );
  if (!CLIENT_KEY) console.warn("[flagkit] NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY not set: using schema defaults");
  try {
    await flagsmith.init({ environmentID: CLIENT_KEY || "offline", api: FLAGSMITH_API, defaultFlags, preventFetch: !CLIENT_KEY, onChange });
    return Boolean(CLIENT_KEY);
  } catch (err) {
    console.warn("[flagkit] Flagsmith unreachable, using schema defaults:", err?.message || err);
    return false;
  }
}

/** Reads a JSON remote-config flag, falling back to the schema default. */
export function getJson(name, schema) {
  const fallback = schema[name]?.defaultValue;
  return flagsmith.getValue(name, { json: true, fallback }) ?? fallback;
}

/**
 * Subscribes to the backend SSE stream. On each `flag_update` the client
 * SDK refetches, then `onUpdate({ backendFlags, latencyMs, trigger })` runs.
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
