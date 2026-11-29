#!/usr/bin/env bash
# FlagKit launcher: pick stack, template mode, project name, and admin user, then boot everything.
#
#   ./start.sh                                  interactive
#   ./start.sh mern showcase my-app             non-interactive
#   ./start.sh python minimal my-api admin@test.com -y
#
# Needs only bash + Docker (no Node/Python/Rust required on the host).
set -eu
cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker is not installed (https://docs.docker.com/get-docker/)"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required ('docker compose')"
docker info >/dev/null 2>&1 || die "Docker is not running. Start Docker Desktop and try again"

STACK="${1:-}"
MODE="${2:-}"
PROJECT_NAME="${3:-}"
ADMIN_EMAIL="${4:-}"
YES="no"
for arg in "$@"; do [ "$arg" = "-y" ] && YES="yes"; done

# Strip -y from positional args if passed early
[ "$STACK" = "-y" ] && STACK=""
[ "$MODE" = "-y" ] && MODE=""
[ "$PROJECT_NAME" = "-y" ] && PROJECT_NAME=""
[ "$ADMIN_EMAIL" = "-y" ] && ADMIN_EMAIL=""

# ---- 1. choose stack ----------------------------------------------------------
if [ -z "$STACK" ]; then
  bold "FlagKit: choose your stack"
  echo "  1) MERN    (MongoDB + Express + React)"
  echo "  2) Python  (FastAPI)"
  echo "  3) Rust    (Axum)"
  printf "Stack [1]: "
  read -r choice
  case "${choice:-1}" in 1) STACK=mern ;; 2) STACK=python ;; 3) STACK=rust ;; *) die "invalid choice '$choice'" ;; esac
fi
case "$STACK" in
  mern) TEMPLATE=templates/mern ;;
  python) TEMPLATE=templates/python-fastapi ;;
  rust) TEMPLATE=templates/rust-axum ;;
  *) die "unknown stack '$STACK' (use mern, python or rust)" ;;
esac

# ---- 2. choose mode -----------------------------------------------------------
if [ -z "$MODE" ]; then
  bold "Template mode"
  echo "  1) Minimal        blank canvas: SDK + DB wiring + one boolean flag (demo_feature)"
  echo "  2) Full Showcase  all 4 flag types, user segments, webhook -> SSE hot reload"
  printf "Mode [2]: "
  read -r choice
  case "${choice:-2}" in 1) MODE=minimal ;; 2) MODE=showcase ;; *) die "invalid choice '$choice'" ;; esac
fi
case "$MODE" in minimal | showcase) ;; *) die "unknown mode '$MODE' (use minimal or showcase)" ;; esac

# ---- 3. choose project name ---------------------------------------------------
if [ -z "$PROJECT_NAME" ]; then
  bold "Project details"
  DEFAULT_NAME="flagkit-$STACK"
  printf "Project name (subfolder in workspace/) [%s]: " "$DEFAULT_NAME"
  read -r name_choice
  PROJECT_NAME="${name_choice:-$DEFAULT_NAME}"
fi
# Sanitize project name (alphanumeric, hyphens, underscores)
PROJECT_NAME="$(printf '%s' "$PROJECT_NAME" | LC_ALL=C tr -cd 'a-zA-Z0-9_-')"
[ -n "$PROJECT_NAME" ] || die "Project name cannot be empty"

# ---- 4. choose admin credentials ----------------------------------------------
EXISTING_EMAIL="$(sed -n 's/^FLAGSMITH_ADMIN_EMAIL=//p' .env 2>/dev/null | tail -1)"
EXISTING_PASSWORD="$(sed -n 's/^FLAGSMITH_ADMIN_PASSWORD=//p' .env 2>/dev/null | tail -1)"
DEFAULT_EMAIL="${EXISTING_EMAIL:-admin@flagkit.dev}"

if [ -z "$ADMIN_EMAIL" ]; then
  printf "Admin username / email [%s]: " "$DEFAULT_EMAIL"
  read -r email_choice
  ADMIN_EMAIL="${email_choice:-$DEFAULT_EMAIL}"
fi

# Reuse existing password if matching email, else generate a fresh password
if [ "$ADMIN_EMAIL" = "$EXISTING_EMAIL" ] && [ -n "$EXISTING_PASSWORD" ]; then
  ADMIN_PASSWORD="$EXISTING_PASSWORD"
else
  ADMIN_PASSWORD="Fk-$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 16)9a!"
fi

bold "Configuration Summary:"
echo "  Stack:          $STACK"
echo "  Mode:           $MODE"
echo "  Project Name:   $PROJECT_NAME"
echo "  Project Folder: ./workspace/$PROJECT_NAME"
echo "  Admin Email:    $ADMIN_EMAIL"
echo "  Admin Password: $ADMIN_PASSWORD"
echo

