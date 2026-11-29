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
  case "$(choose "Backend (official Flagsmith server SDK, local evaluation)" 1     "Node.js  (Express + MongoDB)" "Python   (FastAPI)" "Rust     (Axum)" "Go       (net/http)"     "Java     (Javalin)" ".NET     (ASP.NET Core)" "Ruby     (Sinatra)" "PHP" "Elixir   (Plug + Bandit)")" in
    1) BACKEND=express ;; 2) BACKEND=python ;; 3) BACKEND=rust ;; 4) BACKEND=go ;; 5) BACKEND=java ;;
    6) BACKEND=dotnet ;; 7) BACKEND=ruby ;; 8) BACKEND=php ;; 9) BACKEND=elixir ;;
  esac
  echo
  case "$(choose "Frontend" 1 \
    "React                        http://localhost:5173" \
    "Next.js                      http://localhost:3000" \
    "JavaScript (no framework)    http://localhost:5173" \
    "None       (API only)")" in
    1) FRONTEND=react ;; 2) FRONTEND=nextjs ;; 3) FRONTEND=vanilla ;; 4) FRONTEND=none ;;
  esac
  echo
  case "$(choose "Template" 2 "Minimal        \"Hello, Flagsmith\" light bulb: one boolean flag" "Full Showcase  Mission Control: all 4 flag types, segments, live kill switch")" in
    1) MODE=minimal ;; 2) MODE=showcase ;;
  esac
fi
case "$BACKEND" in express | python | rust | go | java | dotnet | ruby | php | elixir) ;; *) die "unknown backend '$BACKEND' in $DEST/.flagkit-meta" ;; esac
case "$FRONTEND" in react | nextjs | vanilla | none) ;; *) die "unknown frontend '$FRONTEND' in $DEST/.flagkit-meta" ;; esac

# ---- 3. admin account ----------------------------------------------------------
EXISTING_EMAIL="$(sed -n 's/^FLAGSMITH_ADMIN_EMAIL=//p' .env 2>/dev/null | tail -1)"
EXISTING_PASSWORD="$(sed -n 's/^FLAGSMITH_ADMIN_PASSWORD=//p' .env 2>/dev/null | tail -1)"
echo
bold "Flagsmith dashboard login"
echo "  This is the account you'll use to sign in to Flagsmith at http://localhost:8000"
echo "  (where you toggle the flags). Any email works; it never leaves your machine."
while :; do
  ADMIN_EMAIL="$(ask "Admin email" "${EXISTING_EMAIL:-admin@flagkit.dev}")"
  case "$ADMIN_EMAIL" in
    *@*.*) break ;;
    *) echo "  Please enter a valid email address with a domain (e.g. admin@flagkit.dev or name@example.com)" ;;
  esac
done
if [ "$ADMIN_EMAIL" = "$EXISTING_EMAIL" ] && [ -n "$EXISTING_PASSWORD" ]; then
  ADMIN_PASSWORD="$EXISTING_PASSWORD"
  PASSWORD_NOTE="reusing your existing password (from .env)"
else
  ADMIN_PASSWORD="Fk-$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 16)9a!"
  PASSWORD_NOTE="a new password was generated for you (shown at the end)"
fi

echo
bold "Summary"
echo "  Project:   $PROJECT_NAME  (./$DEST)"
echo "  Backend:   $BACKEND"
echo "  Frontend:  $FRONTEND"
echo "  Template:  $MODE"
echo "  Login:     $ADMIN_EMAIL  ($PASSWORD_NOTE)"
echo

# ---- 4. scaffold workspace/<project> from templates/ --------------------------
if [ "$SCAFFOLD" = "yes" ]; then
  case "$BACKEND" in
    express) BACKEND_TEMPLATE=templates/backends/express ;;
    python) BACKEND_TEMPLATE=templates/backends/python-fastapi ;;
    rust) BACKEND_TEMPLATE=templates/backends/rust-axum ;;
    *) BACKEND_TEMPLATE="templates/backends/$BACKEND" ;;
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
    *) ;; # single entry point: it enables the Mission Control routes when flags.schema.json has launch_enabled
  esac
  case "$FRONTEND" in
    react | nextjs) cp "$DEST/frontend/src/App.$MODE.jsx" "$DEST/frontend/src/App.jsx" ;;
    vanilla) cp "$DEST/frontend/src/app.$MODE.js" "$DEST/frontend/src/app.js" ;;
  esac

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
ALL_BACKENDS="express python rust go java dotnet ruby php elixir"
ALL_FRONTENDS="react nextjs vanilla"
ALL_PROFILES=""; ALL_APP_SERVICES="mongodb"
for b in $ALL_BACKENDS; do ALL_PROFILES="$ALL_PROFILES --profile $b"; ALL_APP_SERVICES="$ALL_APP_SERVICES $b-backend"; done
for f in $ALL_FRONTENDS; do ALL_PROFILES="$ALL_PROFILES --profile $f"; ALL_APP_SERVICES="$ALL_APP_SERVICES $f-frontend"; done

