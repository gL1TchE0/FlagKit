/**
 * One place that turns "userId?" into the AGENTS.md §3.2 flags payload.
 */
const flagsmith = require("./flagsmith");
const { findUser } = require("./users");

/** Normalises the optional userId query param ("" / "anonymous" mean none). */
function parseUserId(raw) {
  const id = typeof raw === "string" ? raw.trim() : "";
  return id && id !== "anonymous" && id !== "null" ? id : null;
}

async function evaluateForUser(userId) {
  let traits = {};
  if (userId) {
    const user = await findUser(userId);
    traits = user?.traits ?? {};
  }
  const { source, flags } = await flagsmith.evaluate(userId, traits);
  return { source, evaluatedAt: Date.now(), userId, flags };
}

module.exports = { evaluateForUser, parseUserId };
