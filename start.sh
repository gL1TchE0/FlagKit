#!/usr/bin/env bash
# FlagKit launcher. Just run:
#
#   ./start.sh
#
# and answer the prompts: project name, backend, frontend, template mode,
# admin email. Needs only bash + Docker (no Node/Python/Rust on the host).
set -eu
cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

# ask "Question" default -> answer (re-asks nothing; empty input = default)
ask() {
  printf "%s [%s]: " "$1" "$2" >&2
  read -r reply || reply=""
  printf '%s' "${reply:-$2}"
}

# choose "Title" default "label 1" "label 2" ... -> prints the chosen number (1-based)
choose() {
  title="$1"; default="$2"; shift 2
  bold "$title" >&2
  i=1
  for label in "$@"; do echo "  $i) $label" >&2; i=$((i + 1)); done
  while :; do
    printf "Choice [%s]: " "$default" >&2
    read -r reply || reply=""
    reply="${reply:-$default}"
    case "$reply" in
      *[!0-9]* | "") ;;
      *) if [ "$reply" -ge 1 ] && [ "$reply" -le $# ]; then echo "$reply"; return; fi ;;
    esac
    echo "  Please enter a number between 1 and $#." >&2
  done
}

command -v docker >/dev/null 2>&1 || die "Docker is not installed (https://docs.docker.com/get-docker/)"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required ('docker compose')"
docker info >/dev/null 2>&1 || die "Docker is not running. Start Docker Desktop and try again"

bold "FlagKit: zero-config feature-flag starter on self-hosted Flagsmith"
echo

# ---- 1. project ---------------------------------------------------------------
PROJECT_NAME="$(ask "Project name (folder in workspace/)" "my-flagkit-app")"
PROJECT_NAME="$(printf '%s' "$PROJECT_NAME" | LC_ALL=C tr -cd 'a-zA-Z0-9_-')"
[ -n "$PROJECT_NAME" ] || die "Project name must contain letters, digits, '-' or '_'"
DEST="workspace/$PROJECT_NAME"

SCAFFOLD="yes"
if [ -f "$DEST/.flagkit-meta" ]; then
  meta() { sed -n "s/^$1=//p" "$DEST/.flagkit-meta" | tr -d '\r' | tail -1; }
  BACKEND="$(meta BACKEND)"; FRONTEND="$(meta FRONTEND)"; MODE="$(meta MODE)"
  case "$(meta STACK)" in # projects created by older versions of start.sh
    mern) BACKEND="${BACKEND:-express}"; FRONTEND="${FRONTEND:-react}" ;;
    python | rust) BACKEND="${BACKEND:-$(meta STACK)}"; FRONTEND="${FRONTEND:-none}" ;;
  esac
  echo
  c="$(choose "'$PROJECT_NAME' already exists ($BACKEND + $FRONTEND, $MODE). What now?" 1 \
    "Start it as it is (keep my code)" \
    "Replace it with a fresh template (my edits in $DEST are lost)")"
  [ "$c" = "1" ] && SCAFFOLD="no"
elif [ -e "$DEST" ]; then
  die "$DEST exists but isn't a FlagKit project. Pick another name"
fi

# ---- 2. backend / frontend / mode --------------------------------------------
if [ "$SCAFFOLD" = "yes" ]; then
  echo
  case "$(choose "Backend" 1 "Node.js  (Express + MongoDB)" "Python   (FastAPI)" "Rust     (Axum)")" in
    1) BACKEND=express ;; 2) BACKEND=python ;; 3) BACKEND=rust ;;
  esac
  echo
  case "$(choose "Frontend" 1 "React    (Vite)            http://localhost:5173" "Next.js                    http://localhost:3000" "None     (API only)")" in
    1) FRONTEND=react ;; 2) FRONTEND=nextjs ;; 3) FRONTEND=none ;;
  esac
  echo
  case "$(choose "Template" 2 "Minimal        \"Hello, Flagsmith\" light bulb: one boolean flag" "Full Showcase  Mission Control: all 4 flag types, segments, live kill switch")" in
    1) MODE=minimal ;; 2) MODE=showcase ;;
  esac
