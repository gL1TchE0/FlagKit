/**
 * FlagKit MERN backend: FULL SHOWCASE mode.
 *
 *   GET  /api/health              DB + Flagsmith status
 *   GET  /api/flags               server-side local evaluation snapshot
 *   GET  /api/flags/stream        SSE: pushes `flag_update` on every change
 *   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh RAM cache -> SSE
 *   POST /api/launch              ignition: guarded by `launch_enabled` (checked at T-0)
 *   GET  /api/launches            mission log (MongoDB)
 *
 * start.sh copies this file to server.js when you pick "Full Showcase".
 */
const express = require("express");
const cors = require("cors");
const { getConfig } = require("./config");
const { connectWithRetry } = require("./db");
const flagsmith = require("./services/flagsmith");
const sseHub = require("./services/sseHub");

const config = getConfig();
const app = express();

app.use(cors({ origin: config.corsOrigins }));
// Keep the raw body so webhook signatures can be verified.
app.use(express.json({ limit: "1mb", verify: (req, res, buf) => (req.rawBody = buf) }));

app.use("/api", require("./routes/health"));
app.use("/api", require("./routes/flags"));
app.use("/api", require("./routes/webhook"));
app.use("/api", require("./routes/launches"));

app.use((req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, req, res, next) => {
  console.error(`[http] ${req.method} ${req.path}:`, err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: "Internal server error" });
});

// Changes noticed outside a webhook (background poll, Flagsmith back online).
flagsmith.on("change", ({ trigger }) => sseHub.broadcast({ trigger }));

app.listen(config.port, () => {
  console.log(`[http] FlagKit MERN (Mission Control) listening on http://localhost:${config.port}`);
  flagsmith.start();
  connectWithRetry();
});

process.on("unhandledRejection", (err) => console.error("[process] Unhandled rejection:", err));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));
