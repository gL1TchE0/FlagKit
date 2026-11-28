"""
FlagKit Python (FastAPI): MINIMAL ("Blank Canvas") mode.

  GET  /api/health              Flagsmith connection status
  GET  /api/flags               `demo_feature` via server-side local evaluation
  POST /api/flagsmith/webhook   Flagsmith webhook -> refresh the in-memory cache

start.sh copies this file to main.py when you pick "Minimal".
"""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from flagkit import FlagService, signature_valid

logging.basicConfig(level=logging.INFO, format="[%(name)s] %(message)s")

flags = FlagService()


@asynccontextmanager
async def lifespan(app):
    flags.start()
    yield


app = FastAPI(title="FlagKit Python minimal", lifespan=lifespan)


@app.get("/api/health")
def health():
    return {"status": "ok", "flagsmithConnected": flags.connected, "cacheLoadedAt": flags.cache_loaded_at}


@app.get("/api/flags")
def get_flags():
    evaluated = flags.evaluate()
    return {"source": evaluated["source"], "demo_feature": evaluated["flags"]["demo_feature"]["enabled"]}


@app.post("/api/flagsmith/webhook")
async def webhook(request: Request):
    if not signature_valid(await request.body(), request.headers.get("x-flagsmith-signature")):
        raise HTTPException(401, {"error": "Invalid webhook signature"})
    return {"ok": True, "refreshed": await run_in_threadpool(flags.refresh)}


# Your routes go here, e.g.:
# @app.get("/api/beta")
# def beta():
#     if not flags.evaluate()["flags"]["demo_feature"]["enabled"]:
#         raise HTTPException(403, "demo_feature is off")
#     return {"hello": "beta"}
