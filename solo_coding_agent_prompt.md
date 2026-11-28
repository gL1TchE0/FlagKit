# Coding Agent Kickoff Prompt (Solo Build)

Save `AGENTS.md` in the root of your repository, commit it, and paste the prompt below directly into your coding agent:

---

> Read `AGENTS.md` in the root of this repository carefully and follow every architectural rule and contract strictly.
>
> We are refactoring this repository into **FlagKit**—a zero-config, multi-framework starter platform built around self-hosted Flagsmith. When a user runs `./start.sh` (pure POSIX shell, zero Node requirement on the host machine), they choose:
> 1. **Framework Stack:** `1) MERN` (MongoDB + Express + React), `2) Python` (FastAPI), or `3) Rust` (Axum)
> 2. **Template Mode:** `1) Minimal ("Blank Canvas")` or `2) Full Showcase` *(default)*
>
> Work step-by-step and verify each step before moving to the next:
>
> ### Step 1: Shared Flag Schema & Auto-Bootstrap (`shared/` & `bootstrap/`)
> - Update `shared/flags.schema.json` with the exact 5 flags defined in `AGENTS.md` Section 3 (`demo_feature`, `enable_notes_api`, `welcome_banner`, `max_note_length`, `ui_theme_config`).
> - Update `bootstrap/seed.js` so on first boot it waits for `http://flagsmith:8000/health`, registers the default admin user (idempotent if already initialized), creates the project, seeds all 5 flags with their defaults, registers the Express webhook (`http://mern-backend:4000/api/flagsmith/webhook`), and writes `CLIENT_KEY`, `SERVER_KEY`, and `ADMIN_API_TOKEN` into `.env`.
>
> ### Step 2: Simplified MERN Backend (`templates/mern/backend/`)
> - Keep Express + MongoDB + `flagsmith-nodejs` (`enableLocalEvaluation: true`) + Webhook/SSE hot-reload stream (`GET /api/flags/stream` and `POST /api/flagsmith/webhook`).
> - Replace any complex domain routes with a minimal `Note` model (`GET /api/notes`, `POST /api/notes`) protected by reusable `requireFlag("enable_notes_api")` middleware and validated against the numeric `max_note_length` flag.
> - Also provide `server.minimal.js` for `Minimal` mode (just DB health check + `demo_feature`).
>
> ### Step 3: Ultra-Clean React Starter UI (`templates/mern/frontend/`)
> - **Strict UI Rule:** Keep the UI minimal and uncluttered—single centered container (`max-width: 640px`), clean basic styling, system fonts, no bulky sidebars or heavy drawers—so any developer cloning this repo can read and understand the entire Flagsmith integration in 2 minutes.
> - Build `src/App.minimal.jsx` (~50–60 lines): initializes the official `flagsmith` JS Client SDK (`VITE_FLAGSMITH_CLIENT_KEY`, `api: "http://localhost:8000/api/v1/"`) with offline fallbacks, and renders one clean card showing `Database: Connected`, `Flagsmith: Connected`, and the live boolean state of `demo_feature` (`ON` / `OFF`).
> - Build `src/App.showcase.jsx` (~110–130 lines): connects to both the **Frontend `flagsmith` JS Client SDK** AND the backend SSE stream (`http://localhost:4000/api/flags/stream`) so toggling any flag in `localhost:8000` triggers an instant live re-render (tracking reload latency in ms). Showcase all 4 flag types cleanly on one page:
>   1. **String Flag (`welcome_banner` — Direct Frontend Client SDK):** Slim top banner showing the live string value (hidden when OFF).
>   2. **JSON Flag (`ui_theme_config` — Direct Frontend Client SDK + User Segment):** Dynamically sets card title, button accent color, and timestamp visibility from `{ title, accent, showTimestamps }`. Include a simple 2-button pill (`[ Free User ]` | `[ Pro User ]`) calling `flagsmith.identify(userId, { plan })` so Flagsmith segments update live.
>   3. **Number Flag (`max_note_length`):** Live character counter (`0 / 100`) on the note input box.
>   4. **Boolean Flag (`enable_notes_api` — Backend Guard):** `"Save Note"` button calling `POST /api/notes` and listing notes from `GET /api/notes` (shows `"Disabled by backend flag"` when OFF).
> - Add a compact 1-line status footer (`Frontend SDK • Backend Local Eval • Last Hot-Reload: Xms`) with a simple `<details>` toggle to inspect raw flag JSON.
>
> ### Step 4: Lightweight Python & Rust Templates + Multi-Language Typegen CLI
> - Create `templates/python-fastapi/` (`Dockerfile`, `requirements.txt`, `main_minimal.py`, `main_showcase.py`) and `templates/rust-axum/` (`Dockerfile`, `Cargo.toml`, `main_minimal.rs`, `main_showcase.rs`) using the official Flagsmith SDKs in local evaluation mode for the same flags.
> - Update `cli/sync-flags.js` (`flags:sync` & `flags:pull`) to sync `shared/flags.schema.json` to Flagsmith and generate typed flag constants for TypeScript (`flags.types.d.ts`), Python (`flags.py`), and Rust (`flags.rs`).
>
> ### Step 5: Docker Compose Profiles, `./start.sh` & `README.md`
> - Update `docker-compose.yml` with Docker Compose `profiles` (`mern`, `python`, `rust`) so only Flagsmith + Postgres + Bootstrap + the chosen stack build and boot.
> - Create `start.sh` (`chmod +x start.sh`) to prompt for Stack and Mode, copy the chosen template into `./workspace/`, activate the `Minimal` or `Showcase` entry file, and run `docker compose --profile <stack> up -d --build`.
> - Update `README.md` with a clean architecture diagram and 60-second quickstart.