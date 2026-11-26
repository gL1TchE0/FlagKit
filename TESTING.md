# Testing FlagKit MERN end to end

This guide takes you from a fresh clone to the full stack running on your machine, then through every feature. Allow about 10 minutes; the first build spends most of that downloading images.

## What you need

- **Docker Desktop**, running
- **Git**
- **Node.js 20+**, only for the CLI checks in step 8

These ports must be free: **8000, 8001, 4000, 5173, 27017**. If another Flagsmith, MongoDB or dev server is using one of them, stop it first. Run `docker ps` to see what's running.

## 1. Get the code

First time:

```bash
git clone https://github.com/gL1TchE0/flagsmith-mern.git
cd flagsmith-mern
git checkout integration/full-stack
```

Already cloned:

```bash
git fetch origin
git checkout integration/full-stack
git pull
```

> `integration/full-stack` has the backend, CLI, bootstrap and frontend together. Once the feature PRs are merged, use `main` instead.

## 2. Start everything

```bash
docker compose up --build -d
docker compose logs -f bootstrap
```

Wait until the log ends with:

```
[bootstrap] Done ✔
```

Then press `Ctrl+C`. That only stops the log view; the containers keep running.

Nothing needs configuring by hand. The bootstrap container creates the Flagsmith admin account, the project, the 4 flags, two demo segments, a server-side key and the webhook. It writes everything to a new `.env` file in the repo root. Each machine generates its own `.env`, and it is never committed.

## 3. Check the stack is healthy

Open http://localhost:4000/api/health in a browser. You should see:

```json
{ "status": "ok", "flagsmithConnected": true, "mongoConnected": true, ... }
```

If `flagsmithConnected` is `false`, wait 10 seconds and refresh. The backend connects as soon as bootstrap has written the key.

## 4. Open both apps

| App | URL | Notes |
| --- | --- | --- |
| Sandbox app | http://localhost:5173 | The **DevTools** drawer at the bottom should show a green `LIVE_SSE` badge |
| Flagsmith dashboard | http://localhost:8000 | Log in as `admin@flagkit.dev`. The password is `FLAGSMITH_ADMIN_PASSWORD` in your `.env` |

In Flagsmith, open **FlagKit MERN → Development → Features**. Put the two windows side by side.

## 5. Toggle flags and watch the app update live

Change each flag in Flagsmith and save. The app should update **without a page refresh**, usually within 1–3 seconds. Most of that delay is Flagsmith queueing its webhook; from the backend to the browser it's about 100ms.

| Change in Flagsmith | Expected in the app |
| --- | --- |
| `vip_banner`: turn **on** and set the value to any text | A banner slides in at the top with your text |
| `app_config`: set the value to `{"maxItems": 2, "accentColor": "#ef4444"}` | Accent turns red; the task input locks after 2 tasks |
| `maintenance_mode`: turn **on**, then **off** | A full-screen maintenance lock appears and then clears. The DevTools drawer stays clickable the whole time |
| `pro_analytics`: turn **on** | Analytics cards unlock for every user |

Every change also appears in the drawer's **Webhook → SSE event stream** panel, with its latency in ms.

## 6. Test per-user flags (segments)

Turn `pro_analytics` back **off** first. Then pick each user in the drawer's **MongoDB user identity** panel:

| User | Traits | Expected |
| --- | --- | --- |
| Anonymous / Alex (Free) | `plan: free` | Defaults: analytics locked, indigo accent, 5-task limit |
| Maya (Pro) | `plan: pro` | Analytics unlocked, green accent, 10-task limit |
| Sam (Beta) | `plan: pro`, `betaTester: true` | Same as Maya, plus the VIP beta banner |

These come from the `pro_users` and `beta_testers` segments that bootstrap created. You can see them under **Segments** in Flagsmith.

## 7. Test failure and recovery

```bash
docker compose stop flagsmith   # app keeps working: the backend evaluates flags from its in-memory copy
docker compose start flagsmith

docker compose stop backend     # badge turns amber OFFLINE_FALLBACK, schema defaults are shown
docker compose start backend    # badge goes back to green LIVE_SSE on its own, no refresh
```

## 8. Test the flag sync CLI

Run these from the repo root (Node 20+, no `npm install` needed):

```bash
npm run flags:sync -- --dry-run   # all 4 flags should be "unchanged"
npm run flags:pull                # regenerates shared/flags.types.d.ts
npm run flags:pull -- --check     # "up to date"
```

To check that sync really works, delete a flag in the Flagsmith dashboard, then run `npm run flags:sync`. It should report that flag as `created`.

## 9. Optional: poke the API directly

Open these in a browser:

| URL | Expected |
| --- | --- |
| http://localhost:4000/api/users | The 3 demo users from MongoDB |
| http://localhost:4000/api/flags?userId=user_pro | Flags evaluated for Maya, `"source": "local_cache"` |
| http://localhost:4000/api/analytics?userId=user_free | `403 {"error":"Feature disabled","flag":"pro_analytics"}` |
| http://localhost:4000/api/analytics?userId=user_pro | MongoDB task stats |

## 10. Clean up

Stop everything but keep the data:

```bash
docker compose down
```

Full reset, so bootstrap starts from scratch next time:

```bash
docker compose down -v
```

Then **delete the `.env` file** in the repo root.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `port is already allocated` | Something else is on 8000, 8001, 4000, 5173 or 27017. Find it with `docker ps` and stop it |
| Bootstrap fails with *"password is unknown"* | An earlier run left an admin account but `.env` is gone. Run `docker compose down -v`, delete `.env`, then start again |
| Badge stays amber | Run `docker compose logs backend` and look for `Connected: environment cached in RAM`. If it's missing, check `docker compose logs bootstrap` |
| Flag changes don't reach the app | Run `docker compose logs backend` and look for `[webhook] FLAG_UPDATED ...` lines. If there are none, check that `flagsmith-task-processor` is running (`docker compose ps`); it delivers the webhooks |
| Browser shows an old version of the app | Hard-refresh (`Ctrl+Shift+R`), or rebuild: `docker compose up --build -d frontend` |