fi
case "$BACKEND" in express | python | rust) ;; *) die "unknown backend '$BACKEND' in $DEST/.flagkit-meta" ;; esac
case "$FRONTEND" in react | nextjs | none) ;; *) die "unknown frontend '$FRONTEND' in $DEST/.flagkit-meta" ;; esac

# ---- 3. admin account ----------------------------------------------------------
EXISTING_EMAIL="$(sed -n 's/^FLAGSMITH_ADMIN_EMAIL=//p' .env 2>/dev/null | tail -1)"
EXISTING_PASSWORD="$(sed -n 's/^FLAGSMITH_ADMIN_PASSWORD=//p' .env 2>/dev/null | tail -1)"
echo
ADMIN_EMAIL="$(ask "Flagsmith admin email" "${EXISTING_EMAIL:-admin@flagkit.dev}")"
if [ "$ADMIN_EMAIL" = "$EXISTING_EMAIL" ] && [ -n "$EXISTING_PASSWORD" ]; then
  ADMIN_PASSWORD="$EXISTING_PASSWORD"
else
  ADMIN_PASSWORD="Fk-$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 16)9a!"
fi

echo
bold "Summary"
echo "  Project:   $PROJECT_NAME  (./$DEST)"
echo "  Backend:   $BACKEND"
echo "  Frontend:  $FRONTEND"
echo "  Template:  $MODE"
echo "  Admin:     $ADMIN_EMAIL"
echo

# ---- 4. scaffold workspace/<project> from templates/ --------------------------
if [ "$SCAFFOLD" = "yes" ]; then
  case "$BACKEND" in
    express) BACKEND_TEMPLATE=templates/backends/express ;;
    python) BACKEND_TEMPLATE=templates/backends/python-fastapi ;;
    rust) BACKEND_TEMPLATE=templates/backends/rust-axum ;;
  esac
  rm -rf "$DEST"
  mkdir -p "$DEST"
  cp -R "$BACKEND_TEMPLATE" "$DEST/backend"
  [ "$FRONTEND" = "none" ] || cp -R "templates/frontends/$FRONTEND" "$DEST/frontend"
  # Never ship host build artefacts into the workspace.
  rm -rf "$DEST/backend/node_modules" "$DEST/backend/target" "$DEST/backend/__pycache__" "$DEST/frontend/node_modules" "$DEST/frontend/.next"

  # Activate the chosen template's entry files.
  case "$BACKEND" in
    express) cp "$DEST/backend/server.$MODE.js" "$DEST/backend/server.js" ;;
    python) cp "$DEST/backend/main_$MODE.py" "$DEST/backend/main.py" ;;
    rust) cp "$DEST/backend/main_$MODE.rs" "$DEST/backend/src/main.rs" ;;
  esac
  [ "$FRONTEND" = "none" ] || cp "$DEST/frontend/src/App.$MODE.jsx" "$DEST/frontend/src/App.jsx"

  # The mode's flags become this project's flags.schema.json.
  cp "templates/schemas/flags.$MODE.json" "$DEST/flags.schema.json"
  cat > "$DEST/.flagkit-meta" <<EOF
BACKEND=$BACKEND
FRONTEND=$FRONTEND
MODE=$MODE
PROJECT_NAME=$PROJECT_NAME
CREATED_AT=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
EOF
  echo "Scaffolded ./$DEST"
fi

# ---- 5. boot ------------------------------------------------------------------
ALL_PROFILES="--profile express --profile python --profile rust --profile react --profile nextjs"
# Only one project runs at a time (they share ports): stop any other stack.
# shellcheck disable=SC2086
docker compose $ALL_PROFILES stop express-backend mongodb python-backend rust-backend react-frontend nextjs-frontend >/dev/null 2>&1 || true

export PROJECT_DIR="$DEST" PROJECT_NAME FLAGKIT_PROJECT="$PROJECT_NAME"
export FLAGSMITH_ADMIN_EMAIL="$ADMIN_EMAIL" FLAGSMITH_ADMIN_PASSWORD="$ADMIN_PASSWORD"

