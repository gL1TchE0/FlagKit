/**
 * Turns the local-evaluation result into the API's flags payload.
 * The backend evaluates environment-level flags (the frontend SDK handles
 * per-user identity flags directly).
 */
const flagsmith = require("./flagsmith");

async function evaluateFlags() {
  const { source, flags } = await flagsmith.evaluate(null);
  return { source, evaluatedAt: Date.now(), flags };
}

module.exports = { evaluateFlags };
