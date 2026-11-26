const { Router } = require("express");
const flagsmith = require("../services/flagsmith");
const { isMongoConnected } = require("../db");
const { clientCount } = require("../services/sseHub");

const router = Router();

/** GET /api/health */
router.get("/health", (req, res) => {
  const { flagsmithConnected, cacheLoadedAt, lastError } = flagsmith.status();
  res.json({
    status: "ok",
    flagsmithConnected,
    mongoConnected: isMongoConnected(),
    cacheLoadedAt,
    // Extra, non-breaking fields for debugging:
    sseClients: clientCount(),
    flagsmithError: lastError,
  });
});

module.exports = router;
