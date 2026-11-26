/**
 * Server-Sent Events hub for GET /api/flags/stream.
 *
 * Each client is subscribed with its (optional) userId. On broadcast, flags
 * are evaluated once per distinct userId (local eval = microseconds) and
 * pushed as `event: flag_update` frames.
 */
const { evaluateForUser } = require("./evaluation");

const HEARTBEAT_MS = 20000;
const clients = new Set();

function writeEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function buildPayload(evaluation, { trigger, changedFlag = null, serverTimestamp, eventType = null }) {
  return {
    // Contract: `source: "live_sse"` on the stream; the evaluation origin is kept separately.
    source: "live_sse",
    evaluationSource: evaluation.source,
    trigger,
    eventType,
    serverTimestamp: serverTimestamp ?? Date.now(),
    changedFlag,
    userId: evaluation.userId,
    flags: evaluation.flags,
  };
}

/** Registers an SSE client and immediately sends it the current flags. */
async function addClient(req, res, userId) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // disable proxy buffering (nginx)
  });
  res.write("retry: 3000\n\n");

  const client = { res, userId };
  clients.add(client);
  req.on("close", () => clients.delete(client));

  const evaluation = await evaluateForUser(userId);
  if (!res.writableEnded) writeEvent(res, "flag_update", buildPayload(evaluation, { trigger: "connect" }));
}

/** Pushes fresh flags to every connected client. */
async function broadcast(meta) {
  const byUser = new Map();
  for (const client of clients) {
    const key = client.userId ?? "";
    if (!byUser.has(key)) byUser.set(key, []);
    byUser.get(key).push(client);
  }

  await Promise.all(
    [...byUser.entries()].map(async ([key, group]) => {
      const evaluation = await evaluateForUser(key || null);
      const payload = buildPayload(evaluation, meta);
      for (const { res } of group) if (!res.writableEnded) writeEvent(res, "flag_update", payload);
    }),
  );
  return clients.size;
}

// Comment frames keep proxies and browsers from timing out idle streams.
setInterval(() => {
  for (const { res } of clients) if (!res.writableEnded) res.write(": ping\n\n");
}, HEARTBEAT_MS).unref();

module.exports = { addClient, broadcast, clientCount: () => clients.size };
