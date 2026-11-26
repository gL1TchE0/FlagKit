# FlagKit MERN

A zero-config **MERN starter platform around self-hosted [Flagsmith](https://flagsmith.com)**: one command boots Flagsmith, MongoDB, an Express API and a React app. Flipping a flag in the Flagsmith dashboard updates the UI in milliseconds, with no polling and no page refresh.

```
Flagsmith (:8000) ──webhook──▶ Express (:4000) ──SSE──▶ React (:5173)
      ▲                          │ flagsmith-nodejs, local evaluation (flags in RAM)
      └──── environment doc ─────┘ MongoDB: users (traits) + tasks
```

Flagsmith runs **unmodified** from its official Docker image. Everything talks to it through its REST Management API, webhooks and the `flagsmith-nodejs` SDK.

> **Testing the whole stack?** Follow **[TESTING.md](TESTING.md)**, a step-by-step walkthrough from a fresh clone.

## Quickstart

```bash
docker compose up --build
```

| URL | What |
| --- | --- |
| http://localhost:5173 | Sandbox app + DevTools drawer |
| http://localhost:8000 | Flagsmith dashboard. Login `admin@flagkit.dev`, password in `.env` (`FLAGSMITH_ADMIN_PASSWORD`) |
| http://localhost:4000/api/health | Backend health |

On first boot the **bootstrap** container (idempotent, safe on every `up`):
1. waits for Flagsmith, then creates the admin account with a generated password
2. creates organisation **FlagKit**, project **FlagKit MERN** and environment **Development**
3. creates the flags in [`shared/flags.schema.json`](shared/flags.schema.json)
4. creates demo segments: `pro_users` (`plan = pro`) and `beta_testers` (`betaTester = true`), with overrides
5. creates a **server-side key** (`ser.…`) for local evaluation
6. registers the webhook `http://backend.flagkit.local:4000/api/flagsmith/webhook`, HMAC-signed
7. writes all keys to `./.env` (for the CLI) and a shared volume (for the backend)

The backend serves schema defaults until the key appears, then connects on its own. No restart is needed.

### Try it
Open the dashboard → FlagKit MERN → Development and toggle `vip_banner`, edit `app_config` (e.g. `{"maxItems": 2, "accentColor": "#ef4444"}`), or flip `maintenance_mode`. In the app's DevTools drawer, switch between **Alex (Free)**, **Maya (Pro)** and **Sam (Beta)** to see segment overrides.

## Flag sync CLI

```bash
npm run flags:sync              # push shared/flags.schema.json -> Flagsmith (creates missing flags)
npm run flags:sync -- --dry-run # preview
npm run flags:sync -- --reset   # also reset environment values to schema defaults
npm run flags:pull              # Flagsmith -> shared/flags.types.d.ts (typed FlagName / FlagValues)
npm run flags:pull -- --check   # exit 1 if the types are stale (CI)
```

The CLI reads `.env` (written by bootstrap). No `npm install` is needed: it uses only Node 20 built-ins.

## Repository

| Path | Owner | What |
| --- | --- | --- |
| `docker-compose.yml` | A | Flagsmith + Postgres + MongoDB + bootstrap + backend + frontend |
| `bootstrap/` | A | Zero-click seeder (`seed.js`, demo `segments.js`) |
| `cli/` | A | `sync-flags.js`, `pull-flags.js`, shared Management API client in `cli/lib/` |
| `backend/` | A | Express API: local evaluation, webhook → SSE hub, `requireFlag()` middleware |
| `frontend/` | B | Vite + React: `<FlagsmithHotProvider>`, `useFeature()`, DevTools drawer |
| `shared/` | both | `flags.schema.json` (contract), `flags.types.d.ts` (generated) |

API contract: see [AGENTS.md §3.2](AGENTS.md).

## Running pieces outside Docker

```bash
docker compose up -d postgres migrate-db flagsmith flagsmith-task-processor mongodb bootstrap
npm --prefix backend install && npm run dev:backend      # reads FLAGSMITH_SERVER_KEY from ./.env
npm --prefix frontend install && npm run dev:frontend
```

When the backend runs on the host, Flagsmith (in Docker) must reach it at `http://host.docker.internal:4000/...`. Set `FLAGSMITH_WEBHOOK_URL` and add that host to `SSRF_ALLOWED_HOSTS` in `docker-compose.yml`.

## Gotchas we hit (so you don't)

- **Flagsmith blocks webhooks to private IPs** (SSRF protection). Compose sets `SSRF_ALLOWED_HOSTS=backend.flagkit.local` to exempt only our backend.
- **Webhook hosts need a dotted name.** `http://backend:4000` is rejected as an invalid URL, so the backend gets the network alias `backend.flagkit.local`.
- **Local evaluation needs a server-side key** (`ser.…`), not the client environment key.
- **Flagsmith stores JSON values as strings.** The backend `JSON.parse`s `json` flags and falls back to the schema default on bad JSON.
- **Webhooks are queued** by `flagsmith-task-processor`, which adds ~0.1–2.5s before delivery. After that, webhook → UI is typically <150ms.
- If Flagsmith goes down, flags **keep evaluating from RAM** (`source: local_cache`). Schema defaults (`offline_fallback`) are used only if Flagsmith was never reachable.
- Docker build contexts are the **repo root** (the images need `shared/`). Each image has its own `Dockerfile.dockerignore`.

## Reset everything

```bash
docker compose down -v && rm .env
```
