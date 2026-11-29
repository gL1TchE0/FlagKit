# AGENTS.md — FlagKit Multi-Stack Flagsmith Starter Platform

## 1. Project Overview & Goal (Track 03: Build on Open Source Flagsmith)
We have refactored the starter into **FlagKit**—a **zero-config, multi-framework starter platform** built around **self-hosted open-source Flagsmith** (running untouched via its official Docker image in `docker-compose.yml`).

**CRITICAL RULE:** Do **NOT** clone, fork, or modify Flagsmith's internal Django/React source code. All interaction happens strictly via Flagsmith's public **REST Management API**, **Webhooks**, and official **SDKs**.

When a developer runs `./start.sh` (pure interactive prompts, no flags needed):
1. **Project Name**: Scaffolds into `workspace/<project_name>`. If the project already exists, prompts to either resume as-is or replace with a fresh template.
2. **Backend** (every language with an official Flagsmith server SDK):
   `1) Node.js` (Express + MongoDB), `2) Python` (FastAPI), `3) Rust` (Axum), `4) Go` (net/http), `5) Java` (Javalin), `6) .NET` (ASP.NET Core), `7) Ruby` (Sinatra + Puma), `8) PHP` (built-in server), `9) Elixir` (Plug + Bandit).
3. **Frontend**:
   `1) React` (Vite, :5173), `2) Next.js` (:3000), `3) JavaScript` (no framework, Vite, :5173), `4) None` (API only).
4. **Template Complexity**:
   - `1) Minimal ("Blank Canvas")`: Database/SDK connection + safe offline defaults + **1 Boolean flag (`demo_feature`)** controlling a "Hello, Flagsmith" bulb.
   - `2) Full Showcase` *(Default)*: Mission Control: demonstrates **all 4 Flagsmith data types** (`Boolean`, `String`, `Number`, `JSON`) + **User Identity & Segments** + **Server Local Evaluation** + **Webhook → SSE Hot-Reload**, in a clean single-page UI.
5. **Flagsmith Admin Credentials**:
   Defaults to `admin@flagkit.dev`. Automatically reuses existing credentials from `.env` or provisions a new admin user.

---

## 2. Repository Structure

```text
flagsmith-mern/
├── AGENTS.md                   # Architectural contract & rules (Single source of truth)
├── start.sh                    # Zero-dependency POSIX interactive launcher (prompts: project, backend, frontend, template)
├── stop.sh                     # Project-aware container stopper (stop one project or all)
├── reset.sh                    # Full reset (workspace/, Flagsmith/Postgres/MongoDB volumes, .env) with typed confirmation
├── docker-compose.yml          # Postgres + Flagsmith + Task Processor + Bootstrap; 12 profiles: 9 backends + 3 frontends
├── .env.example                # Shared environment variable contract
├── shared/
│   ├── flags.schema.json       # Union schema & fallback offline defaults
│   └── flags.types.d.ts        # Generated TypeScript definitions
├── bootstrap/                  # Auto-seeder container (seed.js, segments.js, Dockerfile)
├── cli/                        # Bidirectional sync CLI (`flags:sync` pushes the schema; `flags:pull` generates TypeScript types)
├── templates/                  # Source templates copied into workspace/<project>/ by start.sh
│   ├── backends/
│   │   ├── express/            # Express + MongoDB (server.minimal.js & server.showcase.js)
│   │   ├── python-fastapi/     # FastAPI (main_minimal.py & main_showcase.py)
│   │   ├── rust-axum/          # Axum (main_minimal.rs & main_showcase.rs)
│   │   └── go/ java/ dotnet/ ruby/ php/ elixir/   # Schema-driven single entry points (Mission Control routes auto-enable)
│   ├── frontends/
│   │   ├── react/              # Vite + React (App.minimal.jsx & App.showcase.jsx)
│   │   ├── nextjs/             # Next.js App Router (App.minimal.jsx & App.showcase.jsx as client components)
│   │   └── vanilla/            # Plain JavaScript + Vite, no framework (app.minimal.js & app.showcase.js)
│   └── schemas/                # flags.minimal.json & flags.showcase.json
├── workspace/<project>/        # Generated projects: backend/, frontend/, flags.schema.json, .env (git-ignored)
└── README.md                   # Architecture diagram, quickstart, multi-project & cleanup guides
```

---

## 3. Multi-Project Architecture & Organisation Strategy

