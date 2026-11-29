/**
 * Loads shared/flags.schema.json and converts schema values to the string
 * form Flagsmith stores (`feature_state_value`).
 */
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_PATH = process.env.PROJECT_DIR
  ? path.resolve(__dirname, "../../", process.env.PROJECT_DIR, "flags.schema.json")
  : path.resolve(__dirname, "../../shared/flags.schema.json");
const SCHEMA_PATH = process.env.FLAGKIT_SCHEMA_PATH || DEFAULT_PATH;
const VALID_TYPES = new Set(["string", "boolean", "number", "json"]);

function loadSchema(file = SCHEMA_PATH) {
  if (!fs.existsSync(file)) {
    const fallback = path.resolve(__dirname, "../../shared/flags.schema.json");
    if (fs.existsSync(fallback)) file = fallback;
  }
  const schema = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const [name, def] of Object.entries(schema)) {
    if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Invalid flag name "${name}" (use lower_snake_case)`);
    if (!VALID_TYPES.has(def.type)) throw new Error(`Flag "${name}" has unknown type "${def.type}"`);
    if (typeof def.defaultEnabled !== "boolean") throw new Error(`Flag "${name}" needs a boolean defaultEnabled`);
    if (def.type === "number" && typeof def.defaultValue !== "number") throw new Error(`Flag "${name}" is a number but defaultValue isn't`);
  }
  return schema;
}

/** Schema default -> Flagsmith remote-config string (null = no value). */
function toFlagsmithValue(def) {
  if (def.type === "boolean" || def.defaultValue === null || def.defaultValue === undefined) return null;
  if (def.type === "json") return JSON.stringify(def.defaultValue);
  return String(def.defaultValue);
}

module.exports = { loadSchema, toFlagsmithValue, SCHEMA_PATH };
