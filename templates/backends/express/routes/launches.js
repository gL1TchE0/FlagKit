/**
 * Mission Control API (Full Showcase).
 *   POST /api/launch     { mission, role }  ignition: guarded by `launch_enabled`
 *                        (boolean kill-switch, checked at T-0 by server-side
 *                        local evaluation; the countdown is `countdown_seconds`)
 *   GET  /api/launches   mission log (latest first)
 */
const { Router } = require("express");
const Launch = require("../models/Launch");
const requireFlag = require("../middleware/requireFlag");
const { isMongoConnected } = require("../db");
const { FLAG_SCHEMA } = require("../lib/schema");

const router = Router();

function requireMongo(req, res, next) {
  if (isMongoConnected()) return next();
  return res.status(503).json({ error: "MongoDB unavailable, retrying in the background" });
}

router.get("/launches", requireMongo, async (req, res) => {
  const launches = await Launch.find().sort({ createdAt: -1 }).limit(10);
  res.json(launches.map((l) => l.toPublic()));
});

router.post("/launch", requireFlag("launch_enabled"), requireMongo, async (req, res) => {
  const mission = String(req.body?.mission ?? "").trim().slice(0, 60) || FLAG_SCHEMA.mission_name.defaultValue;
  const role = req.body?.role === "crew" ? "crew" : "visitor";
  // countdown_seconds OFF = instant launch (0); otherwise its numeric value.
  const configured = req.flags.countdown_seconds?.value;
  const countdownSeconds = !req.flags.countdown_seconds?.enabled
    ? 0
    : Number.isFinite(configured)
      ? configured
      : FLAG_SCHEMA.countdown_seconds.defaultValue;

  const launch = await Launch.create({ mission, countdownSeconds, role });
  res.status(201).json(launch.toPublic());
});

module.exports = router;
