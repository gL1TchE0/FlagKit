"""
FlagKit Python (FastAPI): MINIMAL ("Blank Canvas") mode.

  GET  /api/health              Flagsmith connection status
  GET  /api/flags               flags (`demo_feature`) via server-side local evaluation
  GET  /api/flags/stream        SSE: tells the browser when flags change (lights the bulb live)
  POST /api/flagsmith/webhook   Flagsmith webhook -> refresh the in-memory cache -> SSE

start.sh copies this file to main.py when you pick "Minimal".
"""

import json
import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from flagkit import FlagService, SSEHub, changed_flag_name, config, signature_valid

logging.basicConfig(level=logging.INFO, format="[%(name)s] %(message)s")

flags = FlagService()
hub = SSEHub(flags)


@asynccontextmanager
async def lifespan(app):
    flags.start()
    yield


app = FastAPI(title="FlagKit Python minimal", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=config("CORS_ORIGIN", "http://localhost:5173").split(","), allow_methods=["*"], allow_headers=["*"])


@app.get("/api/health")
def health():
    return {"status": "ok", "flagsmithConnected": flags.connected, "cacheLoadedAt": flags.cache_loaded_at}


@app.get("/api/flags")
def get_flags():
    return flags.evaluate()


@app.get("/api/flags/stream")
async def stream(request: Request):
    return StreamingResponse(hub.stream(request), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


@app.post("/api/flagsmith/webhook")
async def webhook(request: Request):
    received_at = int(time.time() * 1000)
    body = await request.body()
    if not signature_valid(body, request.headers.get("x-flagsmith-signature")):
        raise HTTPException(401, {"error": "Invalid webhook signature"})
    refreshed = await run_in_threadpool(flags.refresh)
    clients = hub.broadcast(trigger="webhook", changed_flag=changed_flag_name(json.loads(body or b"{}")), server_timestamp=received_at)
    return {"ok": True, "refreshed": refreshed, "clients": clients}


# Your routes go here, e.g.:
# @app.get("/api/beta")
# def beta():
#     if not flags.evaluate()["flags"]["demo_feature"]["enabled"]:
#         raise HTTPException(403, "demo_feature is off")
#     return {"hello": "beta"}
