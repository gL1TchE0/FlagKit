/**
 * Helpers around the locked contract in shared/flags.schema.json:
 * offline defaults + type-safe coercion of values coming out of Flagsmith.
 */
const fs = require("node:fs");
const { getConfig } = require("../config");

const FLAG_SCHEMA = JSON.parse(fs.readFileSync(getConfig().schemaPath, "utf8"));

const clone = (v) => (v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v);

/** `{ name: { enabled, value } }` built purely from schema defaults. */
function getDefaultFlags() {
  return Object.fromEntries(
    Object.entries(FLAG_SCHEMA).map(([name, def]) => [name, { enabled: def.defaultEnabled, value: clone(def.defaultValue) }]),
  );
}

/**
 * Coerces a raw Flagsmith value to the schema type.
 * - json:    Flagsmith stores JSON as a string, so JSON.parse it (schema default on error)
 * - boolean: the flag's meaning is its `enabled` state, so the value is always null
 * - number:  Number(value), schema default if it isn't a finite number
 * - string:  stringify (Flagsmith auto-types "123" as an integer); empty means default
 * Flags not in the schema pass through untouched.
 */
function coerceValue(name, value) {
  const def = FLAG_SCHEMA[name];
  if (!def) return value ?? null;

  switch (def.type) {
    case "json": {
      if (value === null || value === undefined || value === "") return clone(def.defaultValue);
      if (typeof value !== "string") return value;
      try {
        return JSON.parse(value);
      } catch {
        console.warn(`[schema] "${name}" holds invalid JSON in Flagsmith, using schema default`);
        return clone(def.defaultValue);
      }
    }
    case "boolean":
      return null;
    case "number": {
      const n = typeof value === "number" ? value : Number(value);
      return value === null || value === undefined || value === "" || !Number.isFinite(n) ? def.defaultValue : n;
    }
    case "string":
      return value === null || value === undefined || value === "" ? def.defaultValue : String(value);
    default:
      return value ?? null;
  }
}

/** Converts a flagsmith-nodejs `Flags` object into the API's flag map. */
function toFlagMap(sdkFlags) {
  const result = getDefaultFlags();
  for (const flag of sdkFlags.allFlags()) {
    result[flag.featureName] = { enabled: Boolean(flag.enabled), value: coerceValue(flag.featureName, flag.value) };
  }
  return result;
}

module.exports = { FLAG_SCHEMA, getDefaultFlags, coerceValue, toFlagMap };
