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
    docker compose --profile mern --profile python --profile rust down -v
    echo "All containers and volumes stopped and removed."
  else
    docker compose --profile mern --profile python --profile rust down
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

STACK=""
if [ -f "$META_FILE" ]; then
  STACK="$(sed -n 's/^STACK=//p' "$META_FILE" | tr -d '\r')"
fi

bold "Stopping project '$TARGET'${STACK:+ (stack: $STACK)}..."

case "$STACK" in
  mern)
    CONTAINERS=$(docker ps -q --filter "name=mern-backend" --filter "name=mern-frontend" --filter "name=mongodb")
    ;;
  python)
    CONTAINERS=$(docker ps -q --filter "name=python-backend")
    ;;
  rust)
    CONTAINERS=$(docker ps -q --filter "name=rust-backend")
    ;;
  *)
    # Fallback: find any container matching stack or project name
    CONTAINERS=$(docker ps -q --filter "name=$TARGET" --filter "name=mern-backend" --filter "name=python-backend" --filter "name=rust-backend")
    ;;
esac

if [ -n "$CONTAINERS" ]; then
  docker stop $CONTAINERS >/dev/null
  echo "Stopped app containers for '$TARGET':"
  docker ps -a --filter "id=$(echo $CONTAINERS | tr ' ' '\n' | paste -sd '|' -)" --format "  - {{.Names}} ({{.Status}})"
else
  echo "No active app containers found specifically for '$TARGET'."
fi

# Check if other app containers are still running
REMAINING_APPS=$(docker ps -q --filter "name=mern-backend" --filter "name=mern-frontend" --filter "name=python-backend" --filter "name=rust-backend")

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
