const { Router } = require("express");
const { evaluateForUser, parseUserId } = require("../services/evaluation");
const sseHub = require("../services/sseHub");

const router = Router();

/** GET /api/flags?userId=: one-off local evaluation snapshot. */
router.get("/flags", async (req, res) => {
  res.json(await evaluateForUser(parseUserId(req.query.userId)));
});

/** GET /api/flags/stream?userId=: SSE stream of `flag_update` events. */
router.get("/flags/stream", async (req, res) => {
  await sseHub.addClient(req, res, parseUserId(req.query.userId));
});

module.exports = router;
