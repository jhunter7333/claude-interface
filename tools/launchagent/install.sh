#!/bin/bash
# Writes (does not load) the LaunchAgent that starts Claude Interface at login and relaunches it after a crash.
# A normal Quit exits 0, so KeepAlive { SuccessfulExit = false } leaves it quit. Run the printed command to load it.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LABEL="com.claudeinterface.app"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
BIN="$REPO/dist/mac-arm64/Claude Interface.app/Contents/MacOS/Claude Interface"
LOGDIR="$HOME/Library/Logs/Claude Interface"
mkdir -p "$HOME/Library/LaunchAgents" "$LOGDIR"
esc() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$(esc "$BIN")</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key>
  <dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$(esc "$LOGDIR/launchd.log")</string>
  <key>StandardErrorPath</key><string>$(esc "$LOGDIR/launchd.log")</string>
  <key>ProcessType</key><string>Interactive</string>
</dict>
</plist>
PL
plutil -lint "$PLIST"
echo
echo "Written, not loaded. To load it (the live app must not already be running from a Finder launch, or quit it first):"
echo "  launchctl bootstrap gui/$(id -u) \"$PLIST\""
echo "To unload later:  launchctl bootout gui/$(id -u)/$LABEL"
