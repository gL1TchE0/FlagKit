/**
 * Reusable Express route guard backed by server-side local evaluation:
 *
 *   router.post("/notes", requireFlag("enable_notes_api"), handler)
 *
 * Responds 403 `{ error: "Feature disabled", flag }` when the flag is OFF,
 * otherwise exposes the evaluated flags as `req.flags` and continues.
 */
const { evaluateFlags } = require("../services/evaluation");

function requireFlag(flagName) {
  return async function requireFlagMiddleware(req, res, next) {
    const { flags } = await evaluateFlags();
    if (!flags[flagName]?.enabled) {
      return res.status(403).json({ error: "Feature disabled", flag: flagName });
    }
    req.flags = flags;
    return next();
  };
}

module.exports = requireFlag;
