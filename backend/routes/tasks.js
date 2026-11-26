/**
 * Sample MongoDB CRUD. POST enforces the live `app_config.maxItems` limit
 * (evaluated per user via Flagsmith local evaluation).
 */
const { Router } = require("express");
const Task = require("../models/Task");
const { isMongoConnected } = require("../db");
const { evaluateForUser, parseUserId } = require("../services/evaluation");
const { FLAG_SCHEMA } = require("../lib/schema");

const router = Router();

function requireMongo(req, res, next) {
  if (isMongoConnected()) return next();
  return res.status(503).json({ error: "MongoDB unavailable, retrying in the background" });
}

const toPublic = (t) => ({ _id: t._id, id: t._id, title: t.title, completed: t.completed, userId: t.userId, createdAt: t.createdAt });

/** GET /api/tasks?userId= */
router.get("/tasks", requireMongo, async (req, res) => {
  const userId = parseUserId(req.query.userId) ?? "anonymous";
  const tasks = await Task.find({ userId }).sort({ createdAt: 1 });
  res.json(tasks.map(toPublic));
});

/** POST /api/tasks  { title, userId? } */
router.post("/tasks", requireMongo, async (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  if (!title) return res.status(400).json({ error: "title is required" });

  const userId = parseUserId(req.body?.userId ?? req.query.userId);
  const { flags } = await evaluateForUser(userId);
  const configured = flags.app_config?.value?.maxItems;
  const maxItems = Number.isInteger(configured) && configured >= 0 ? configured : FLAG_SCHEMA.app_config.defaultValue.maxItems;

  const owner = userId ?? "anonymous";
  const count = await Task.countDocuments({ userId: owner });
  if (count >= maxItems) {
    return res.status(403).json({ error: `Task limit reached (app_config.maxItems = ${maxItems})`, flag: "app_config", maxItems });
  }

  const task = await Task.create({ title, userId: owner });
  res.status(201).json(toPublic(task));
});

module.exports = router;