export PROJECT_DIR="$DEST" PROJECT_NAME FLAGKIT_PROJECT="$PROJECT_NAME"
export FLAGSMITH_ADMIN_EMAIL="$ADMIN_EMAIL" FLAGSMITH_ADMIN_PASSWORD="$ADMIN_PASSWORD"

# Remember the active project for later `docker compose` / CLI runs.
touch .env
sed -i.bak '/^PROJECT_DIR=/d;/^PROJECT_NAME=/d;/^FLAGKIT_PROJECT=/d;/^FLAGSMITH_ADMIN_EMAIL=/d;/^FLAGSMITH_ADMIN_PASSWORD=/d' .env 2>/dev/null || true
rm -f .env.bak
{
  echo "PROJECT_DIR=$PROJECT_DIR"
  echo "PROJECT_NAME=$PROJECT_NAME"
  echo "FLAGKIT_PROJECT=$FLAGKIT_PROJECT"
  echo "FLAGSMITH_ADMIN_EMAIL=$FLAGSMITH_ADMIN_EMAIL"
  echo "FLAGSMITH_ADMIN_PASSWORD=$FLAGSMITH_ADMIN_PASSWORD"
} >> .env

PROFILES="--profile $BACKEND"
[ "$FRONTEND" = "none" ] || PROFILES="$PROFILES --profile $FRONTEND"
STACK_LABEL="$BACKEND"; [ "$FRONTEND" = "none" ] || STACK_LABEL="$BACKEND + $FRONTEND"
TOTAL_STEPS=3; [ "$FRONTEND" = "none" ] || TOTAL_STEPS=4
LOG="$DEST/.flagkit-start.log"
: > "$LOG"

