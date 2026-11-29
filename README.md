# FlagKit

A zero-config starter platform around **self-hosted [Flagsmith](https://flagsmith.com)**. Run one command, pick a **backend** in any of the 9 languages Flagsmith has an official server SDK for (Node.js, Python, Rust, Go, Java, .NET, Ruby, PHP, Elixir) and a **frontend** (React, Next.js or plain JavaScript), and you get Flagsmith, a seeded project and a running app wired for live feature flags.

```
                    ┌────────────────────── docker compose ──────────────────────┐
  Browser           │  Flagsmith (:8000) ── webhook ──▶ Backend (:4000)            │
  React (:5173)  ◀──┼──────────── SSE flag_update ──── any of 9 backends        │
  Next.js (:3000)   │                                  server-side local eval      │
     └ flagsmith JS ┼─▶ client-side flags              (flags cached in RAM)       │
       SDK          │  bootstrap: admin, org, project, flags, segment, keys, webhook│
                    └─────────────────────────────────────────────────────────────┘
```

Flagsmith runs **unmodified** from its official Docker image. Everything talks to it through its REST Management API, webhooks and official SDKs.

## 60-second quickstart

Needs **Docker** and **bash** (on Windows, Git Bash). No Node, Python or Rust on your machine.

```bash
git clone https://github.com/gL1TchE0/flagsmith-mern.git flagkit && cd flagkit
./start.sh
```

That's the only command. It asks you, in order:

1. **Project name**: a folder in `workspace/`. If it already exists, you can start it as it is or replace it.
2. **Backend**: Node.js (Express + MongoDB), Python (FastAPI), Rust (Axum), Go (net/http), Java (Javalin), .NET (ASP.NET Core), Ruby (Sinatra), PHP or Elixir (Plug + Bandit)
3. **Frontend**: React, Next.js, JavaScript (no framework), or None (API only)
4. **Template**: Minimal (light bulb) or Full Showcase (Mission Control)
5. **Flagsmith admin email** (press Enter for `admin@flagkit.dev`)

The first run builds images (~4–5 minutes); after that it's much faster. When it finishes:

| What | Where |
| --- | --- |
| App | React or JavaScript: http://localhost:5173 · Next.js: http://localhost:3000 |
| API | http://localhost:4000/api/health · `/api/flags` |
| Flagsmith dashboard | http://localhost:8000. The login is printed by `start.sh` (and saved in `.env`) |
| Your code | `./workspace/<project>/backend` and `./workspace/<project>/frontend` |

Open Flagsmith → your project → **Development**, toggle a flag, and watch the app update without a refresh (usually 1–2 seconds). Stop with `./stop.sh`.

## Templates

**Minimal: "Hello, Flagsmith" light bulb.** One boolean flag, `demo_feature`, switches a light bulb on and off live. It's a clean blank canvas to build on.

**Full Showcase: Mission Control.** Launch a rocket using all four Flagsmith value types, plus a user segment:

| Flag | Type | Evaluated by | Controls |
| --- | --- | --- | --- |
| `launch_enabled` | Boolean | **backend** (local eval) | Go/no-go at ignition (`POST /api/launch` → 403 when off). Turning it off mid-countdown aborts the launch |
| `mission_name` | String | **frontend** (client SDK) | Name painted on the rocket |
| `countdown_seconds` | Number | **backend** (local eval, pushed over SSE) | Countdown length. Turn it **off** to skip the countdown and launch instantly |
| `rocket_livery` | JSON | **frontend** (client SDK) | Rocket colours `{ body, stripe, flame }`. **Crew** get a gold override via the `crew_members` segment |

The **Visitor / Crew** switch calls `flagsmith.identify(id, { role })`. Crew members match the `crew_members` segment and their rocket turns gold.

Each template's flags live in [`templates/schemas/`](templates/schemas/) and are copied into the project as `flags.schema.json`. That file seeds the project's Flagsmith project and supplies offline defaults.

## Any frontend on any backend

All nine backends implement the **same API**, so every combination works (and both templates run on every backend):

| Endpoint | |
| --- | --- |
| `GET /api/health` | `{ status, flagsmithConnected, cacheLoadedAt, … }` |
| `GET /api/flags` | `{ source: "local_cache" \| "offline_fallback", flags: { name: { enabled, value } } }` |
| `GET /api/flags/stream` | SSE `flag_update` events (both templates) |
| `POST /api/flagsmith/webhook` | Flagsmith webhook receiver (HMAC-verified) |
| `POST /api/launch {mission, role}` | Showcase: ignition, 201 or 403 when `launch_enabled` is off |
| `GET /api/launches` | Showcase: mission log (MongoDB for Node.js, in-memory or a file for the others) |

## Backend notes

| Backend | Framework | How it's built |
| --- | --- | --- |
| Node.js | Express + MongoDB | Entry files `server.minimal.js` / `server.showcase.js` |
| Python | FastAPI | `main_minimal.py` / `main_showcase.py` |
| Rust | Axum | `main_minimal.rs` / `main_showcase.rs`; the SDK is blocking, so it runs on its own thread |
| Go | net/http | One `main.go`; the Mission Control routes switch on when `flags.schema.json` has `launch_enabled` |
| Java | Javalin (virtual threads) | Same single-entry pattern (`App.java`) |
| .NET | ASP.NET Core minimal API | Same pattern. The .NET SDK has no public "refresh now" call, so FlagKit fetches the environment document with the server key and evaluates it through the SDK's offline handler |
| Ruby | Sinatra on Puma | Same single-entry pattern (`app.rb`) |
| PHP | Built-in server, 16 workers | No long-lived process, so the environment document is cached on disk and each request evaluates it with the SDK's offline handler; SSE streams poll a shared event file |
| Elixir | Plug + Bandit | The environment document lives in a GenServer and is evaluated with `Flagsmith.Client.get_environment_flags/1` |

## How the live updates work

1. **Bootstrap** creates the admin, a dedicated organisation and project, the flags, the `crew_members` segment (Showcase), a **server-side key**, an **admin API key** and a webhook. It writes them to `.env` files and a shared Docker volume.
2. Each **backend** evaluates flags **in-process** (local evaluation with the `ser.…` key), so no network call is made per request, and flags keep working from RAM if Flagsmith goes down.
3. When a flag changes, Flagsmith's **webhook** hits `POST /api/flagsmith/webhook`. The backend verifies the HMAC signature, refreshes its cache and pushes `flag_update` over **SSE**.
4. The **frontend** re-fetches its client-side flags on each event and re-renders, and shows the webhook → UI latency.

## Flag sync CLI

Run from the repo root (Node 20+, no install). It authenticates with `ADMIN_API_TOKEN` from `.env`.

```bash
npm run flags:sync               # push the schema -> Flagsmith (creates missing flags)
npm run flags:sync -- --dry-run  # preview
npm run flags:sync -- --reset    # also reset values to schema defaults
npm run flags:pull               # Flagsmith -> flags.types.d.ts (+ adds new remote flags to the schema)
```

## Repository

```
start.sh                     interactive launcher (project, backend, frontend, template)
stop.sh                      stop a project or everything
reset.sh                     full reset back to a fresh clone (asks to confirm)
docker-compose.yml           Flagsmith + Postgres + bootstrap, plus profiles:
                             backends express|python|rust|go|java|dotnet|ruby|php|elixir,
                             frontends react|nextjs|vanilla
templates/backends/          express/ (Node.js + MongoDB), python-fastapi/, rust-axum/, go/, java/,
                             dotnet/, ruby/, php/, elixir/
templates/frontends/         react/ (Vite), nextjs/, vanilla/ (plain JavaScript + Vite)
templates/schemas/           flags.minimal.json, flags.showcase.json
bootstrap/                   zero-click seeder (seed.js, segments.js)
cli/                         flags:sync / flags:pull and the shared Management API client
shared/                      combined flag schema + generated types (fallback)
workspace/<project>/         your projects: backend/, frontend/, flags.schema.json (git-ignored)
```

## Gotchas we solved (so you don't hit them)

- **Flagsmith blocks webhooks to private IPs** (SSRF protection). Compose sets `SSRF_ALLOWED_HOSTS=backend.flagkit.local` to exempt only our backend.
- **Webhook hosts need a dotted name.** `http://express-backend:4000` is rejected, so every backend gets the alias `backend.flagkit.local`, and one webhook works for every backend.
- **One project per organisation** on self-hosted Flagsmith's free plan (`MAX_PROJECTS_IN_FREE_PLAN = 1`, not configurable). Bootstrap gives every FlagKit project its own organisation, `FlagKit: <project>`.
- **Local evaluation needs the server-side key** (`ser.…`); the browser uses the client-side key.
- **Flagsmith stores JSON as strings.** Every stack parses `json` flags and falls back to the schema default on bad JSON.
- **The Rust SDK is blocking.** The template keeps it on its own thread and uses `spawn_blocking`.
- **Webhooks are queued** by `flagsmith-task-processor` (~1–2s). After that, webhook → UI is ~30–100ms.

## Running a project outside Docker

Start it once with `./start.sh` (to boot Flagsmith and write the keys), stop its app containers with `./stop.sh`, then:

```bash
cd workspace/<project>/backend && npm install && npm run dev        # Node.js
cd workspace/<project>/backend && pip install -r requirements.txt && uvicorn main:app --port 4000   # Python
cd workspace/<project>/backend && cargo run                         # Rust
cd workspace/<project>/backend && go run .                          # Go
# Java: mvn package && java -jar target/flagkit.jar · .NET: dotnet run · Ruby: bundle exec puma
# PHP: composer install && php -S 0.0.0.0:4000 index.php · Elixir: mix run --no-halt
cd workspace/<project>/frontend && npm install && npm run dev       # React / JavaScript (:5173) or Next.js (:3000)
```

Each one reads its keys from `workspace/<project>/.env`. For webhooks to reach a host process, register `http://host.docker.internal:4000/...` and add that host to `SSRF_ALLOWED_HOSTS`.

## Stop / reset

```bash
./stop.sh      # pick a project to stop (or all); your code and flags are kept
./reset.sh     # full reset: back to a fresh clone (asks you to confirm)
```

`./reset.sh` lists exactly what it will delete (your projects in `workspace/`, all Flagsmith and MongoDB data, and `.env`), and only continues if you type `reset`. It can optionally delete the built Docker images to free disk space. Your templates are never touched. Afterwards, `./start.sh` behaves like a first run.

To reset just **one** project, run `./start.sh`, enter its name, and choose **Replace it with a fresh template**.