### The 1 Project per Organisation Limit
Self-hosted Flagsmith's open-source version hardcodes `MAX_PROJECTS_IN_FREE_PLAN = 1` per organisation. Attempting to create multiple projects under the same organisation triggers a `403 Plan Limit Exceeded` error.

### How FlagKit Handles Multi-Project Workflows:
1. **Dedicated Organisation per Project under the Same User Profile (Default & Recommended)**:
   - When `./start.sh` creates a project named `<project_name>`, `bootstrap/seed.js` creates a dedicated organisation named `FlagKit: <project_name>` linked to the admin account (`admin@flagkit.dev`).
   - The user signs in once with `admin@flagkit.dev`. All projects are accessible and switchable from the organisation/project selector in the top-left of the Flagsmith web UI (`http://localhost:8000`).
2. **Optional Isolated User Profiles**:
   - Users may optionally enter a different admin email when running `./start.sh` to isolate a project to a separate user account.
3. **Workspace Isolation**:
   - Each project is isolated in `workspace/<project_name>/`.
   - `workspace/<project_name>/.flagkit-meta` stores the project's backend, frontend, mode, and creation timestamp.
   - Separate database isolation: Node/Express points to `mongodb://mongodb:27017/${PROJECT_NAME}` so multiple projects never collide in storage.
4. **Docker Execution Model**:
   - Because standard ports `4000` (backend) and `5173`/`3000` (frontend) are mapped, Docker runs one active project's application containers at a time.
   - Shared infrastructure (`flagsmith`, `flagsmith-task-processor`, `postgres`) remains running continuously.
   - Projects can be switched seamlessly via `./stop.sh <project>` followed by `./start.sh`.
   - To run multiple projects simultaneously, run them on host ports outside Docker using the credentials in `workspace/<project>/.env`.

---

## 4. Flag Schemas & Dual-Key Model

`start.sh` copies `templates/schemas/flags.<mode>.json` into `workspace/<project>/flags.schema.json`.

### Minimal: "Hello, Flagsmith" Light Bulb
* **`demo_feature` (Boolean)**: `defaultEnabled: true`, `defaultValue: null`. Evaluated by frontend client SDK to toggle the light bulb; UI displays database and Flagsmith SDK connectivity health status.

### Full Showcase: Mission Control
1. **`launch_enabled` (Boolean — Backend Guard)**: `defaultEnabled: true`, `defaultValue: null`
   - Evaluated **on the backend** via Server-Side Local Evaluation (`requireFlag("launch_enabled")`).
   - `POST /api/launch` returns `403 Forbidden` with `{ error: "Feature disabled", flag: "launch_enabled" }` when OFF. Turning it OFF mid-countdown aborts launch.
2. **`mission_name` (String — Direct Frontend SDK)**: `defaultEnabled: true`, `defaultValue: "Hello Flagsmith"`
   - Evaluated **directly on the frontend** via `flagsmith` browser SDK using `VITE_FLAGSMITH_CLIENT_KEY` (or `NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY`), painted live on the rocket.
3. **`countdown_seconds` (Number — Backend Local Evaluation)**: `defaultEnabled: true`, `defaultValue: 5`
   - Evaluated by backend and broadcast to browser via SSE; recorded with launch logs. When OFF, countdown is bypassed for an instant launch (recorded as 0s).
4. **`rocket_livery` (JSON — Remote Config + User Segment Override)**: `defaultEnabled: true`
   - `defaultValue`: `{"body": "#e2e8f0", "stripe": "#2563eb", "flame": "#f97316"}`.
   - Visitor / Crew toggle calls `flagsmith.identify(id, { role })`. The `crew_members` segment (`role = crew`) overrides livery to gold.

### Dual-Key Model Rules:
* **Client-Side Key** (`FLAGSMITH_CLIENT_KEY` / `VITE_FLAGSMITH_CLIENT_KEY` / `NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY`): Used ONLY by frontends for client-side flags and user identity evaluation.
* **Server-Side Key** (`FLAGSMITH_SERVER_KEY`, starts with `ser.`): Used ONLY by backends with `enableLocalEvaluation: true` to evaluate backend guards in-process with zero network latency.

---

## 5. Unified Backend API Contract

