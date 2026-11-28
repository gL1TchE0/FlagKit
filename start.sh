#!/usr/bin/env bash
# FlagKit launcher: pick a stack + template mode, then boot everything.
#
#   ./start.sh                         interactive
#   ./start.sh mern showcase           non-interactive (stack: mern|python|rust, mode: minimal|showcase)
#   ./start.sh rust minimal -y         also overwrite an existing workspace without asking
#
# Needs only bash + Docker (no Node/Python/Rust on the host).
set -eu
cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker is not installed (https://docs.docker.com/get-docker/)"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required ('docker compose')"
docker info >/dev/null 2>&1 || die "Docker is not running. Start Docker Desktop and try again"

STACK="${1:-}"
MODE="${2:-}"
YES="no"
for arg in "$@"; do [ "$arg" = "-y" ] && YES="yes"; done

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
if [ -z "$MODE" ] || [ "$MODE" = "-y" ]; then
  bold "Template mode"
  echo "  1) Minimal        blank canvas: SDK + DB wiring + one boolean flag (demo_feature)"
  echo "  2) Full Showcase  all 4 flag types, user segments, webhook -> SSE hot reload"
  printf "Mode [2]: "
  read -r choice
  case "${choice:-2}" in 1) MODE=minimal ;; 2) MODE=showcase ;; *) die "invalid choice '$choice'" ;; esac
fi
case "$MODE" in minimal | showcase) ;; *) die "unknown mode '$MODE' (use minimal or showcase)" ;; esac

# ---- 3. copy the template into ./workspace/<stack> ----------------------------
DEST="workspace/$STACK"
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
  echo "$MODE" > "$DEST/.flagkit-mode"
  echo "Copied $TEMPLATE -> $DEST ($MODE)"
fi

# ---- 4. boot ------------------------------------------------------------------
# Only one stack runs at a time (they share port 4000): stop the others.
docker compose --profile mern --profile python --profile rust \
  stop mern-backend mern-frontend mongodb python-backend rust-backend >/dev/null 2>&1 || true

bold "Starting Flagsmith + bootstrap + $STACK (first build can take a few minutes)…"
docker compose --profile "$STACK" up -d --build

# ---- 5. wait until the backend has Flagsmith keys -----------------------------
if command -v curl >/dev/null 2>&1; then
  printf "Waiting for the %s backend to connect to Flagsmith" "$STACK"
  for _ in $(seq 1 90); do
    if curl -s http://localhost:4000/api/health 2>/dev/null | grep -q '"flagsmithConnected":true'; then
      echo " ✔"
      break
    fi
    printf "."
    sleep 2
  done
  echo
fi

PASSWORD="$(sed -n 's/^FLAGSMITH_ADMIN_PASSWORD=//p' .env 2>/dev/null | tail -1)"
bold "FlagKit is up: $STACK ($MODE)"
[ "$STACK" = "mern" ] && echo "  App:        http://localhost:5173"
echo "  API:        http://localhost:4000/api/health   ·   /api/flags"
echo "  Flagsmith:  http://localhost:8000   (admin@flagkit.dev / ${PASSWORD:-see FLAGSMITH_ADMIN_PASSWORD in .env})"
echo "  Your code:  ./$DEST"
echo
echo "Toggle a flag in Flagsmith and watch it update live. Logs: docker compose --profile $STACK logs -f"
