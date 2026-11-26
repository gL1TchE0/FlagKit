// Offline fallback layer built from the locked shared contract
// (shared/flags.schema.json). Every flag the UI knows about is defined there.
import schema from "@shared/flags.schema.json";

export const FLAG_SCHEMA = schema;
export const FLAG_NAMES = Object.keys(schema);

/** Deep-ish clone so callers can never mutate the schema defaults. */
const clone = (v) => (v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v);

/** `{ flagName: { enabled, value } }` straight from the schema defaults. */
export function getDefaultFlags() {
  return Object.fromEntries(
    FLAG_NAMES.map((name) => [name, { enabled: schema[name].defaultEnabled, value: clone(schema[name].defaultValue) }]),
  );
}

/**
 * Flagsmith stores JSON remote config as strings. Parse when the schema says
 * `json`, falling back to the schema default on any parse error (AGENTS.md §4).
 */
function coerceValue(name, value) {
  const def = schema[name];
  if (!def) return value;
  if (def.type === "json") {
    if (value === null || value === undefined || value === "") return clone(def.defaultValue);
    if (typeof value === "string") {
      try {
        return JSON.parse(value);
      } catch {
        return clone(def.defaultValue);
      }
    }
    return value;
  }
  return value === undefined ? clone(def.defaultValue) : value;
}

/**
 * Normalises any server `flags` payload into a complete map: every schema flag
 * is present (missing ones take defaults), JSON values are parsed, and extra
 * flags created directly in Flagsmith are kept as-is.
 */
export function normalizeFlags(serverFlags) {
  const result = getDefaultFlags();
  if (!serverFlags || typeof serverFlags !== "object") return result;
  for (const [name, flag] of Object.entries(serverFlags)) {
    if (!flag || typeof flag !== "object") continue;
    result[name] = {
      enabled: Boolean(flag.enabled),
      value: coerceValue(name, flag.value),
    };
  }
  return result;
}
