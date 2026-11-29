#!/usr/bin/env bash
# FlagKit full reset: back to a fresh clone.
#
#   ./reset.sh
#
# Stops everything and deletes: all projects in workspace/, all Flagsmith data
# (admin account, projects, flags), all MongoDB data, and .env. You are asked
# to confirm first. The next ./start.sh then behaves like a first run.
set -eu
cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker is not installed"
docker info >/dev/null 2>&1 || die "Docker is not running. Start Docker Desktop and try again"

ALL_PROFILES=""
for p in express python rust go java dotnet ruby php elixir react nextjs vanilla; do ALL_PROFILES="$ALL_PROFILES --profile $p"; done

bold "FlagKit: full reset"
echo "This permanently deletes:"
if [ -d workspace ] && [ -n "$(ls -A workspace 2>/dev/null)" ]; then
  echo "  • your projects in workspace/ (their code):"
  for d in workspace/*/; do echo "      - $(basename "$d")"; done
else
  echo "  • workspace/ (no projects yet)"
fi
echo "  • all Flagsmith data: admin account, projects, flags, segments, keys"
echo "  • all MongoDB data (Node.js projects' mission logs)"
echo "  • .env (saved login and keys)"
echo
echo "Your FlagKit templates and code in templates/ are NOT touched."
echo
printf "Type 'reset' to continue (anything else cancels): "
read -r answer || answer=""
[ "$answer" = "reset" ] || { echo "Cancelled. Nothing was deleted."; exit 0; }

printf "Also delete the built Docker images to free disk space? (next start rebuilds them) [y/N]: "
read -r images || images=""
RMI=""
case "$images" in y | Y | yes) RMI="--rmi local" ;; esac

echo
echo "  … Stopping containers and deleting Flagsmith + MongoDB data"
# shellcheck disable=SC2086
docker compose $ALL_PROFILES down -v --remove-orphans $RMI >/dev/null 2>&1 \
  || die "docker compose down failed. Run it yourself to see why: docker compose$ALL_PROFILES down -v"
echo "  ✔ Containers and data removed"

rm -rf workspace .env .env.bak
echo "  ✔ Deleted workspace/ and .env"

echo
bold "Reset complete. Run ./start.sh to start fresh."
