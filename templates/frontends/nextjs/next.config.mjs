import fs from "node:fs";
import path from "node:path";

/**
 * For local dev outside Docker: pick up the client-side key bootstrap wrote
 * to the project's .env (workspace/<project>/.env). Only public values are
 * exposed to the browser.
 */
function fromProjectEnv(key) {
  try {
    const text = fs.readFileSync(path.join(process.cwd(), "..", ".env"), "utf8");
    return text.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]?.trim();
  } catch {
    return undefined;
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false, // keep demos clean
  env: {
    NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY: process.env.NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY || fromProjectEnv("FLAGSMITH_CLIENT_KEY") || "",
  },
};

export default nextConfig;
