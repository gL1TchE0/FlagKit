/**
 * POST /api/flagsmith/webhook
 *
 * Flagsmith (environment webhook) calls this on every flag change. We:
 *   1. optionally verify the X-Flagsmith-Signature HMAC (if a secret is set)
 *   2. `await flagsmith.updateEnvironment()` to refresh the RAM cache
 *   3. broadcast `flag_update` to every SSE client
 *
 * `serverTimestamp` is the moment the webhook arrived, so the frontend's
 * `Date.now() - serverTimestamp` measures webhook -> refresh -> SSE -> UI.
 */
const crypto = require("node:crypto");
const { Router } = require("express");
const flagsmith = require("../services/flagsmith");
const sseHub = require("../services/sseHub");
const { getConfig } = require("../config");

const router = Router();

function signatureValid(req, secret) {
  const received = req.get("x-flagsmith-signature");
  if (!received || !req.rawBody) return false;
  const expected = crypto.createHmac("sha256", secret).update(req.rawBody).digest("hex");
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Flag name from Flagsmith's FLAG_UPDATED / FLAG_DELETED payloads. */
function changedFlagName(body) {
  const data = body?.data ?? {};
  return data.new_state?.feature?.name ?? data.previous_state?.feature?.name ?? data.feature?.name ?? null;
}

router.post("/flagsmith/webhook", async (req, res) => {
  const serverTimestamp = Date.now();
  const { webhookSecret } = getConfig();
  if (webhookSecret && !signatureValid(req, webhookSecret)) {
    return res.status(401).json({ error: "Invalid webhook signature" });
  }

  const changedFlag = changedFlagName(req.body);
  const eventType = req.body?.event_type ?? null;

  const refreshed = await flagsmith.refreshFromWebhook();
  const clients = await sseHub.broadcast({ trigger: "webhook", changedFlag, eventType, serverTimestamp });

  const tookMs = Date.now() - serverTimestamp;
  console.log(`[webhook] ${eventType ?? "event"} ${changedFlag ?? "?"}: refreshed=${refreshed}, pushed to ${clients} SSE client(s) in ${tookMs}ms`);
  res.json({ ok: true, refreshed, changedFlag, clients, tookMs });
});

module.exports = router;
