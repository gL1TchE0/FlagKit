# FlagKit MERN: Frontend

Vite + React 19 + Tailwind v4 sandbox that hot-reloads Flagsmith flags over SSE.

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

Works with **no backend running**: flags fall back to `shared/flags.schema.json`, the DevTools badge shows `OFFLINE_FALLBACK`, tasks are stored in `localStorage`, and the stream retries with backoff (1s → 15s). When the backend comes up, the app goes `LIVE_SSE` automatically, with no reload needed.

## Env vars

| Var | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:4000` | Express backend, as reached **from the browser** |
| `VITE_FLAGSMITH_URL` | `http://localhost:8000` | Flagsmith dashboard link in the DevTools drawer |

## Layout

```text
src/
├── flagsmith/                  # Reusable React SDK
│   ├── FlagsmithHotProvider.jsx  REST snapshot + EventSource + offline fallback + event log
│   ├── hooks.js                  useFeature(name) / useFlagDevTools()
│   ├── schemaDefaults.js         reads @shared/flags.schema.json, parses JSON values
│   └── fallbackUsers.js          demo users when GET /api/users is unreachable
├── hooks/useAppConfig.js       validated app_config (maxItems, accentColor → --accent)
├── components/
│   ├── FlagDevTools.jsx          bottom DevTools drawer
│   ├── VipBanner.jsx             vip_banner
│   ├── AnalyticsPanel.jsx        pro_analytics → GET /api/analytics
│   ├── TaskBoard.jsx             app_config.maxItems → GET/POST /api/tasks
│   └── MaintenanceOverlay.jsx    maintenance_mode
└── pages/Workspace.jsx
```

### Using the hooks

```jsx
import { useFeature, useFlagDevTools } from "./flagsmith";

const { enabled, value, source, loading } = useFeature("vip_banner");
const { flags, status, eventLog, activeUser, setActiveUser } = useFlagDevTools();
```

## Docker (for `docker-compose.yml`)

The image imports `../shared/flags.schema.json`, so the **build context must be the repo root**:

```yaml
frontend:
  build:
    context: .
    dockerfile: frontend/Dockerfile
  ports:
    - "5173:5173"
  environment:
    VITE_API_URL: http://localhost:4000   # browser-side URL, not http://backend:4000
  depends_on:
    - backend
```

`frontend/Dockerfile.dockerignore` keeps the host's `node_modules` out of the image (BuildKit reads it automatically).

## Backend contract notes

The UI follows `AGENTS.md` §3.2 and accepts a few variations so integration won't break:
- `GET /api/tasks` may return `[...]` or `{ tasks: [...] }`; each task may use `_id` or `id`.
- `POST /api/tasks` sends `{ title, userId }`. Any 4xx `{ error }` message (e.g. hitting `maxItems`) is shown to the user.
- `GET /api/analytics?userId=` returns any object of stats; numeric fields become cards (keys containing `rate`/`percent` render as %).
- `flags[*].value` for `json` flags may be a string or an object; strings are `JSON.parse`d with schema-default fallback.
- SSE `flag_update` events without `changedFlag` are diffed client-side to show which flags changed.