# ---- progress helpers: a spinner with elapsed time, so long steps never look frozen
STEP=0
STEP_START=0
SPIN_FRAMES='⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏'
SPIN_I=0
elapsed() { s=$(( $(date +%s) - STEP_START )); printf '%dm%02ds' $((s / 60)) $((s % 60)); }
step_begin() {
  STEP=$((STEP + 1)); STEP_LABEL="[$STEP/$TOTAL_STEPS] $1"; STEP_START=$(date +%s)
  [ -t 1 ] || echo "  … $STEP_LABEL"
}
step_tick() { # draw the next spinner frame (interactive terminals only)
  [ -t 1 ] || return 0
  # shellcheck disable=SC2086
  set -- $SPIN_FRAMES
  SPIN_I=$(( (SPIN_I + 1) % $# ))
  shift "$SPIN_I"
  printf '\r  %s %s  %s ' "$1" "$STEP_LABEL" "$(elapsed)"
}
step_ok() {
  if [ -t 1 ]; then printf '\r\033[K'; fi
  printf '  ✔ %s  (%s)\n' "$STEP_LABEL" "$(elapsed)"
}
step_fail() { # step_fail "reason"
  if [ -t 1 ]; then printf '\r\033[K'; fi
  printf '  ✖ %s\n\n' "$STEP_LABEL" >&2
  if [ -s "$LOG" ]; then echo "Last lines of $LOG:" >&2; tail -n 25 "$LOG" >&2; echo >&2; fi
  die "$1"
}
# step_run "label" cmd...: run a command in the background (output -> $LOG) with a spinner
step_run() {
  step_begin "$1"; shift
  "$@" >>"$LOG" 2>&1 &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do step_tick; sleep 0.3; done
  if wait "$pid"; then step_ok; else step_fail "'$*' failed. Full log: $LOG"; fi
}
# step_wait "label" timeout_seconds check_fn: poll check_fn (0 = done, 2 = give up) with a spinner
step_wait() {
  step_begin "$1"; limit="$2"; check="$3"
  while :; do
    rc=0; "$check" || rc=$?
    if [ "$rc" -eq 0 ]; then step_ok; return 0; fi
    if [ "$rc" -eq 2 ]; then step_fail "$CHECK_ERROR"; fi
    if [ $(( $(date +%s) - STEP_START )) -ge "$limit" ]; then step_fail "timed out after $(elapsed). $CHECK_HINT"; fi
    step_tick; sleep 0.5
  done
}

echo
bold "Starting $PROJECT_NAME ($STACK_LABEL, $MODE)"
echo "  The first run takes a few minutes while images build; later runs are much faster."
echo "  Detailed output: $LOG"
echo

# Only one project runs at a time (they share ports): stop any other stack.
# shellcheck disable=SC2086
docker compose $ALL_PROFILES stop $ALL_APP_SERVICES >/dev/null 2>&1 || true
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
# shellcheck disable=SC2086
step_run "Building and starting containers" docker compose $PROFILES up -d --build --remove-orphans

# ---- 6. wait for THIS run's bootstrap -----------------------------------------
# Otherwise a backend still holding a previous project's keys would look healthy.
bootstrap_done() {
  logs="$(docker compose logs --no-log-prefix --since "$STARTED_AT" bootstrap 2>/dev/null || true)"
  if printf '%s' "$logs" | grep -q "Done ✔"; then return 0; fi
  if [ "$(printf '%s\n' "$logs" | grep -c "FAILED")" -ge 3 ]; then
    CHECK_ERROR="bootstrap keeps failing: $(printf '%s\n' "$logs" | grep FAILED | tail -1 | sed 's/^\[bootstrap\] //'). Logs: docker compose logs bootstrap"
    return 2
  fi
  return 1
}
CHECK_HINT="Logs: docker compose logs bootstrap"
step_wait "Seeding Flagsmith (admin, project, flags, keys, webhook)" 240 bootstrap_done
sleep 6 # backends re-read the shared config every 5s
# Frontends read the client-side key once at startup: restart so they pick up this project's key.
if [ "$FRONTEND" != "none" ]; then docker compose --profile "$FRONTEND" restart "$FRONTEND-frontend" >>"$LOG" 2>&1; fi

# ---- 7. wait until the app is reachable ---------------------------------------
backend_ready() { curl -s http://localhost:4000/api/health 2>/dev/null | grep -q '"flagsmithConnected":true'; }
frontend_ready() { curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/" 2>/dev/null | grep -q '^200$'; }
if command -v curl >/dev/null 2>&1; then
  CHECK_HINT="Logs: docker compose --profile $BACKEND logs $BACKEND-backend"
  step_wait "Connecting the $BACKEND backend to Flagsmith" 300 backend_ready
  if [ "$FRONTEND" != "none" ]; then
    PORT=5173; [ "$FRONTEND" = "nextjs" ] && PORT=3000
    CHECK_HINT="Logs: docker compose --profile $FRONTEND logs $FRONTEND-frontend"
    step_wait "Starting the $FRONTEND frontend" 180 frontend_ready
  fi
fi

echo
bold "FlagKit is up: $PROJECT_NAME ($STACK_LABEL, $MODE)"
case "$FRONTEND" in
  react | vanilla) echo "  App:         http://localhost:5173" ;;
  nextjs) echo "  App:         http://localhost:3000" ;;
esac
echo "  API:         http://localhost:4000/api/health  ·  /api/flags"
echo "  Your code:   ./$DEST"
echo
bold "  ┌─ Flagsmith login ──────────────────────────────────────────"
echo "  │  Open:      http://localhost:8000"
echo "  │  Email:     $ADMIN_EMAIL"
echo "  │  Password:  $ADMIN_PASSWORD"
echo "  │  Then:      project '$PROJECT_NAME' -> Development -> Features"
echo "  │  Saved in:  .env (FLAGSMITH_ADMIN_EMAIL / FLAGSMITH_ADMIN_PASSWORD)"
bold "  └────────────────────────────────────────────────────────────"
echo
echo "Stop with ./stop.sh   ·   Start over with ./reset.sh   ·   Logs: docker compose $PROFILES logs -f"
