/**
 * Server component: reads the project's flags.schema.json (offline defaults)
 * on the server and hands it to the client UI. start.sh copies
 * App.minimal.jsx or App.showcase.jsx to src/App.jsx.
 */
import fs from "node:fs";
import path from "node:path";
import App from "../src/App";

// Re-read the schema on every request so `npm run flags:pull` edits show up.
export const dynamic = "force-dynamic";

function loadSchema() {
  const candidates = [
    process.env.FLAGKIT_SCHEMA_PATH,
    path.join(process.cwd(), "flags.schema.json"),
    path.join(process.cwd(), "..", "flags.schema.json"), // workspace/<project>/flags.schema.json
  ].filter(Boolean);
  const file = candidates.find((f) => fs.existsSync(f));
  return file ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

export default function Page() {
  return <App schema={loadSchema()} />;
}
