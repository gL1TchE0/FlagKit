# AGENTS.md — FlagKit Multi-Stack Flagsmith Starter Platform

## 1. Project Overview & Goal (Track 03: Build on Open Source Flagsmith)
We are refactoring our existing repository (`https://github.com/gL1TchE0/flagsmith-mern`) into **FlagKit**—a **zero-config, multi-framework starter platform** built around **self-hosted open-source Flagsmith** (running untouched via its official Docker image in `docker-compose.yml`).

**CRITICAL RULE:** Do **NOT** clone, fork, or modify Flagsmith's internal Django/React source code. All interaction happens via Flagsmith's public **REST Management API**, **Webhooks**, and official **SDKs**.

When a developer runs `./start.sh` (no arguments; everything is asked via prompts), they choose a project name, then:
1. **Backend** (every language with an official Flagsmith server SDK): `1) Node.js` (Express + MongoDB), `2) Python` (FastAPI), `3) Rust` (Axum), `4) Go` (net/http), `5) Java` (Javalin), `6) .NET` (ASP.NET Core), `7) Ruby` (Sinatra + Puma), `8) PHP` (built-in server), `9) Elixir` (Plug + Bandit)
2. **Frontend:** `1) React` (Vite, :5173), `2) Next.js` (:3000), `3) JavaScript` (no framework, Vite, :5173), `4) None` (API only). Any frontend works with any backend: all backends implement the same API.
3. **Template Complexity:**
   - `1) Minimal ("Blank Canvas")`: Database/SDK connection + safe offline defaults + **1 Boolean flag (`demo_feature`)** lighting a "Hello, Flagsmith" bulb, an ultra-clean boilerplate ready to build a real app on immediately.
   - `2) Full Showcase` *(Default)*: Mission Control: demonstrates **all 4 Flagsmith data types** (`Boolean`, `String`, `Number`, `JSON`) + **User Identity & Segments** + **Server Local Evaluation** + **Webhook → SSE Hot-Reload**, kept in a **minimalist, clean single-page UI** (no bloated dashboards or heavy CSS).

---

## 2. Repository Structure

```text
flagsmith-mern/
├── AGENTS.md                   # Architectural contract & rules (Single source of truth)
├── start.sh                    # Zero-dependency POSIX interactive launcher (prompts: project, backend, frontend, template)
├── stop.sh                     # Stop a project or everything
├── reset.sh                    # Full reset (projects, Flagsmith + MongoDB data, .env) after typing "reset"
├── docker-compose.yml          # Shared Postgres + Flagsmith + Bootstrap; profiles <backend> + react|nextjs|vanilla
├── .env.example                # Shared environment variable contract
├── shared/
│   └── flags.schema.json       # Single source of truth for flags & offline fallback defaults
├── bootstrap/                  # Auto-seeds Flagsmith admin, project, flags, webhook & writes .env
├── cli/                        # Bidirectional sync CLI (`flags:sync` & `flags:pull` for TS/Py/Rust)
├── templates/                  # Source templates copied into ./workspace/<project>/ by start.sh
│   ├── backends/
│   │   ├── express/            # Express + MongoDB + Local Eval + Webhook/SSE Hub (server.minimal.js & server.showcase.js)
│   │   ├── python-fastapi/     # FastAPI + flagsmith Python SDK (main_minimal.py & main_showcase.py)
│   │   ├── rust-axum/          # Axum + flagsmith Rust crate (main_minimal.rs & main_showcase.rs)
│   │   └── go/ java/ dotnet/ ruby/ php/ elixir/   # single entry point each; Mission Control routes enable when the schema has `launch_enabled`
│   ├── frontends/
│   │   ├── react/              # Vite + React (App.minimal.jsx & App.showcase.jsx)
│   │   ├── nextjs/             # Next.js App Router (same App.minimal.jsx & App.showcase.jsx as client components)
│   │   └── vanilla/            # Plain JavaScript + Vite, no framework (app.minimal.js & app.showcase.js)
│   └── schemas/                # flags.minimal.json & flags.showcase.json
├── workspace/<project>/        # Generated: backend/, frontend/, flags.schema.json, .env (git-ignored)
└── README.md                   # Clean architecture diagram & 60-second quickstart
```

---

## 3. Flag Schemas (`templates/schemas/flags.<mode>.json`)
`start.sh` copies the mode's schema into each project as `flags.schema.json` (seeded into that project's own Flagsmith project and used for offline defaults). `shared/flags.schema.json` is the union of both, used as a fallback.

