#!/usr/bin/env bash
# FlagKit project stopper: easily stop running containers by project name.
#
# Usage:
#   ./stop.sh                     Interactive list of running projects
#   ./stop.sh <project-name>      Stop containers for a specific project
#   ./stop.sh all                 Stop all running FlagKit containers
#   ./stop.sh <project-name> -v   Stop and remove associated project data volumes
#
set -eu
cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker is not installed."
docker info >/dev/null 2>&1 || die "Docker is not running."

TARGET="${1:-}"
REMOVE_VOLUMES="no"
for arg in "$@"; do
  [ "$arg" = "-v" ] || [ "$arg" = "--volumes" ] && REMOVE_VOLUMES="yes"
done

# If user passed -v as first argument, clear TARGET so interactive prompt triggers
[ "$TARGET" = "-v" ] || [ "$TARGET" = "--volumes" ] && TARGET=""

# Function to discover running project names from workspace metadata or active docker containers
list_projects() {
  find workspace -maxdepth 2 -name ".flagkit-meta" 2>/dev/null | while read -r meta; do
    dir="$(dirname "$meta")"
    basename "$dir"
  done
}

# Check if target is a help flag
if [ "$TARGET" = "-h" ] || [ "$TARGET" = "--help" ]; then
  bold "FlagKit Project Stopper"
  echo "Usage:"
  echo "  ./stop.sh                     Interactive project picker"
  echo "  ./stop.sh <project-name>      Stop containers for a specific project"
  echo "  ./stop.sh all                 Stop all running FlagKit containers"
  echo "  ./stop.sh all -v              Stop all and remove data volumes"
  exit 0
fi

# Check if target is not specified -> Interactive selector
if [ -z "$TARGET" ]; then
  bold "FlagKit: Stop running containers"
  
  projects=($(list_projects))
  if [ ${#projects[@]} -eq 0 ]; then
    echo "No projects found in workspace/."
    echo "  1) Stop all running FlagKit containers"
    echo "  q) Quit"
    printf "Choice [1]: "
    read -r choice
    case "${choice:-1}" in
      1) TARGET="all" ;;
      *) exit 0 ;;
    esac
  else
    echo "Choose a project to stop:"
    i=1
    for p in "${projects[@]}"; do
      echo "  $i) $p"
      i=$((i + 1))
    done
    echo "  a) All running containers"
    echo "  q) Quit"
    printf "Choice [1]: "
    read -r choice
    choice="${choice:-1}"
    
    if [ "$choice" = "q" ] || [ "$choice" = "Q" ]; then
      exit 0
    elif [ "$choice" = "a" ] || [ "$choice" = "A" ] || [ "$choice" = "all" ]; then
      TARGET="all"
    elif [[ "$choice" =~ ^[0-9]+$ ]] && [ "$choice" -ge 1 ] && [ "$choice" -le "${#projects[@]}" ]; then
      TARGET="${projects[$((choice - 1))]}"
    else
      TARGET="$choice"
    fi
  fi
fi

# Stop logic
if [ "$TARGET" = "all" ]; then
  bold "Stopping all FlagKit containers (Flagsmith, backends, frontends, databases)..."
  if [ "$REMOVE_VOLUMES" = "yes" ]; then
    docker compose --profile express --profile python --profile rust --profile go --profile java --profile dotnet --profile ruby --profile php --profile elixir --profile react --profile nextjs --profile vanilla down -v --remove-orphans
    echo "All containers and volumes stopped and removed."
  else
    docker compose --profile express --profile python --profile rust --profile go --profile java --profile dotnet --profile ruby --profile php --profile elixir --profile react --profile nextjs --profile vanilla down --remove-orphans
    echo "All FlagKit containers stopped."
  fi
  exit 0
fi

# Specific project target
META_FILE="workspace/$TARGET/.flagkit-meta"
if [ ! -f "$META_FILE" ]; then
  # Look for case-insensitive match or custom folder
  matched="$(find workspace -maxdepth 1 -type d -iname "$TARGET" | head -n 1)"
  if [ -n "$matched" ] && [ -f "$matched/.flagkit-meta" ]; then
    META_FILE="$matched/.flagkit-meta"
    TARGET="$(basename "$matched")"
  fi
fi

BACKEND=""
FRONTEND=""
if [ -f "$META_FILE" ]; then
  BACKEND="$(sed -n 's/^BACKEND=//p' "$META_FILE" | tr -d '')"
  FRONTEND="$(sed -n 's/^FRONTEND=//p' "$META_FILE" | tr -d '')"
  case "$(sed -n 's/^STACK=//p' "$META_FILE" | tr -d '')" in # older projects
    mern) BACKEND="${BACKEND:-express}"; FRONTEND="${FRONTEND:-react}" ;;
    python) BACKEND="${BACKEND:-python}" ;;
    rust) BACKEND="${BACKEND:-rust}" ;;
  esac
fi

bold "Stopping project '$TARGET'${BACKEND:+ ($BACKEND${FRONTEND:+ + $FRONTEND})}..."

# Only one project runs at a time, so its containers are the running app services.
APP_FILTERS='--filter name=express-backend --filter name=python-backend --filter name=rust-backend --filter name=go-backend --filter name=java-backend --filter name=dotnet-backend --filter name=ruby-backend --filter name=php-backend --filter name=elixir-backend --filter name=react-frontend --filter name=nextjs-frontend --filter name=vanilla-frontend --filter name=mongodb --filter name=mern-backend --filter name=mern-frontend'
# shellcheck disable=SC2086
CONTAINERS=$(docker ps -q $APP_FILTERS)

if [ -n "$CONTAINERS" ]; then
  docker stop $CONTAINERS >/dev/null
  echo "Stopped app containers for '$TARGET':"
  for c in $CONTAINERS; do docker ps -a --filter "id=$c" --format "  - {{.Names}} ({{.Status}})"; done
else
  echo "No active app containers found specifically for '$TARGET'."
fi

# Check if other app containers are still running
# shellcheck disable=SC2086
REMAINING_APPS=$(docker ps -q $APP_FILTERS)

if [ -z "$REMAINING_APPS" ]; then
  printf "No other apps are currently running. Stop shared Flagsmith & Postgres too? [Y/n]: "
  read -r stop_shared
  case "${stop_shared:-y}" in
    y|Y|yes)
      docker compose stop flagsmith flagsmith-task-processor postgres >/dev/null 2>&1 || true
      echo "Stopped shared Flagsmith infrastructure."
      ;;
    *)
      echo "Keeping shared Flagsmith & Postgres running for other projects."
      ;;
  esac
fi

echo
bold "Done ✔"
