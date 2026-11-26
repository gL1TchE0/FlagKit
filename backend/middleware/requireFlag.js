/**
 * Reusable Express route guard:
 *
 *   router.get("/analytics", requireFlag("pro_analytics"), handler)
 *
 * Evaluates flags locally for the caller (`?userId=` or `X-User-Id` header).
 * Responds 403 `{ error: "Feature disabled", flag }` when the flag is OFF,
 * otherwise exposes the evaluation as `req.flags` and continues.
 */
const { evaluateForUser, parseUserId } = require("../services/evaluation");

function requireFlag(flagName) {
  return async function requireFlagMiddleware(req, res, next) {
    const userId = parseUserId(req.query.userId ?? req.get("x-user-id"));
    const evaluation = await evaluateForUser(userId);
    if (!evaluation.flags[flagName]?.enabled) {
      return res.status(403).json({ error: "Feature disabled", flag: flagName });
    }
    req.userId = userId;
    req.flags = evaluation;
    return next();
  };
}

module.exports = requireFlag;
