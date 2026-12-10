#!/bin/bash
# Puts dist-next/ live: waits until `dq status` shows no holds or waiters, moves the builds, restarts the app, checks it,
# and puts the old build back if the new one does not come up. Never touches dist/ until the queues are quiet.
set -u
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"
APP="Claude Interface.app"
LABEL="com.claudeinterface.app"
UIDN="$(id -u)"
[ -d "dist-next/mac-arm64/$APP" ] || { echo "No dist-next/mac-arm64/$APP: run npm run dist first."; exit 1; }
[ -e dist-old ] && { echo "dist-old already exists: a previous swap did not finish. Look at it first."; exit 1; }

# 1. Wait for the queues to be quiet (every 20 s, up to 2 h).
waited=0
while :; do
  out="$(dq status 2>&1)" || true
  if ! printf '%s' "$out" | grep -Eqi 'holding|waiting'; then break; fi
  if [ "$waited" -ge 7200 ]; then echo "Queues still busy after 2 h; not swapping."; exit 2; fi
  echo "Queues busy, waiting ($((waited / 60)) min so far)..."
  sleep 20; waited=$((waited + 20))
done

restart() {
  if launchctl print "gui/$UIDN/$LABEL" >/dev/null 2>&1; then
    launchctl kickstart -k "gui/$UIDN/$LABEL"
  else
    for pid in $(pgrep -x "Claude Interface"); do kill "$pid"; done
    sleep 2
    open "$REPO/dist/mac-arm64/$APP"
  fi
}
healthy() {
  for _ in $(seq 1 15); do
    sleep 2
    n="$(pgrep -x "Claude Interface" | wc -l | tr -d ' ')"
    if [ "$n" = "1" ] && lsof -nP -iTCP:47821 -sTCP:LISTEN >/dev/null 2>&1; then return 0; fi
  done
  return 1
}

# 2. Swap the folders.
mv dist/mac-arm64 dist-old || exit 1
mv dist-next/mac-arm64 dist/mac-arm64 || { mv dist-old dist/mac-arm64; exit 1; }

# 3. Restart and check.
restart
if healthy; then
  rm -rf dist-old
  echo "Swapped: new build live, one copy running, port 47821 listening."
  exit 0
fi

# 4. Failed: put the old build back.
echo "New build did not come up cleanly; restoring the old one."
for pid in $(pgrep -x "Claude Interface"); do kill "$pid"; done
sleep 2
mv dist/mac-arm64 dist-next/mac-arm64
mv dist-old dist/mac-arm64
restart
healthy && echo "Old build restored." || echo "Old build did not come up either: check by hand."
exit 3