# Remember the active project for later `docker compose` / CLI runs.
touch .env
sed -i.bak '/^PROJECT_DIR=/d;/^PROJECT_NAME=/d;/^FLAGKIT_PROJECT=/d;/^FLAGSMITH_ADMIN_EMAIL=/d;/^FLAGSMITH_ADMIN_PASSWORD=/d' .env 2>/dev/null || true
rm -f .env.bak
cat >> .env <<EOF
PROJECT_DIR=$PROJECT_DIR
PROJECT_NAME=$PROJECT_NAME
FLAGKIT_PROJECT=$FLAGKIT_PROJECT
FLAGSMITH_ADMIN_EMAIL=$FLAGSMITH_ADMIN_EMAIL
FLAGSMITH_ADMIN_PASSWORD=$FLAGSMITH_ADMIN_PASSWORD
EOF

PROFILES="--profile $BACKEND"
[ "$FRONTEND" = "none" ] || PROFILES="$PROFILES --profile $FRONTEND"

STACK_LABEL="$BACKEND"; [ "$FRONTEND" = "none" ] || STACK_LABEL="$BACKEND + $FRONTEND"
bold "Starting Flagsmith + $STACK_LABEL (first build can take a few minutes)…"
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
# shellcheck disable=SC2086
docker compose $PROFILES up -d --build --remove-orphans

# ---- 6. wait for THIS run's bootstrap -----------------------------------------
# Otherwise a backend still holding a previous project's keys would look healthy.
printf "Seeding Flagsmith project '%s'" "$PROJECT_NAME"
SEEDED="no"
for _ in $(seq 1 120); do
  LOGS="$(docker compose logs --no-log-prefix --since "$STARTED_AT" bootstrap 2>/dev/null || true)"
  if printf '%s' "$LOGS" | grep -q "Done ✔"; then SEEDED="yes"; echo " ✔"; break; fi
  if [ "$(printf '%s\n' "$LOGS" | grep -c "FAILED")" -ge 3 ]; then
    echo
    printf '%s\n' "$LOGS" | grep "FAILED" | tail -1 >&2
    die "bootstrap keeps failing (see above). Logs: docker compose logs bootstrap"
  fi
  printf "."
  sleep 2
done
[ "$SEEDED" = "yes" ] || die "bootstrap did not finish in time. Logs: docker compose logs bootstrap"
sleep 6 # backends re-read the shared config every 5s
# Frontends read the client-side key once at startup: restart so they pick up this project's key.
[ "$FRONTEND" = "none" ] || docker compose --profile "$FRONTEND" restart "$FRONTEND-frontend" >/dev/null 2>&1

# ---- 7. wait until the app is reachable ---------------------------------------
if command -v curl >/dev/null 2>&1; then
  printf "Waiting for the %s backend to connect to Flagsmith" "$BACKEND"
  HEALTHY="no"
  for _ in $(seq 1 90); do
    if curl -s http://localhost:4000/api/health 2>/dev/null | grep -q '"flagsmithConnected":true'; then HEALTHY="yes"; echo " ✔"; break; fi
    printf "."
    sleep 2
  done
  [ "$HEALTHY" = "yes" ] || { echo; die "the $BACKEND backend did not become healthy. Logs: docker compose --profile $BACKEND logs $BACKEND-backend"; }

  if [ "$FRONTEND" != "none" ]; then
    PORT=5173; [ "$FRONTEND" = "nextjs" ] && PORT=3000
    printf "Waiting for the %s frontend" "$FRONTEND"
    for _ in $(seq 1 60); do
      if curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/" 2>/dev/null | grep -q '^200$'; then echo " ✔"; break; fi
      printf "."
      sleep 2
    done
  fi
fi

echo
bold "FlagKit is up: $PROJECT_NAME ($BACKEND + $FRONTEND, $MODE)"
case "$FRONTEND" in
  react) echo "  App:         http://localhost:5173" ;;
  nextjs) echo "  App:         http://localhost:3000" ;;
esac
echo "  API:         http://localhost:4000/api/health  ·  /api/flags"
echo "  Flagsmith:   http://localhost:8000   (login: $ADMIN_EMAIL / $ADMIN_PASSWORD)"
echo "               open project '$PROJECT_NAME' -> Development to toggle flags"
echo "  Your code:   ./$DEST"
echo
echo "Stop with ./stop.sh   ·   Logs: docker compose $PROFILES logs -f"
