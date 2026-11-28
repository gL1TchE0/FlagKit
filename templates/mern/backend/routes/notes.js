/**
 * Notes API (Full Showcase).
 *   GET  /api/notes   list notes
 *   POST /api/notes   { text }  guarded by `enable_notes_api` (boolean kill-switch)
 *                     and validated against `max_note_length` (number flag)
 */
const { Router } = require("express");
const Note = require("../models/Note");
const requireFlag = require("../middleware/requireFlag");
const { isMongoConnected } = require("../db");
const { FLAG_SCHEMA } = require("../lib/schema");

const router = Router();

function requireMongo(req, res, next) {
  if (isMongoConnected()) return next();
  return res.status(503).json({ error: "MongoDB unavailable, retrying in the background" });
}

router.get("/notes", requireMongo, async (req, res) => {
  const notes = await Note.find().sort({ createdAt: -1 }).limit(50);
  res.json(notes.map((n) => n.toPublic()));
});

router.post("/notes", requireFlag("enable_notes_api"), requireMongo, async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  if (!text) return res.status(400).json({ error: "text is required" });

  const configured = req.flags.max_note_length?.value;
  const maxLength = Number.isFinite(configured) && configured > 0 ? configured : FLAG_SCHEMA.max_note_length.defaultValue;
  if (text.length > maxLength) {
    return res.status(422).json({ error: `Note is too long (${text.length}/${maxLength})`, flag: "max_note_length", maxLength });
  }

  const note = await Note.create({ text });
  res.status(201).json(note.toPublic());
});

module.exports = router;