# ---- 5. copy template into ./workspace/<project-name> -------------------------
DEST="workspace/$PROJECT_NAME"
COPY="yes"
if [ -d "$DEST" ] && [ "$YES" != "yes" ]; then
  printf "%s already exists. Replace it with a fresh %s template? Your edits there will be lost [y/N]: " "$DEST" "$MODE"
  read -r answer
  case "$answer" in y | Y | yes) ;; *) COPY="no"; echo "Keeping your existing $DEST." ;; esac
fi

if [ "$COPY" = "yes" ]; then
  rm -rf "$DEST"
  mkdir -p workspace
  cp -R "$TEMPLATE" "$DEST"
  # Never ship host build artefacts into the workspace.
  rm -rf "$DEST/node_modules" "$DEST/backend/node_modules" "$DEST/frontend/node_modules" "$DEST/target" "$DEST/__pycache__"

  # Activate the chosen entry file(s).
  case "$STACK" in
    mern)
      cp "$DEST/backend/server.$MODE.js" "$DEST/backend/server.js"
      cp "$DEST/frontend/src/App.$MODE.jsx" "$DEST/frontend/src/App.jsx"
      ;;
    python) cp "$DEST/main_$MODE.py" "$DEST/main.py" ;;
    rust) cp "$DEST/main_$MODE.rs" "$DEST/src/main.rs" ;;
  esac

  # Copy the mode-specific flag schema directly into the project root
  cp "templates/schemas/flags.$MODE.json" "$DEST/flags.schema.json"

  # Write metadata inside the project folder
  cat > "$DEST/.flagkit-meta" <<EOF
STACK=$STACK
MODE=$MODE
PROJECT_NAME=$PROJECT_NAME
CREATED_AT=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
EOF

  echo "Scaffolded $DEST with $MODE flags.schema.json"
fi

# ---- 6. boot ------------------------------------------------------------------
# Stop any conflicting stack containers sharing port 4000
docker compose --profile mern --profile python --profile rust \
  stop mern-backend mern-frontend mongodb python-backend rust-backend >/dev/null 2>&1 || true

export PROJECT_DIR="$DEST"
export PROJECT_NAME="$PROJECT_NAME"
export FLAGKIT_PROJECT="$PROJECT_NAME"
export FLAGSMITH_ADMIN_EMAIL="$ADMIN_EMAIL"
export FLAGSMITH_ADMIN_PASSWORD="$ADMIN_PASSWORD"

# Update/append project configuration to .env for subsequent CLI/docker runs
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

bold "Starting Flagsmith + bootstrap + $PROJECT_NAME ($STACK) …"
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
docker compose --profile "$STACK" up -d --build

# ---- 7. wait for THIS run's bootstrap to finish -------------------------------
# Otherwise a backend still holding a previous project's keys would look healthy.
printf "Waiting for bootstrap to seed Flagsmith project '%s'" "$PROJECT_NAME"
for _ in $(seq 1 120); do
  LOGS="$(docker compose logs --no-log-prefix --since "$STARTED_AT" bootstrap 2>/dev/null || true)"
  if printf '%s' "$LOGS" | grep -q "Done ✔"; then
    echo " ✔"
    break
  fi
  if [ "$(printf '%s\n' "$LOGS" | grep -c "FAILED")" -ge 3 ]; then
    echo
    printf '%s\n' "$LOGS" | grep "FAILED" | tail -1 >&2
    die "bootstrap keeps failing (see above). Logs: docker compose logs bootstrap"
  fi
  printf "."
  sleep 2
done
sleep 6 # backends re-read the shared config every 5s
# The frontend reads its client-side key once at startup: restart it so it
# picks up this project's key (not the previously running project's).
[ "$STACK" = "mern" ] && docker compose --profile mern restart mern-frontend >/dev/null 2>&1

# ---- 8. wait until the backend has Flagsmith keys -----------------------------
if command -v curl >/dev/null 2>&1; then
  printf "Waiting for the %s backend to connect to Flagsmith" "$STACK"
  HEALTHY="no"
  for _ in $(seq 1 90); do
    if curl -s http://localhost:4000/api/health 2>/dev/null | grep -q '"flagsmithConnected":true'; then
      echo " ✔"
      HEALTHY="yes"
      break
    fi
    printf "."
    sleep 2
  done
  echo
  [ "$HEALTHY" = "yes" ] || die "the $STACK backend did not become healthy. Logs: docker compose --profile $STACK logs ${STACK}-backend"
fi

bold "FlagKit is up: $PROJECT_NAME ($STACK / $MODE)"
[ "$STACK" = "mern" ] && echo "  App:        http://localhost:5173"
echo "  API:        http://localhost:4000/api/health   ·   /api/flags"
echo "  Flagsmith:  http://localhost:8000   (login: $ADMIN_EMAIL / $ADMIN_PASSWORD)"
echo "  Project:    Flagsmith Project '$PROJECT_NAME'"
echo "  Code:       ./$DEST"
echo "  Flag Schema: ./$DEST/flags.schema.json"
echo
echo "Logs: docker compose --profile $STACK logs -f"
