const { Router } = require("express");
const { evaluateFlags } = require("../services/evaluation");
const sseHub = require("../services/sseHub");

const router = Router();

/** GET /api/flags: one-off local-evaluation snapshot. */
router.get("/flags", async (req, res) => {
  res.json(await evaluateFlags());
});

/** GET /api/flags/stream: SSE stream of `flag_update` events. */
router.get("/flags/stream", async (req, res) => {
  await sseHub.addClient(req, res);
});

module.exports = router;
