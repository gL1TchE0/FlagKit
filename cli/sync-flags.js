#!/usr/bin/env node
/**
 * npm run flags:sync [-- --reset] [-- --dry-run]
 *
 * Pushes shared/flags.schema.json -> self-hosted Flagsmith:
 *   - creates features that don't exist yet (with default enabled/value)
 *   - keeps descriptions in sync
 *   - --reset   also resets each flag's environment state to the schema defaults
 *   - --dry-run shows what would change without writing
 * Flags that exist only in Flagsmith are reported, never deleted.
 */
const { connect, printTable } = require("./lib/context");
const { loadSchema, SCHEMA_PATH } = require("./lib/schema");
const { syncSchema } = require("./lib/sync");

async function main() {
  const args = new Set(process.argv.slice(2));
  const reset = args.has("--reset");
  const dryRun = args.has("--dry-run");

  const schema = loadSchema();
  const { api, hostUrl, projectId, environmentKey } = await connect();

  console.log(`Syncing ${Object.keys(schema).length} flags from ${SCHEMA_PATH}`);
  console.log(`  -> ${hostUrl} (project ${projectId}, environment ${environmentKey})${dryRun ? "  [dry run]" : ""}\n`);

  const results = await syncSchema(api, { projectId, environmentKey, schema, reset, dryRun });
  printTable(results);

  const created = results.filter((r) => r.action === "created").length;
  const updated = results.filter((r) => r.action === "updated").length;
  console.log(`\n${dryRun ? "Would create" : "Created"} ${created}, ${dryRun ? "would update" : "updated"} ${updated}.`);
}

main().catch((err) => {
  console.error(`\nflags:sync failed: ${err.message}`);
  process.exit(1);
});
