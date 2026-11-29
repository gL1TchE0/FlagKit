# FlagKit

A zero-config starter platform around **self-hosted [Flagsmith](https://flagsmith.com)**. Pick a stack (**MERN**, **Python/FastAPI** or **Rust/Axum**) and a template, run one command, and you get Flagsmith, a seeded project and a running app wired for live feature flags.

```
                 ┌──────────────── docker compose ────────────────┐
  Browser        │  Flagsmith (:8000) ── webhook ──▶ Backend (:4000) │
  React (:5173) ◀┼── SSE flag_update ───────────────  MERN | Python │
     │           │                                    | Rust        │
     └ flagsmith ┼─▶ client-side flags     server-side local eval ◀─┤
       JS SDK    │                         (flags cached in RAM)    │
                 │  bootstrap: admin, project, flags, keys, webhook │
                 └─────────────────────────────────────────────────┘
```

Flagsmith runs **unmodified** from its official Docker image. Everything talks to it through its REST Management API, webhooks and official SDKs.

## 60-second quickstart

Needs **Docker** and **bash** (on Windows, Git Bash). No Node, Python or Rust on your machine.

```bash
git clone https://github.com/gL1TchE0/flagsmith-mern.git flagkit && cd flagkit
./start.sh
```

Choose a stack and a mode. The first run builds images (~4 minutes); after that it's seconds. When it finishes:

| What | Where |
| --- | --- |
| App (MERN only) | http://localhost:5173 |
| API (every stack) | http://localhost:4000/api/health · `/api/flags` |
| Flagsmith dashboard | http://localhost:8000. Log in as `admin@flagkit.dev`; the password is printed by `start.sh` and saved in `.env` |
| Your code | `./workspace/<project-name>`, which is yours to edit |

Open Flagsmith → your project → **Development**, toggle a flag, and watch the app update without a refresh (usually 1–2 seconds).

Non-interactive: `./start.sh <stack> <mode> <project-name> [admin-email] [-y]`, e.g. `./start.sh mern showcase my-app -y` (`-y` replaces an existing workspace without asking). Stop with `./stop.sh`.

## Stacks and modes

| | Minimal ("Blank Canvas") | Full Showcase *(default)* |
| --- | --- | --- |
| **MERN** | **"Hello, Flagsmith" light bulb**: `demo_feature` switches it on/off live | **Mission Control**: launch a rocket with all 4 flag types, Visitor/Crew segment, live kill switch |
| **Python** (FastAPI) | `/api/health`, `/api/flags` (`demo_feature`) | Same API as MERN: launch, mission log, SSE stream, webhook (in-memory store) |
| **Rust** (Axum) | `/api/health`, `/api/flags` (`demo_feature`) | Same API as MERN: launch, mission log, SSE stream, webhook (in-memory store) |

`start.sh` copies `templates/<stack>` into `workspace/<project-name>` (plus that mode's `flags.schema.json`), activates the chosen entry file (`server.js`, `App.jsx`, `main.py` or `src/main.rs`) and runs `docker compose --profile <stack> up -d --build`. Only one stack runs at a time, because they share port 4000.

## The flags

Each mode has its own schema in [`templates/schemas/`](templates/schemas/), copied into the project as `flags.schema.json`. It seeds that project's Flagsmith project and supplies the offline defaults.

| Flag | Type | Evaluated by | Controls |
| --- | --- | --- | --- |
| `demo_feature` | Boolean | frontend (client SDK) | **Minimal:** the light bulb, on or off |
| `launch_enabled` | Boolean | **backend** (local eval) | Go/no-go at ignition (`POST /api/launch` → 403 when off). Turning it off mid-countdown aborts the launch |
| `mission_name` | String | **frontend** (client SDK) | Name painted on the rocket |
| `countdown_seconds` | Number | **backend** (local eval, pushed over SSE) | Countdown length |
| `rocket_livery` | JSON | **frontend** (client SDK) | Rocket colours `{ body, stripe, flame }`. **Crew** get a gold override via the `crew_members` segment |

In Mission Control, the **Visitor / Crew** switch calls `flagsmith.identify(id, { role })`. Crew members match the `crew_members` segment and their rocket turns gold.

## How the live updates work

1. **Bootstrap** (runs on every `up`, idempotent) creates the admin, a dedicated organisation + project, the flags, the `crew_members` segment (Showcase), a **server-side key**, an **admin API key** and a webhook. It writes them to `./.env` and a shared Docker volume.
2. Each **backend** evaluates flags **in-process** (local evaluation with the `ser.…` key), so no network call is made per request, and flags keep working from RAM if Flagsmith goes down.
3. When a flag changes, Flagsmith's **webhook** hits `POST /api/flagsmith/webhook`. The backend verifies the HMAC signature, refreshes its cache and pushes `flag_update` over **SSE** (`GET /api/flags/stream`).
4. The **React** app re-fetches its client-side flags on each event and re-renders. The footer shows the webhook → UI latency.

### API (Full Showcase, all three stacks)

| Endpoint | |
| --- | --- |
| `GET /api/health` | `{ status, flagsmithConnected, cacheLoadedAt, … }` |
| `GET /api/flags` | `{ source: "local_cache" \| "offline_fallback", flags: { name: { enabled, value } } }` |
| `GET /api/flags/stream` | SSE `flag_update` events |
| `POST /api/flagsmith/webhook` | Flagsmith webhook receiver |
| `POST /api/launch {mission, role}` | Ignition: 201, or 403 when `launch_enabled` is off |
| `GET /api/launches` | Mission log (MongoDB for MERN, in-memory for Python/Rust) |

## Flag sync CLI

Run from the repo root (Node 20+, no install). It authenticates with `ADMIN_API_TOKEN` from `.env`.

```bash
npm run flags:sync               # push shared/flags.schema.json -> Flagsmith (creates missing flags)
npm run flags:sync -- --dry-run  # preview
npm run flags:sync -- --reset    # also reset values to schema defaults
npm run flags:pull               # Flagsmith -> shared/flags.types.d.ts (+ adds new remote flags to the schema)
```

## Repository

```
start.sh               stack + mode launcher
docker-compose.yml     Flagsmith + Postgres + bootstrap, plus profiles: mern | python | rust
shared/                flags.schema.json (single source of truth), flags.types.d.ts (generated)
bootstrap/             zero-click seeder (seed.js, segments.js)
cli/                   flags:sync / flags:pull and the shared Management API client
templates/mern/        backend (Express + MongoDB) and frontend (Vite + React + flagsmith SDK)
templates/python-fastapi/
templates/rust-axum/
workspace/             your working copy (generated by start.sh, git-ignored)
```

## Gotchas we solved (so you don't hit them)

- **Flagsmith blocks webhooks to private IPs** (SSRF protection). Compose sets `SSRF_ALLOWED_HOSTS=backend.flagkit.local` to exempt only our backend.
- **Webhook hosts need a dotted name.** `http://mern-backend:4000` is rejected, so every stack's backend gets the alias `backend.flagkit.local`, and one webhook works for all three.
- **Local evaluation needs the server-side key** (`ser.…`); the browser uses the client-side key.
- **Flagsmith stores JSON as strings.** Every stack parses `json` flags and falls back to the schema default on bad JSON.
- **The Rust SDK is blocking.** The template keeps it on its own thread and uses `spawn_blocking`.
- **One project per organisation on self-hosted Flagsmith's free plan** (`MAX_PROJECTS_IN_FREE_PLAN = 1`, not configurable). Bootstrap therefore gives every FlagKit project its own organisation, `FlagKit: <project>`.
- **Webhooks are queued** by `flagsmith-task-processor` (~1–2s). After that, webhook → UI is ~30–100ms.

## Running outside Docker

```bash
./start.sh mern showcase                                       # once: boots Flagsmith + bootstrap, writes .env
docker compose --profile mern stop mern-backend mern-frontend  # free ports 4000 / 5173
npm --prefix workspace/mern/backend install && npm run dev:backend
npm --prefix workspace/mern/frontend install && npm run dev:frontend
```

Both read their keys from `./.env`. For webhooks to reach a host process, register `http://host.docker.internal:4000/...` and add that host to `SSRF_ALLOWED_HOSTS`.

## Stop / reset

```bash
npm run down                       # stop everything (data kept)
docker compose --profile mern --profile python --profile rust down -v && rm -f .env && rm -rf workspace   # full reset
```
