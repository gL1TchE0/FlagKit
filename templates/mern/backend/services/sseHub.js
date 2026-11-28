/**
 * Server-Sent Events hub for GET /api/flags/stream.
 * Every flag change is pushed to all browsers as `event: flag_update`.
 */
const { evaluateFlags } = require("./evaluation");

const HEARTBEAT_MS = 20000;
const clients = new Set();

function write(res, payload) {
  if (!res.writableEnded) res.write(`event: flag_update\ndata: ${JSON.stringify(payload)}\n\n`);
}

async function payloadFor({ trigger, changedFlag = null, serverTimestamp }) {
  const { source, flags } = await evaluateFlags();
  return { source: "live_sse", evaluationSource: source, trigger, changedFlag, serverTimestamp: serverTimestamp ?? Date.now(), flags };
}

/** Registers an SSE client and immediately sends it the current flags. */
async function addClient(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 3000\n\n");
  clients.add(res);
  req.on("close", () => clients.delete(res));
  write(res, await payloadFor({ trigger: "connect" }));
}

/** Pushes fresh flags to every connected client. Returns the client count. */
async function broadcast(meta) {
  if (!clients.size) return 0;
  const payload = await payloadFor(meta);
  for (const res of clients) write(res, payload);
  return clients.size;
}

// Comment frames keep proxies and browsers from timing out idle streams.
setInterval(() => {
  for (const res of clients) if (!res.writableEnded) res.write(": ping\n\n");
}, HEARTBEAT_MS).unref();

module.exports = { addClient, broadcast, clientCount: () => clients.size };
