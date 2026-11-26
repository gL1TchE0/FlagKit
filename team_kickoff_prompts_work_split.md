# Team Kickoff Guide & Coding Agent Prompts

## Step 0: 2-Minute Repo Setup (Do This Together First)
Before starting your coding agents:
1. Save `AGENTS.md` in the root of your `flagsmith` folder.
2. Create `shared/flags.schema.json` using the JSON block in Section 3.1 of `AGENTS.md`.
3. Commit both files to `main` and push to GitHub so both of you pull the exact same starting point:
   ```bash
   git add AGENTS.md shared/flags.schema.json
   git commit -m "chore: add AGENTS.md and shared flag schema contract"
   git push -u origin main
   ```
4. Create your separate branches:
   - **Person A:** `git checkout -b feat/backend-infra-cli`
   - **Person B:** `git checkout -b feat/frontend-devtools`

---

## Prompt for Person A (Infra, Auto-Bootstrap, Express/SSE Backend & Sync CLI)
Copy and paste this exact prompt into Person A's coding agent:

> Read `AGENTS.md` carefully before writing any code. It defines our full architecture, API contracts, Flagsmith SDK gotchas, and strict 2-person work split.
>
> **Your Role: Person A (Infrastructure, Auto-Bootstrap, Backend & Sync CLI)**
> - You ONLY own: `docker-compose.yml`, `.env.example`, root `package.json`, `bootstrap/`, `cli/`, and `backend/`.
> - **DO NOT create or edit anything inside `frontend/`** — Person B owns the entire frontend and is building against the REST/SSE contracts in `AGENTS.md` Section 3.
> - **DO NOT modify Flagsmith's source code** — we run Flagsmith via its official Docker image.
>
> **Build Plan (Work step-by-step and verify each step before moving to the next):**
> 1. **Backend (`backend/`):**
>    - Set up an Express + Mongoose (MongoDB) server on port `4000` with CORS enabled for `http://localhost:5173`.
>    - Create `backend/services/flagsmith.js` using `{ Flagsmith } = require("flagsmith-nodejs")` with `enableLocalEvaluation: true`, automatic fallback to `shared/flags.schema.json` when Flagsmith is offline, and safe JSON parsing for `json` type flags.
>    - Implement all endpoints strictly matching Section 3.2 of `AGENTS.md`: `GET /api/health`, `GET /api/users` (auto-seed the 3 demo users in MongoDB on startup), `GET /api/flags`, `GET /api/flags/stream` (SSE hub), `POST /api/flagsmith/webhook` (triggers `updateEnvironment()` + broadcasts SSE `flag_update`), `GET/POST /api/tasks`, and `GET /api/analytics` protected by reusable `requireFlag("pro_analytics")` middleware.
> 2. **Bidirectional Sync CLI (`cli/`):**
>    - Build `cli/sync-flags.js` (`npm run flags:sync`) to read `shared/flags.schema.json` and create/update missing flags in self-hosted Flagsmith via its Management REST API.
>    - Build `cli/pull-flags.js` (`npm run flags:pull`) to fetch live flags from Flagsmith and generate `shared/flags.types.d.ts` with strict TypeScript types.
> 3. **Zero-Click Auto-Bootstrap (`bootstrap/seed.js`) & `docker-compose.yml`:**
>    - Extend the existing `docker-compose.yml` to add `mongodb`, `bootstrap`, `backend`, and `frontend` services alongside the existing `flagsmith`, `flagsmith-task-processor`, and `postgres` services.
>    - Write `bootstrap/seed.js` so on first boot it waits for `http://flagsmith:8000/health`, registers the default admin user (idempotent if already created), creates the `FlagKit MERN` project, seeds all flags from `shared/flags.schema.json`, creates a Server-side Environment Key, registers the webhook `http://backend:4000/api/flagsmith/webhook`, and writes the generated keys into a shared `.env` file.
>
> Start with Step 1 (`backend/`) first, verify it runs cleanly against my local Flagsmith on `http://localhost:8000`, and show me how to test it before moving to Step 2.

