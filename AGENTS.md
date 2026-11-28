# AGENTS.md — FlagKit Multi-Stack Flagsmith Starter Platform

## 1. Project Overview & Goal (Track 03: Build on Open Source Flagsmith)
We are refactoring our existing repository (`https://github.com/gL1TchE0/flagsmith-mern`) into **FlagKit**—a **zero-config, multi-framework starter platform** built around **self-hosted open-source Flagsmith** (running untouched via its official Docker image in `docker-compose.yml`).

**CRITICAL RULE:** Do **NOT** clone, fork, or modify Flagsmith's internal Django/React source code. All interaction happens via Flagsmith's public **REST Management API**, **Webhooks**, and official **SDKs**.

When a developer runs `./start.sh`, they choose:
1. **Framework Stack:**
   - `1) MERN` (MongoDB + Express + React)
   - `2) Python` (FastAPI)
   - `3) Rust` (Axum)
2. **Template Complexity:**
   - `1) Minimal ("Blank Canvas")`: Database/SDK connection + safe offline defaults + **1 Boolean flag (`demo_feature`)**—ultra-clean boilerplate ready to build a real app on immediately.
   - `2) Full Showcase` *(Default)*: Demonstrates **all 4 Flagsmith data types** (`Boolean`, `String`, `Number`, `JSON`) + **User Identity & Segments** + **Server Local Evaluation** + **Webhook → SSE Hot-Reload**, kept in a **minimalist, clean single-page UI** (no bloated dashboards or heavy CSS).

---

## 2. Repository Structure

```text
flagsmith-mern/
├── AGENTS.md                   # Architectural contract & rules (Single source of truth)
├── start.sh                    # Zero-dependency POSIX interactive launcher (stack + mode picker)
├── docker-compose.yml          # Shared Postgres + Flagsmith + Bootstrap + Docker Profiles
├── .env.example                # Shared environment variable contract
├── shared/
│   └── flags.schema.json       # Single source of truth for flags & offline fallback defaults
├── bootstrap/                  # Auto-seeds Flagsmith admin, project, flags, webhook & writes .env
├── cli/                        # Bidirectional sync CLI (`flags:sync` & `flags:pull` for TS/Py/Rust)
├── templates/                  # Source templates copied into ./workspace/ by start.sh
│   ├── mern/
│   │   ├── backend/            # Express + MongoDB + Local Eval + Webhook/SSE Hub
│   │   └── frontend/           # Vite + React (App.minimal.jsx & App.showcase.jsx)
│   ├── python-fastapi/         # FastAPI + flagsmith Python SDK (main_minimal.py & main_showcase.py)
│   └── rust-axum/              # Axum + flagsmith Rust crate (main_minimal.rs & main_showcase.rs)
└── README.md                   # Clean architecture diagram & 60-second quickstart
```

---

## 3. Shared Flag Schema (`shared/flags.schema.json`)
Both modes use these exact flag keys and offline fallback defaults:

1. **`demo_feature` (Boolean — Used in `Minimal` Mode):**
   - `defaultEnabled`: `true`, `defaultValue`: `null`
   - Proves SDK + DB connection in `Minimal` mode.
2. **`enable_notes_api` (Boolean — `Full Showcase` Backend Guard):**
   - `defaultEnabled`: `true`, `defaultValue`: `null`
   - Evaluated **on the backend** via Server-Side Local Evaluation (`requireFlag("enable_notes_api")`). Enables/disables `POST /api/notes` (kill-switch).
3. **`welcome_banner` (String — `Full Showcase` Direct Frontend SDK):**
   - `defaultEnabled`: `true`, `defaultValue`: `"Welcome to FlagKit Starter!"`
   - Evaluated **directly on the frontend** via the official `flagsmith` JS Client SDK (`VITE_FLAGSMITH_CLIENT_KEY`), refreshed live on SSE webhook events.
4. **`max_note_length` (Number — `Full Showcase` Frontend + Backend Validation):**
   - `defaultEnabled`: `true`, `defaultValue`: `100`
   - Enforces live character limit on both the frontend input counter and backend `POST /api/notes` validation.
5. **`ui_theme_config` (JSON — `Full Showcase` Remote Config + User Segment):**
   - `defaultEnabled`: `true`
   - `defaultValue`: `{"title": "Starter Notes", "accent": "#2563eb", "showTimestamps": true}`
   - Parsed as JSON on the frontend; supports user identity traits (`plan: "free" | "pro"`) for Flagsmith Segment overrides.

---

## 4. Technical & Flagsmith SDK Rules (Avoid Common Bugs)
1. **Self-Hosted Flagsmith URL:**
   - Inside Docker network: `http://flagsmith:8000/api/v1/`
   - From browser / host machine: `http://localhost:8000/api/v1/`
2. **`flagsmith-nodejs` Import Syntax:**
   - Always use named import: `const { Flagsmith } = require("flagsmith-nodejs");` (or `import { Flagsmith } from "flagsmith-nodejs";`). Never default-import.
3. **Dual-Key Architecture (Mandatory in `Full Showcase`):**
   - Frontend React MUST evaluate `welcome_banner` and `ui_theme_config` directly using the **Client-Side Environment Key** (`VITE_FLAGSMITH_CLIENT_KEY`) via the `flagsmith` browser SDK.
   - Backend Express MUST evaluate `enable_notes_api` and `max_note_length` using the **Server-Side Environment Key** (`FLAGSMITH_SERVER_KEY`) with `enableLocalEvaluation: true`.
4. **REST API Auth Header:**
   - Management API calls in `bootstrap/` and `cli/` use `Authorization: Api-Key <ADMIN_API_TOKEN>` against `/api/v1/...`.
5. **UI Simplicity Mandate:**
   - Keep `templates/mern/frontend/` **ultra-clean and minimalist** (single centered container `max-width: 640px`, clean basic borders, system font, zero heavy drawers/sidebars, ~50–60 lines for `App.minimal.jsx` and ~110–130 lines for `App.showcase.jsx`).
6. **Zero Host Runtime Dependency in `start.sh`:**
   - `start.sh` must be pure POSIX shell (`#!/usr/bin/env bash`) using only `cp`, `sed`, and `docker compose --profile <stack> up -d --build` so Python/Rust users do NOT need Node installed locally.
7. **Resilient Boot:**
   - Implement retry loops with backoff when waiting for Flagsmith, Postgres, or MongoDB inside Docker—never crash permanently on startup.