Every backend (all 9 languages) implements this identical contract on port `4000`:

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/health` | `GET` | Health check: `{ status: "ok", flagsmithConnected: bool, ... }` |
| `/api/flags` | `GET` | Evaluated flag dictionary `{ source: "local_cache", flags: { ... } }` |
| `/api/flags/stream` | `GET` | SSE real-time stream broadcasting `event: flag_update` on webhook hits |
| `/api/flagsmith/webhook`| `POST` | Flagsmith webhook receiver with HMAC signature verification |
| `/api/launch` | `POST` | Mission Control ignition (guarded by `launch_enabled` local eval) |
| `/api/launches` | `GET` | Launch history log |

---

## 6. Lifecycle Scripts & CLI Tools

### Interactive Shell Scripts (Zero Host Dependencies)
* **`./start.sh`**:
  - Interactive prompts for Project Name, Backend (1-9), Frontend (1-4), Mode (1-2), and Admin Credentials.
  - Generates `.env`, copies templates, runs `docker compose --profile <backend> --profile <frontend> up -d --build`, and triggers bootstrap seeder.
  - Features real-time animated spinners during bootstrap and service startup.
* **`./stop.sh`**:
  - Project-aware: running `./stop.sh <project_name>` stops only that project's application containers (e.g. `express-backend`, `react-frontend`, `mongodb`), keeping shared Flagsmith and Postgres online.
  - Running `./stop.sh` with no arguments prompts to stop a specific project or shut down all containers.
* **`./reset.sh`**:
  - Requires typing `reset` to proceed. Cleans all workspace project folders, drops Flagsmith/Postgres/Mongo data volumes, and removes `.env`. Optionally prunes built Docker images.

### Bidirectional CLI (`cli/`)
* `npm run flags:sync`: Pushes flag definitions and default values from `flags.schema.json` into Flagsmith via REST API.
* `npm run flags:sync -- --dry-run`: Previews changes before writing.
* `npm run flags:pull`: Pulls remote flags from Flagsmith and generates TypeScript type definitions (`flags.types.d.ts`), and adds Flagsmith-only flags to `flags.schema.json`.

---

## 7. Technical & Flagsmith SDK Rules (Avoid Common Bugs)

1. **Self-Hosted Flagsmith URLs**:
   - Inside Docker network: `http://flagsmith:8000/api/v1/`
   - From browser / host machine: `http://localhost:8000/api/v1/`
2. **Flagsmith Webhook Networking & SSRF**:
   - Flagsmith blocks webhooks sent to private/internal IPs by default (SSRF protection).
   - In `docker-compose.yml`, every backend service is aliased to `backend.flagkit.local`.
   - Flagsmith is configured with `SSRF_ALLOWED_HOSTS: backend.flagkit.local`. Never point webhooks to `localhost` or single-word container names.
3. **`flagsmith-nodejs` Import Syntax**:
   - Always use named import: `const { Flagsmith } = require("flagsmith-nodejs");` (or `import { Flagsmith } from "flagsmith-nodejs";`). Default import is unsupported.
4. **Server-Side Local Evaluation Support**:
   - Where an SDK lacks a built-in on-demand refresh (.NET, Elixir) or a persistent background daemon (PHP), the backend fetches the environment document with `FLAGSMITH_SERVER_KEY` and evaluates it in-memory via the SDK's offline handler.
5. **JSON Flag Parsing**:
   - Flagsmith stores JSON values as strings. Backends and frontends must safely parse `rocket_livery` JSON and fallback to schema defaults on parse errors.
6. **Rust SDK Threading**:
   - The Flagsmith Rust SDK is blocking; Axum handlers must wrap evaluation calls in `tokio::task::spawn_blocking`.
7. **UI Simplicity Mandate**:
   - Frontends must remain ultra-clean, lightweight, and focused (single container `max-width: 640px`, zero heavy component libraries).

---

## 8. Database & User Maintenance Commands

### Delete Non-Admin User Profiles:
```bash
ADMIN_EMAIL=$(grep FLAGSMITH_ADMIN_EMAIL .env | cut -d '=' -f2 || echo "admin@flagkit.dev")
docker compose exec -T postgres psql -U postgres -d flagsmith -c "DELETE FROM users_ffadminuser WHERE email != '${ADMIN_EMAIL:-admin@flagkit.dev}';"
```

### Prune Stale Organisations (Keeping Current Project Only):
```bash
CURRENT_PROJECT=$(grep PROJECT_NAME .env | cut -d '=' -f2)
docker compose exec -T flagsmith python manage.py shell -c "
from organisations.models import Organisation
Organisation.objects.exclude(name='FlagKit: $CURRENT_PROJECT').delete()
print('Pruned stale organisations')
"
```