### Minimal: "Hello, Flagsmith" light bulb
1. **`demo_feature` (Boolean):** `defaultEnabled: true`, `defaultValue: null`. Switches the light bulb on/off live (frontend SDK); proves the SDK + DB wiring.

### Full Showcase: Mission Control
1. **`launch_enabled` (Boolean: Backend Guard):** `defaultEnabled: true`, `defaultValue: null`
   - Evaluated **on the backend** via Server-Side Local Evaluation (`requireFlag("launch_enabled")`) at ignition: `POST /api/launch` returns `403 { error: "Feature disabled", flag }` when OFF. Turning it OFF mid-countdown aborts the launch live.
2. **`mission_name` (String: Direct Frontend SDK):** `defaultEnabled: true`, `defaultValue: "Hello Flagsmith"`
   - Painted on the rocket; evaluated **directly on the frontend** via the `flagsmith` JS Client SDK (`VITE_FLAGSMITH_CLIENT_KEY`), refreshed live on SSE webhook events.
3. **`countdown_seconds` (Number: Backend Local Evaluation):** `defaultEnabled: true`, `defaultValue: 5`
   - Countdown length before ignition, evaluated by the backend and pushed to the browser over SSE; recorded with each launch. When the flag is OFF there is no countdown: the launch goes straight to ignition (recorded as 0).
4. **`rocket_livery` (JSON: Remote Config + User Segment):** `defaultEnabled: true`
   - `defaultValue`: `{"body": "#e2e8f0", "stripe": "#2563eb", "flame": "#f97316"}`
   - Parsed as JSON on the frontend. The Visitor/Crew switch calls `flagsmith.identify(id, { role })`; the `crew_members` segment (`role = crew`) overrides it with a gold livery.

Showcase API (identical in MERN, Python, Rust): `GET /api/health`, `GET /api/flags`, `GET /api/flags/stream` (SSE), `POST /api/flagsmith/webhook`, `POST /api/launch`, `GET /api/launches`.

Each FlagKit project gets **its own Flagsmith organisation** (`FlagKit: <project>`): self-hosted Flagsmith's free plan allows one project per organisation (`MAX_PROJECTS_IN_FREE_PLAN = 1`).

---

## 4. Technical & Flagsmith SDK Rules (Avoid Common Bugs)
1. **Self-Hosted Flagsmith URL:**
   - Inside Docker network: `http://flagsmith:8000/api/v1/`
   - From browser / host machine: `http://localhost:8000/api/v1/`
2. **`flagsmith-nodejs` Import Syntax:**
   - Always use named import: `const { Flagsmith } = require("flagsmith-nodejs");` (or `import { Flagsmith } from "flagsmith-nodejs";`). Never default-import.
3. **Dual-Key Architecture (Mandatory in `Full Showcase`):**
   - Frontend React MUST evaluate `mission_name` and `rocket_livery` (and Minimal's `demo_feature`) directly using the **Client-Side Environment Key** (`VITE_FLAGSMITH_CLIENT_KEY`) via the `flagsmith` browser SDK.
   - Every backend (all nine languages) MUST evaluate `launch_enabled` and `countdown_seconds` using the **Server-Side Environment Key** (`FLAGSMITH_SERVER_KEY`) with `enableLocalEvaluation: true`.
   - Where an SDK has no public on-demand refresh (.NET, Elixir) or no long-lived process (PHP), the backend fetches the environment document itself with the server-side key and evaluates it in-process with the SDK (offline handler / `get_environment_flags(env)`), so webhook updates stay instant.
4. **REST API Auth Header:**
   - Management API calls in `bootstrap/` and `cli/` use `Authorization: Api-Key <ADMIN_API_TOKEN>` against `/api/v1/...`.
5. **UI Simplicity Mandate:**
   - Keep `templates/frontends/*` **ultra-clean and minimalist** (single centered container `max-width: 640px`, clean basic borders, system font, zero heavy drawers/sidebars, ~50–60 lines for `App.minimal.jsx` and ~110–130 lines for `App.showcase.jsx`; the plain-JavaScript versions may be slightly longer since they update the DOM by hand).
6. **Zero Host Runtime Dependency in `start.sh`:**
   - `start.sh` must be pure POSIX shell (`#!/usr/bin/env bash`) using only `cp`, `sed`, and `docker compose --profile <backend> --profile <frontend> up -d --build` so Python/Rust users do NOT need Node installed locally.
7. **Resilient Boot:**
   - Implement retry loops with backoff when waiting for Flagsmith, Postgres, or MongoDB inside Docker—never crash permanently on startup.