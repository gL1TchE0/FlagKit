#!/bin/sh
# Waits (up to ~2 min) for bootstrap to write the client-side key into the
# shared config volume, exports it for Next.js, then starts the dev server.
# If it never appears the app still starts, using schema defaults.
CONFIG=/config/flagkit.env
i=0
while [ $i -lt 60 ] && ! grep -q '^FLAGSMITH_CLIENT_KEY=.' "$CONFIG" 2>/dev/null; do
  [ $i -eq 0 ] && echo "[frontend] Waiting for bootstrap to write $CONFIG ..."
  i=$((i + 1))
  sleep 2
done
if grep -q '^FLAGSMITH_CLIENT_KEY=.' "$CONFIG" 2>/dev/null; then
  NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY=$(sed -n 's/^FLAGSMITH_CLIENT_KEY=//p' "$CONFIG" | tail -1)
  export NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY
  echo "[frontend] Using Flagsmith client-side key from bootstrap"
else
  echo "[frontend] No client key yet: flags will use flags.schema.json defaults"
fi
exec npx next dev -p 3000 -H 0.0.0.0
