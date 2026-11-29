# FlagKit — Multi-Stack Starter Templates for Self-Hosted Flagsmith

> **Track 03: Build on Open Source Flagsmith**  
> *"Run Flagsmith yourself and build around it: an integration, a dashboard, a plugin or a starter template."*

---

## Table of Contents
- [1. Overview & Motivation](#1-overview--motivation)
  - [What FlagKit Provides: Production-Ready Starter Templates](#what-flagkit-provides)
- [2. Track 03 & Evaluation Criteria](#2-track-03--evaluation-criteria)
- [3. Architecture & Data Flow](#3-architecture--data-flow)
- [4. Getting Started (Scaffolding a Starter Template)](#4-getting-started-scaffolding-a-starter-template)
- [5. Flagsmith Implementation](#5-flagsmith-implementation)
  - [Dual-Key Architecture](#dual-key-architecture)
  - [Supported Flag Data Types](#supported-flag-data-types)
  - [Identities & Segments](#identities--segments)
  - [Server-Side Local Evaluation & Real-Time Sync](#server-side-local-evaluation--real-time-sync)
- [6. Polyglot Matrix: 9 Backends × 4 Frontends](#6-polyglot-matrix-9-backends--4-frontends)
  - [Unified Backend API Contract](#unified-backend-api-contract)
  - [Backend Implementation Details](#backend-implementation-details)
  - [Frontend Implementations](#frontend-implementations)
- [7. Developer Tooling & Schema CLI](#7-developer-tooling--schema-cli)
- [8. Multi-Project Architecture & Organisation Strategy](#8-multi-project-architecture--organisation-strategy)
- [9. Technical Considerations & Solved Edge Cases](#9-technical-considerations--solved-edge-cases)
- [10. Project Management: Stop, Reset, and Cleanup](#10-project-management-stop-reset-and-cleanup)
- [11. Verification & Testing](#11-verification--testing)

---

## 1. Overview & Motivation

### Background
Self-hosted [Flagsmith](https://flagsmith.com) provides an open-source feature-flagging platform. However, integrating it into a production-ready application requires navigating multiple configuration steps:

1. **Repetitive Provisioning**: Manually creating organisations, projects, environments (Development & Production), flags, segment rules, API keys, and webhooks for each new application.
2. **Key Segregation**: Differentiating client-side keys (used by frontend SDKs) from server-side keys (`ser.`), which are required for low-latency in-memory local evaluation.
3. **Internal Container Networking (SSRF)**: In Docker environments, Flagsmith's SSRF protection blocks webhooks sent to private/internal IPs, requiring explicit host exemptions and network aliases.
4. **Free-Plan Organisation Boundaries**: Self-hosted Flagsmith enforces `MAX_PROJECTS_IN_FREE_PLAN = 1` per organisation. Attempting to create multiple projects under a single organisation results in a `403 Plan Limit Exceeded` error.
5. **Multi-Stack Overhead**: Boilerplate and webhook synchronization logic typically need to be rewritten for each programming language.
6. **Schema Drift**: Maintaining flag identifiers across the dashboard, server guards, and client components without static type generation often introduces runtime errors.

### What FlagKit Provides
**FlagKit is a starter template platform built around unmodified, self-hosted open-source Flagsmith.**

Directly answering the Track 03 prompt (*"build around it: an integration, a dashboard, a plugin or a starter template"*), FlagKit scaffolds complete, production-ready starter templates for any framework combination.

Instead of being locked to a single framework or a bare-bones light bulb, FlagKit generates a fully wired project in `./workspace/<project_name>/` with your choice of backend, frontend, and starter template:

1. **Minimal ("Blank Canvas") Starter Template**:
   - A clean baseline designed to start building your own application immediately.
   - Includes database and SDK connectivity health checks plus one boolean flag (`demo_feature`) proving client-side evaluation without excess code.
2. **Full Showcase ("Mission Control") Starter Template**:
   - A complete reference application demonstrating all 4 Flagsmith data types, server-side local evaluation guards, segment overrides, and live SSE hot-reloading.
   - Ideal for learning and testing advanced Flagsmith patterns before writing production features.

---

## 2. Track 03 & Evaluation Criteria

| Evaluation Criterion | Implementation |
| --- | --- |
| **01. Use of Flagsmith** | Comprehensive integration with Flagsmith core capabilities: **all 4 data types** (Boolean, String, Number, JSON), **User Identities**, **Segment Overrides** (`crew_members`), **Server-Side Local Evaluation** (`ser.` key), **Client SDKs**, **REST Management API**, and **HMAC-verified Webhooks** with real-time SSE streaming. |
| **02. Impact** | Simplifies self-hosted Flagsmith adoption by automating container orchestration, network routing, key generation, and webhook wiring into a single guided setup. |
| **03. Creativity** | **Unified Polyglot API**: 9 backends $\times$ 4 frontends adhering to an identical REST/SSE contract. Includes in-browser webhook-to-UI latency metrics, instant hot-reloading without polling, and bidirectional static type generation (`flags:pull`). |
| **04. Ease of Reuse** | **Zero host dependencies**: Requires only Docker and Bash. Includes interactive project management (`./start.sh`, `./stop.sh`, `./reset.sh`) and isolated workspace generation. |

---

## 3. Architecture & Data Flow

```text
 ┌─────────────────────────────────────────────────────────────────────────────────────────────┐
 │                                       DOCKER COMPOSE                                        │
 │                                                                                             │
 │   ┌───────────────────────┐                    ┌────────────────────────────────────────┐   │
 │   │  Flagsmith Engine     │ ─── Webhook Hit ──▶│  Any of 9 Backends (:4000)             │   │
 │   │  - REST API (:8000)   │   (HMAC Signed)    │  - Local In-Memory Evaluation (RAM)    │   │
 │   │  - Task Processor     │                    │  - In-Process Cache Invalidation       │   │
 │   │  - PostgreSQL DB      │                    │  - SSE Broadcasting Hub                │   │
 │   └───────────────────────┘                    └──────────────────┬─────────────────────┘   │
 │               ▲                                                   │                         │
 │               │                                                   │ SSE (flag_update)       │
 │       Auto-Bootstrap                                              │                         │
 │     (Keys, Flags, Segments)                                       ▼                         │
 │               │                                ┌────────────────────────────────────────┐   │
 │   ┌───────────┴───────────┐                    │  Frontend (:5173 / :3000)              │   │
 │   │  Bootstrap Seeder     │                    │  - React / Next.js / Vanilla JS        │   │
 │   │  (Idempotent Seed)    │                    │  - Flagsmith Browser SDK (Client Key)  │   │
 │   └───────────────────────┘                    │  - Real-Time Live UI (No Refresh)      │   │
 │                                                └────────────────────────────────────────┘   │
 └─────────────────────────────────────────────────────────────────────────────────────────────┘
```

1. **Bootstrap**: Provisions admin user, organisation, project, environments (Development & Production), Server API key (`ser.`), Client API key, feature flags, user segment (`crew_members`), and webhook.
2. **Backend**: Fetches flag document on boot with `FLAGSMITH_SERVER_KEY` and caches it in memory. All flag evaluations happen in-process without network overhead.
3. **Webhook**: When any flag or segment is updated in Flagsmith (`http://localhost:8000`), the task processor sends an HMAC-signed POST request to `backend.flagkit.local:4000/api/flagsmith/webhook`.
4. **SSE Hot-Reload**: The backend verifies the HMAC signature, invalidates its local memory cache, and broadcasts a `flag_update` event to all open frontend connections via Server-Sent Events (SSE).
5. **Frontend**: The browser SDK re-evaluates flags, and the UI re-renders instantly (typical latency: 30–80ms).

---

## 4. Getting Started (Scaffolding a Starter Template)

### Prerequisites
* **Docker** (Docker Desktop or Docker Engine)
* **Bash** (macOS terminal, Linux shell, or Git Bash on Windows)
* No local language runtimes (Node.js, Python, Go, Rust, Java, etc.) are required on the host.

### Setup
```bash
git clone https://github.com/gL1TchE0/flagsmith-mern.git flagkit
cd flagkit
./start.sh
```

### Configuration Options
The launcher prompts for the following:
1. **Project Name**: Target folder created in `workspace/<project_name>`.
2. **Backend**:
   * `Node.js (Express + MongoDB)`
   * `Python (FastAPI)`
   * `Rust (Axum)`
   * `Go (net/http)`
   * `Java (Javalin)`
   * `.NET (ASP.NET Core)`
   * `Ruby (Sinatra + Puma)`
   * `PHP (built-in server)`
   * `Elixir (Plug + Bandit)`
3. **Frontend**:
   * `React (Vite, :5173)`
   * `Next.js (App Router, :3000)`
   * `JavaScript (vanilla Vite, :5173)`
   * `None (API only)`
4. **Template**:
   * `Minimal`: Single boolean flag (`demo_feature`) controlling a light bulb; displays database and Flagsmith SDK connectivity status.
   * `Full Showcase`: Mission Control dashboard demonstrating all 4 flag data types, user segments, server-side local evaluation, and real-time SSE hot-reloading.
5. **Flagsmith Admin Email**: Defaults to `admin@flagkit.dev`.

### Running Services

| Service | Address | Purpose |
| --- | --- | --- |
| **Application UI** | [http://localhost:5173](http://localhost:5173) (React / Vanilla) or [http://localhost:3000](http://localhost:3000) (Next.js) | Frontend application |
| **Backend REST API** | [http://localhost:4000/api/health](http://localhost:4000/api/health) | API and health check |
| **Flagsmith Dashboard** | [http://localhost:8000](http://localhost:8000) | Feature flag management |
| **Generated Code** | `./workspace/<project-name>/` | Scaffolded source files |

---

## 5. Flagsmith Implementation

### Dual-Key Architecture
* **Client-Side Key** (`FLAGSMITH_CLIENT_KEY` / `VITE_FLAGSMITH_CLIENT_KEY` / `NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY`): Used exclusively in the browser for client-side flag evaluation and identity assignment. Server secrets are not exposed to the client.
* **Server-Side Key** (`FLAGSMITH_SERVER_KEY`, prefixed with `ser.`): Used exclusively by backends to enable **Server-Side Local Evaluation**, evaluating critical business rules in-memory with sub-millisecond latency.

---

### Supported Flag Data Types

The **Full Showcase (Mission Control)** template demonstrates how each Flagsmith data type performs a real-world task:

```text
 ┌────────────────────────────────────────────────────────────────────────────────────────┐
 │ MISSION CONTROL (Full Showcase Template)                                               │
 │                                                                                        │
 │  [ launch_enabled ] (Boolean)     ──▶ Backend Guard: POST /api/launch (403 when OFF)   │
 │  [ mission_name ]   (String)      ──▶ Direct Frontend SDK: painted live on the rocket  │
 │  [ countdown_seconds ] (Number)   ──▶ Backend Local Eval: pushed over SSE (0 = instant)│
 │  [ rocket_livery ]  (JSON)        ──▶ Remote Config: {body, stripe, flame}             │
 │                                       + Segments: role="crew" overrides to Gold Livery │
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

1. **`launch_enabled` (Boolean — Server Guard)**:
   - Evaluated on the backend via Server-Side Local Evaluation (`requireFlag("launch_enabled")`).
   - `POST /api/launch` returns `HTTP 403 Forbidden` with `{ error: "Feature disabled", flag: "launch_enabled" }` when disabled.
   - If toggled OFF mid-countdown in Flagsmith, the launch is aborted live via SSE.
2. **`mission_name` (String — Client SDK Text)**:
   - Evaluated directly in the frontend via the Flagsmith browser SDK.
   - Updates made in Flagsmith are painted live on the UI without reloading.
3. **`countdown_seconds` (Number — Backend Parameter)**:
   - Evaluated by the backend and broadcast over SSE.
   - Toggling this flag **OFF** in Flagsmith bypasses the countdown, executing an immediate launch (recorded as 0s in the launch log).
4. **`rocket_livery` (JSON — Remote Config)**:
   - Defines color theme: `{"body": "#e2e8f0", "stripe": "#2563eb", "flame": "#f97316"}`.
   - Evaluated and parsed with fallback to schema defaults.

---

### Identities & Segments
FlagKit demonstrates Flagsmith's **Identity & Segments** engine:
* The Mission Control UI provides a **Visitor / Crew Member** role switcher.
* Selecting **Crew Member** invokes:
  ```javascript
  flagsmith.identify(userId, { role: "crew" });
  ```
* Flagsmith evaluates the `crew_members` segment rule (`role === "crew"`) and applies an override to `rocket_livery`, immediately switching the rocket from standard styling to a **gold livery**.

---

### Server-Side Local Evaluation & Real-Time Sync
Every backend evaluates flags locally in memory:
1. Flagsmith's background task processor sends a webhook to `http://backend.flagkit.local:4000/api/flagsmith/webhook`.
2. The backend verifies the HMAC signature using `FLAGSMITH_WEBHOOK_SECRET`.
3. The in-memory environment cache is refreshed.
4. The backend broadcasts a `flag_update` event via **Server-Sent Events (SSE)** at `/api/flags/stream`.
5. Connected browser clients receive the event and refresh their flags.
6. The frontend displays the round-trip latency metric (typically **30ms–100ms**).

---

## 6. Polyglot Matrix: 9 Backends × 4 Frontends

### Unified Backend API Contract
All 9 backends implement the identical REST API contract on port `4000`:

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/health` | `GET` | Health check and Flagsmith connectivity status |
| `/api/flags` | `GET` | Evaluated flag dictionary `{ source: "local_cache", flags: { ... } }` |
| `/api/flags/stream` | `GET` | Real-time SSE stream broadcasting `flag_update` |
| `/api/flagsmith/webhook` | `POST` | Webhook receiver with HMAC signature verification |
| `/api/launch` | `POST` | Launch trigger (guarded by `launch_enabled` local evaluation) |
| `/api/launches` | `GET` | Launch history log |

Because all backends share this contract, **any frontend works with any backend**.

---

### Backend Implementation Details

| Language | Framework | Flagsmith SDK | Local Evaluation Implementation |
| --- | --- | --- | --- |
| **Node.js** | Express + MongoDB | `flagsmith-nodejs` | In-process cache with on-demand refresh |
| **Python** | FastAPI | `flagsmith-python` | `Flagsmith(enable_local_evaluation=True)` in-process |
| **Rust** | Axum | `flagsmith` (Cargo) | Non-blocking evaluation wrapped in `tokio::task::spawn_blocking` |
| **Go** | `net/http` | `flagsmith-go-sdk` | Dynamic route activation based on schema flags |
| **Java** | Javalin (Virtual Threads) | `flagsmith-java-sdk` | Thread-safe in-memory cache |
| **.NET** | ASP.NET Core Minimal API | `flagsmith-dotnet-sdk` | Document evaluation via offline handler |
| **Ruby** | Sinatra + Puma | `flagsmith-ruby-sdk` | Multi-threaded Puma workers supporting persistent SSE connections |
| **PHP** | Built-in CLI Server | `flagsmith-php-sdk` | Multi-worker process model with file-cached environment doc & SSE polling |
| **Elixir** | Plug + Bandit | `flagsmith-elixir` | Environment document stored in GenServer state |

---

### Frontend Implementations
1. **React**: Vite + React 18, `@flagsmith/react` and `flagsmith` SDK.
2. **Next.js**: Next.js App Router with client components (`"use client"`) and server-component fallback defaults.
3. **JavaScript (Vanilla)**: Standard HTML/CSS and vanilla JavaScript with zero framework dependencies (uses official browser SDK).
4. **None**: API-only mode for microservices, mobile, or CLI use cases.

---

## 7. Developer Tooling & Schema CLI

FlagKit includes a CLI for bidirectional synchronization between your codebase and Flagsmith:

```bash
# Push schema definitions into Flagsmith (creates missing flags via REST API)
npm run flags:sync

# Preview schema changes without modifying remote state
npm run flags:sync -- --dry-run

# Push schema and reset remote flag values to local schema defaults
npm run flags:sync -- --reset

# Pull live flag definitions from Flagsmith and generate static type definitions
npm run flags:pull
```

`npm run flags:pull` inspects the active Flagsmith environment and generates typed definitions:
* **TypeScript**: `shared/flags.types.d.ts`
* **Python**: Dataclasses
* **Rust**: Strongly typed structs

---

## 8. Multi-Project Architecture & Organisation Strategy

### The 1 Project per Organisation Limitation
Self-hosted Flagsmith's open-source version enforces `MAX_PROJECTS_IN_FREE_PLAN = 1` per organisation. Creating multiple projects under the same organisation triggers a `403 Plan Limit Exceeded` error.

### How FlagKit Handles Multi-Project Workflows:
1. **New Organisation under the Same Profile (Default)**:
   * Reuses the existing admin profile (`admin@flagkit.dev`).
   * When creating additional projects via `./start.sh`, FlagKit provisions a dedicated organisation (`FlagKit: <project_name>`) assigned to the same user account.
   * In the Flagsmith dashboard, the top-left organisation dropdown allows switching between projects under a single login.
2. **Separate User Profile**:
   * Developers may optionally specify a different email when prompted by `./start.sh` to isolate projects to separate accounts.
3. **Workspace Isolation**:
   * Each project is generated into its own directory under `workspace/<project_name>/`.
   * Node/Express uses a dedicated database: `mongodb://mongodb:27017/${PROJECT_NAME}` to avoid storage collisions.
   * Project metadata is stored in `workspace/<project_name>/.flagkit-meta`.

---

## 9. Technical Considerations & Solved Edge Cases

* **SSRF Protection on Webhooks**: Flagsmith blocks webhooks sent to private/internal IPs by default. In `docker-compose.yml`, every backend is given the network alias `backend.flagkit.local`, and Flagsmith is configured with `SSRF_ALLOWED_HOSTS: backend.flagkit.local`.
* **Dotted Hostnames**: Flagsmith's URL validator rejects single-label hostnames like `http://backend:4000`. The `backend.flagkit.local` alias satisfies this requirement across all backends.
* **Rust SDK Blocking Calls**: The Flagsmith Rust SDK performs blocking network requests. FlagKit wraps evaluation calls in `tokio::task::spawn_blocking` to avoid stalling Axum's async runtime.
* **Defensive JSON Parsing**: Flagsmith stores JSON flag values as raw strings. Backends and frontends implement defensive JSON parsing with schema fallbacks to prevent runtime crashes from malformed JSON input.
* **Asynchronous Task Processing**: Webhooks are handled by Flagsmith's background task processor (`flagsmith-task-processor`), ensuring reliable delivery under high request volumes.

---

## 10. Project Management: Stop, Reset, and Cleanup

### Stopping Containers
```bash
# Stop a specific project's containers (keeps Flagsmith and Postgres running)
./stop.sh my-flagkit-app

# Interactive prompt to select a project, or shut down all containers
./stop.sh
```

### Resetting the Environment
```bash
./reset.sh
```
`./reset.sh` requires typing `reset` to prevent accidental deletion. It prunes generated projects in `workspace/`, clears PostgreSQL and MongoDB volumes, removes `.env`, and optionally prunes built images.

### Cleaning Up User Profiles
To remove non-admin user profiles from Flagsmith without resetting volumes:
```bash
ADMIN_EMAIL=$(grep FLAGSMITH_ADMIN_EMAIL .env | cut -d '=' -f2 || echo "admin@flagkit.dev")
docker compose exec -T postgres psql -U postgres -d flagsmith -c "DELETE FROM users_ffadminuser WHERE email != '${ADMIN_EMAIL:-admin@flagkit.dev}';"
```

---

## 11. Verification & Testing

The setup can be validated using the following steps:

### 1. Health & Connectivity Check
```bash
curl -s http://localhost:4000/api/health | jq .
```
**Expected Output**: `status: "ok"`, `flagsmithConnected: true`.

### 2. In-Process Evaluated Flags
```bash
curl -s http://localhost:4000/api/flags | jq .
```
**Expected Output**: JSON dictionary containing evaluated flags with `source: "local_cache"`.

### 3. Server Guard Verification (Local Evaluation)
1. Open the Flagsmith dashboard at [http://localhost:8000](http://localhost:8000).
2. Navigate to your project $\rightarrow$ **Development** environment $\rightarrow$ **Features**.
3. Toggle `launch_enabled` to **OFF**.
4. Test the launch endpoint:
   ```bash
   curl -i -X POST http://localhost:4000/api/launch
   ```
**Expected Output**: `HTTP/1.1 403 Forbidden` with:
```json
{"error": "Feature disabled", "flag": "launch_enabled"}
```

### 4. Real-Time SSE Hot-Reload
1. Open the UI at [http://localhost:5173](http://localhost:5173) (or [http://localhost:3000](http://localhost:3000)).
2. In Flagsmith, update `mission_name` to `"Voyager 1"` and click **Save**.
3. The frontend updates immediately without a page refresh, displaying the webhook-to-client round-trip latency.

### 5. Identity & Segment Override
1. In the UI, click the **Crew Member** role toggle.
2. The rocket color updates to **Gold** immediately via the `crew_members` segment override.

---

## 12. Repository Structure

```text
flagsmith-mern/
├── AGENTS.md                   # Architectural contract and system specifications
├── start.sh                    # Interactive launcher (project, backend, frontend, template)
├── stop.sh                     # Project-aware container stopper
├── reset.sh                    # Clean environment reset script
├── docker-compose.yml          # Postgres + Flagsmith + Task Processor + 12 stack profiles
├── .env.example                # Shared environment variable template
├── shared/
│   ├── flags.schema.json       # Fallback union schema & defaults
│   └── flags.types.d.ts        # Generated TypeScript definitions
├── bootstrap/                  # Auto-seeder container (seed.js, segments.js, Dockerfile)
├── cli/                        # Bidirectional sync CLI (sync-flags.js, pull-flags.js)
├── templates/
│   ├── backends/               # 9 backends (express, python-fastapi, rust-axum, go, java, dotnet, ruby, php, elixir)
│   ├── frontends/              # 3 frontends (react, nextjs, vanilla)
│   └── schemas/                # flags.minimal.json, flags.showcase.json
├── workspace/<project>/        # Generated active project directory (git-ignored)
└── README.md                   # Platform documentation
```

---

*Built with ❤️ for the Flagsmith Hackathon (Track 03: Build on Open Source Flagsmith).*