---

## Prompt for Person B (React Hot-Reload Provider, DevTools Drawer & SaaS Sandbox UI)
Copy and paste this exact prompt into Person B's coding agent:

> Read `AGENTS.md` carefully before writing any code. It defines our full architecture, API contracts, Flagsmith SDK gotchas, and strict 2-person work split.
>
> **Your Role: Person B (Frontend, Hot-Reload Provider, DevTools Drawer & Sandbox UI)**
> - You ONLY own: everything inside `frontend/`.
> - **DO NOT create or edit `docker-compose.yml`, `backend/`, `bootstrap/`, or `cli/`** — Person A owns those and is implementing the exact REST & SSE endpoints in `AGENTS.md` Section 3.2.
> - **Important:** Design the frontend so it works **immediately even if the backend isn't running yet** by gracefully falling back to `shared/flags.schema.json` defaults and marking the connection status as `OFFLINE_FALLBACK`.
>
> **Build Plan (Work step-by-step and verify each step):**
> 1. **Scaffold Vite + React + Tailwind (`frontend/`):**
>    - Initialize a clean Vite + React app in `frontend/` (port `5173`) with a `Dockerfile` ready for Person A's `docker-compose.yml`.
>    - Read `VITE_API_URL` (default `http://localhost:4000`).
> 2. **Hot-Reload Provider & Typed Hooks (`frontend/src/flagsmith/`):**
>    - Build `<FlagsmithHotProvider>` that fetches initial flags from `GET /api/flags?userId=...` and opens an `EventSource` connection to `GET /api/flags/stream?userId=...`.
>    - On every `flag_update` SSE event, immediately update React state, calculate propagation latency (`Date.now() - serverTimestamp`), and append the event to an in-memory event log.
>    - If the SSE stream drops or backend is unreachable, automatically fall back to `shared/flags.schema.json` defaults and set status to `OFFLINE_FALLBACK`.
>    - Export clean reusable hooks: `useFeature(flagName)` (returning `{ enabled, value, source, loading }`) and `useFlagDevTools()` (returning all flags, connection status, event log, active user, and `setActiveUser`).
> 3. **MERN SaaS Sandbox Workspace (`frontend/src/pages/`):**
>    - Build a sleek, modern single-page task/workspace dashboard that showcases all 4 flags live:
>      - `vip_banner`: Animated top announcement banner rendering dynamic string `value`.
>      - `pro_analytics`: Analytics cards fetching `GET /api/analytics` when enabled, or showing a clean "Upgrade to Pro / Enable `pro_analytics`" locked card when disabled.
>      - `app_config`: Live accent color (`accentColor`) and task creation limit (`maxItems`) enforced against `GET/POST /api/tasks`.
>      - `maintenance_mode`: Full-screen emergency maintenance overlay when toggled ON (while keeping the DevTools drawer accessible so judges can inspect it).
> 4. **Interactive Flagsmith DevTools Overlay Drawer (`frontend/src/components/FlagDevTools.jsx`):**
>    - Build a collapsible developer drawer anchored to the bottom of the screen showing:
>      - Connection badge (`LIVE_SSE` in green vs `OFFLINE_FALLBACK` in amber).
>      - Live table of all flags (`ON`/`OFF` pill, live value/JSON preview).
>      - Real-time **Webhook → SSE Event Stream** showing timestamp, changed flag name, and propagation latency in `ms`.
>      - **MongoDB User Identity Switcher** (`Anonymous`, `Alex (Free)`, `Maya (Pro)`, `Sam (Beta)`) fetched from `GET /api/users` (with local fallback list) that reconnects the flag context for the chosen user.
>
> Start with Step 1 and Step 2 first, verify the Vite dev server runs cleanly on `http://localhost:5173`, and then build Steps 3 and 4.