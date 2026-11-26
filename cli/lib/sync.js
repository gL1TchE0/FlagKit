/**
 * Pushes shared/flags.schema.json into a Flagsmith project (create missing
 * features, keep descriptions in sync, optionally reset values).
 */
const { toFlagsmithValue } = require("./schema");

/**
 * @param {import("./flagsmithApi").FlagsmithApi} api
 * @param {{ projectId:number, environmentKey:string, schema:object, reset?:boolean, dryRun?:boolean }} opts
 * @returns {Promise<Array<{ name:string, action:string, detail?:string }>>}
 */
async function syncSchema(api, { projectId, environmentKey, schema, reset = false, dryRun = false }) {
  const existing = new Map((await api.listFeatures(projectId)).map((f) => [f.name, f]));
  const results = [];

  for (const [name, def] of Object.entries(schema)) {
    const value = toFlagsmithValue(def);
    const feature = existing.get(name);

    if (!feature) {
      if (!dryRun) {
        await api.createFeature(projectId, { name, defaultEnabled: def.defaultEnabled, initialValue: value, description: def.description });
      }
      results.push({ name, action: "created", detail: `enabled=${def.defaultEnabled}${value !== null ? ` value=${value}` : ""}` });
      continue;
    }

    const changes = [];
    if ((feature.description || "") !== (def.description || "")) {
      if (!dryRun) await api.updateFeature(projectId, feature.id, { description: def.description });
      changes.push("description");
    }

    if (reset && environmentKey) {
      const states = await api.listFeatureStates(environmentKey, feature.id);
      const envState = states.find((s) => s.feature_segment === null && s.identity === null);
      if (envState) {
        const current = envState.feature_state_value ?? null;
        if (envState.enabled !== def.defaultEnabled || (value !== null && String(current) !== value)) {
          if (!dryRun) await api.updateFeatureState(environmentKey, envState.id, { enabled: def.defaultEnabled, value: value ?? undefined });
          changes.push("reset to schema defaults");
        }
      }
    }

    results.push({ name, action: changes.length ? "updated" : "unchanged", detail: changes.join(", ") || undefined });
  }

  // Flags living only in Flagsmith are reported, never deleted.
  for (const name of existing.keys()) {
    if (!schema[name]) results.push({ name, action: "remote-only", detail: "exists in Flagsmith but not in the schema" });
  }
  return results;
}

module.exports = { syncSchema };
