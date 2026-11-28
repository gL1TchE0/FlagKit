"""
FlagKit Python (FastAPI): FULL SHOWCASE mode.

  GET  /api/health              Flagsmith + store status
  GET  /api/flags               server-side local evaluation snapshot
  GET  /api/flags/stream        SSE: pushes `flag_update` on every change
  POST /api/flagsmith/webhook   Flagsmith webhook -> refresh cache -> SSE
  GET  /api/notes               list notes (in-memory store)
  POST /api/notes               guarded by `enable_notes_api`, validated by `max_note_length`

start.sh copies this file to main.py when you pick "Full Showcase".
"""

import json
import logging
import time
from contextlib import asynccontextmanager
from itertools import count

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

from flagkit import SCHEMA, FlagService, SSEHub, changed_flag_name, config, signature_valid

logging.basicConfig(level=logging.INFO, format="[%(name)s] %(message)s")

flags = FlagService()
hub = SSEHub(flags)


@asynccontextmanager
async def lifespan(app):
    flags.start()
    yield


app = FastAPI(title="FlagKit Python showcase", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=config("CORS_ORIGIN", "http://localhost:5173").split(","), allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    """Return `{ "error": ..., "flag": ... }` like the other stacks, not FastAPI's `{ "detail": ... }`."""
    return JSONResponse(exc.detail if isinstance(exc.detail, dict) else {"error": exc.detail}, status_code=exc.status_code)


notes: list[dict] = []
note_ids = count(1)


def require_flag(name: str):
    """Reusable route guard: 403 unless the flag is ON (server-side local evaluation)."""

    def guard():
        evaluated = flags.evaluate()["flags"]
        if not evaluated.get(name, {}).get("enabled"):
            raise HTTPException(403, {"error": "Feature disabled", "flag": name})
        return evaluated

    return guard


@app.get("/api/health")
def health():
    return {"status": "ok", "flagsmithConnected": flags.connected, "databaseConnected": True, "cacheLoadedAt": flags.cache_loaded_at}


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
    changed = changed_flag_name(json.loads(body or b"{}"))
    refreshed = await run_in_threadpool(flags.refresh)
    clients = hub.broadcast(trigger="webhook", changed_flag=changed, server_timestamp=received_at)
    logging.getLogger("webhook").info("%s: refreshed=%s, pushed to %s client(s)", changed, refreshed, clients)
    return {"ok": True, "refreshed": refreshed, "changedFlag": changed, "clients": clients}


class NoteIn(BaseModel):
    text: str


@app.get("/api/notes")
def list_notes():
    return list(reversed(notes))


@app.post("/api/notes", status_code=201)
def create_note(note: NoteIn, evaluated: dict = Depends(require_flag("enable_notes_api"))):
    text = note.text.strip()
    if not text:
        raise HTTPException(400, {"error": "text is required"})
    max_length = evaluated["max_note_length"]["value"] or SCHEMA["max_note_length"]["defaultValue"]
    if len(text) > max_length:
        raise HTTPException(422, {"error": f"Note is too long ({len(text)}/{max_length})", "flag": "max_note_length"})
    created = {"id": next(note_ids), "text": text, "createdAt": int(time.time() * 1000)}
    notes.append(created)
    return created
