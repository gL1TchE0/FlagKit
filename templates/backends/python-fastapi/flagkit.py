"""
FlagKit helpers for FastAPI: Flagsmith local evaluation + webhook -> SSE.

- Uses the official `flagsmith` Python SDK with enable_local_evaluation=True,
  so flags are evaluated in-process from a cached environment document.
- Needs the server-side key (ser.…). It is read from the shared env file and
  picked up as soon as bootstrap writes it, so the app never blocks on it.
- Falls back to shared/flags.schema.json defaults until the first fetch.
"""

import asyncio
import hashlib
import hmac
import json
import logging
import os
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from flagsmith import Flagsmith

log = logging.getLogger("flagkit")

# This file lives at workspace/<project>/backend/ (or /app inside Docker).
# The project's .env and flags.schema.json sit next to it or one level up;
# the repo's shared/flags.schema.json is the last-resort fallback.
HERE = Path(__file__).resolve().parent


def _first_existing(*candidates: Path) -> Path | None:
    return next((c for c in candidates if c.exists()), None)


def _shared_schema() -> Path | None:
    return _first_existing(*(p / "shared/flags.schema.json" for p in HERE.parents))


ENV_FILE = Path(os.environ.get("FLAGKIT_ENV_FILE") or _first_existing(HERE / ".env", HERE.parent / ".env") or HERE / ".env")
SCHEMA_FILE = Path(
    os.environ.get("FLAGKIT_SCHEMA_PATH")
    or _first_existing(HERE / "flags.schema.json", HERE.parent / "flags.schema.json")
    or _shared_schema()
    or HERE / "flags.schema.json"
)
SCHEMA = json.loads(SCHEMA_FILE.read_text())


def config(key: str, default: str = "") -> str:
    """process.env first, then the shared env file (re-read on every call)."""
    if os.environ.get(key):
        return os.environ[key]
    try:
        for line in ENV_FILE.read_text().splitlines():
            name, sep, value = line.partition("=")
            if sep and name.strip() == key:
                return value.strip().strip("'\"")
    except FileNotFoundError:
        pass
    return default


def default_flags() -> dict:
    return {name: {"enabled": d["defaultEnabled"], "value": d["defaultValue"]} for name, d in SCHEMA.items()}


def coerce(name: str, value):
    """Flagsmith value -> schema type (JSON strings parsed, numbers cast)."""
    d = SCHEMA.get(name)
    if not d:
        return value
    if d["type"] == "boolean":
        return None
    if value in (None, ""):
        return d["defaultValue"]
    try:
        if d["type"] == "json":
            return json.loads(value) if isinstance(value, str) else value
        if d["type"] == "number":
            return float(value) if "." in str(value) else int(value)
    except (ValueError, TypeError):
        return d["defaultValue"]
    return str(value)


class FlagService:
    def __init__(self):
        self.client: Flagsmith | None = None
        self.key: str | None = None
        self.cache_loaded_at: str | None = None
        self.lock = threading.Lock()

    def start(self):
        threading.Thread(target=self._watch_config, daemon=True).start()

    def _watch_config(self):
        """Creates the SDK client once bootstrap has written the server key."""
        while True:
            key = config("FLAGSMITH_SERVER_KEY")
            if key and key != self.key:
                api_url = config("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/")
                log.info("Local evaluation client -> %s", api_url)
                try:
                    client = Flagsmith(
                        environment_key=key,
                        api_url=api_url,
                        enable_local_evaluation=True,
                        environment_refresh_interval_seconds=30,
                        request_timeout_seconds=5,
                    )
                except Exception as err:  # bad URL etc.: keep serving defaults, retry
                    log.warning("Could not create Flagsmith client: %s", err)
                    time.sleep(3)
                    continue
                with self.lock:
                    self.client, self.key = client, key
                self._mark_loaded()
            elif self.client and not self.connected:
                self.refresh()  # keep retrying until the first fetch succeeds
            time.sleep(3)

    @property
    def connected(self) -> bool:
        # The SDK keeps the parsed environment document here once fetched.
        return bool(self.client and getattr(self.client, "_local_evaluation", None))

    def _mark_loaded(self):
        if self.connected:
            self.cache_loaded_at = datetime.now(timezone.utc).isoformat()

    def refresh(self) -> bool:
        """Re-fetch the environment document now (blocking; called by the webhook)."""
        if not self.client:
            return False
        self.client.update_environment()
        self._mark_loaded()
        return self.connected

    def evaluate(self) -> dict:
        if self.connected:
            try:
                flags = default_flags()
                for f in self.client.get_environment_flags().all_flags():
                    flags[f.feature_name] = {"enabled": f.enabled, "value": coerce(f.feature_name, f.value)}
                return {"source": "local_cache", "evaluatedAt": int(time.time() * 1000), "flags": flags}
            except Exception as err:  # never let a flag lookup take a request down
                log.warning("Local evaluation failed: %s", err)
        return {"source": "offline_fallback", "evaluatedAt": int(time.time() * 1000), "flags": default_flags()}


class SSEHub:
    """Fan-out of `flag_update` events to every connected browser."""

    def __init__(self, flags: FlagService):
        self.flags = flags
        self.queues: set[asyncio.Queue] = set()

    def _frame(self, trigger: str, changed_flag=None, server_timestamp=None) -> str:
        ev = self.flags.evaluate()
        payload = {
            "source": "live_sse",
            "evaluationSource": ev["source"],
            "trigger": trigger,
            "changedFlag": changed_flag,
            "serverTimestamp": server_timestamp or int(time.time() * 1000),
            "flags": ev["flags"],
        }
        return f"event: flag_update\ndata: {json.dumps(payload)}\n\n"

    async def stream(self, request):
        queue: asyncio.Queue = asyncio.Queue()
        self.queues.add(queue)
        try:
            yield "retry: 3000\n\n" + self._frame("connect")
            while not await request.is_disconnected():
                try:
                    yield await asyncio.wait_for(queue.get(), timeout=20)
                except asyncio.TimeoutError:
                    yield ": ping\n\n"
        finally:
            self.queues.discard(queue)

    def broadcast(self, **meta) -> int:
        frame = self._frame(**meta)
        for queue in self.queues:
            queue.put_nowait(frame)
        return len(self.queues)


def signature_valid(body: bytes, received: str | None) -> bool:
    """Verifies Flagsmith's X-Flagsmith-Signature (HMAC-SHA256) if a secret is set."""
    secret = config("FLAGSMITH_WEBHOOK_SECRET")
    if not secret:
        return True
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return bool(received) and hmac.compare_digest(received, expected)


def changed_flag_name(payload: dict):
    data = payload.get("data") or {}
    for state in ("new_state", "previous_state"):
        name = ((data.get(state) or {}).get("feature") or {}).get("name")
        if name:
            return name
    return None
