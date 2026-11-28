/**
 * FlagKit MERN backend: MINIMAL ("Blank Canvas") mode.
 *
 * Just the wiring you need to start building:
 *   GET  /api/health              MongoDB + Flagsmith connection status
 *   GET  /api/flags               `demo_feature` via server-side local evaluation
 *   GET  /api/flags/stream        SSE: tells the browser when flags change
 *   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh -> SSE
 *
 * start.sh copies this file to server.js when you pick "Minimal".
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
app.use(express.json({ verify: (req, res, buf) => (req.rawBody = buf) }));

app.use("/api", require("./routes/health"));
app.use("/api", require("./routes/flags"));
app.use("/api", require("./routes/webhook"));

// Your routes go here, e.g.:
//   const requireFlag = require("./middleware/requireFlag");
//   app.get("/api/beta", requireFlag("demo_feature"), (req, res) => res.json({ hello: "beta" }));

app.use((req, res) => res.status(404).json({ error: "Not found" }));

flagsmith.on("change", ({ trigger }) => sseHub.broadcast({ trigger }));

app.listen(config.port, () => {
  console.log(`[http] FlagKit MERN (minimal) listening on http://localhost:${config.port}`);
  flagsmith.start();
  connectWithRetry();
});
