/**
 * FlagKit MERN backend: Express + MongoDB + Flagsmith local evaluation +
 * webhook -> SSE hub. See AGENTS.md §3.2 for the API contract.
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
app.use("/api", require("./routes/users"));
app.use("/api", require("./routes/flags"));
app.use("/api", require("./routes/webhook"));
app.use("/api", require("./routes/tasks"));
app.use("/api", require("./routes/analytics"));

app.use((req, res) => res.status(404).json({ error: "Not found" }));
// Express 5 forwards rejected async handlers here.
app.use((err, req, res, next) => {
  console.error(`[http] ${req.method} ${req.path}:`, err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : "Internal server error" });
});

// Changes noticed outside a webhook (background poll, Flagsmith coming back
// online) are pushed to SSE clients too.
flagsmith.on("change", ({ trigger }) => {
  sseHub.broadcast({ trigger }).then((n) => n && console.log(`[sse] ${trigger}: pushed to ${n} client(s)`));
});

app.listen(config.port, () => {
  console.log(`[http] FlagKit backend listening on http://localhost:${config.port}`);
  flagsmith.start();
  connectWithRetry();
});

process.on("unhandledRejection", (err) => console.error("[process] Unhandled rejection:", err));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));
