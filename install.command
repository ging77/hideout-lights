#!/bin/bash
# Hideout Lights — one-time setup. Double-click this file in Finder (first time: right-click → Open).
# It copies the program to ~/HideoutLights, saves the Govee key and PIN, and makes the Mac
# start the lights program by itself at login, restart it if it stops, and stay awake while it runs.
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/HideoutLights"
PL="$HOME/Library/LaunchAgents/mt.hideout.lights.plist"
echo ""
echo "  Hideout Lights — setup"
echo "  ----------------------"

NODE="$(command -v node || ls /opt/homebrew/bin/node /usr/local/bin/node 2>/dev/null | head -1)"
if [ -z "$NODE" ]; then
  echo "  Node.js isn't installed. Opening nodejs.org: install the LTS version, then double-click this file again."
  open "https://nodejs.org/en/download"; read -r -p "  Press Enter to close. " _; exit 1
fi

# stop any copy running by hand in Terminal, and the old automatic one
launchctl bootout "gui/$(id -u)" "$PL" 2>/dev/null
pkill -f "hideout-lights/start.sh" 2>/dev/null; pkill -f "HideoutLights/start.sh" 2>/dev/null; pkill -f "node server.js" 2>/dev/null
sleep 1

# copy the program; your positions, scenes and settings are kept (and carried over from this folder the first time)
mkdir -p "$DEST"
if [ "$SRC" != "$DEST" ]; then
  rsync -a --exclude layout.json --exclude myscenes.json --exclude music-settings.json --exclude saved-looks.json \
    --exclude lights.log --exclude previous-version --exclude .DS_Store "$SRC"/ "$DEST"/
  for f in layout.json myscenes.json music-settings.json saved-looks.json; do
    [ -f "$SRC/$f" ] && [ ! -f "$DEST/$f" ] && cp "$SRC/$f" "$DEST/$f"
  done
fi
chmod +x "$DEST/install.command" 2>/dev/null

# Govee key and PIN (asked only if not saved yet)
if [ ! -s "$HOME/.govee-key" ]; then
  read -r -p "  Paste your Govee API key, then Enter (or just Enter to skip): " K
  [ -n "$K" ] && printf '%s' "$K" > "$HOME/.govee-key"
fi
if [ ! -s "$HOME/.hideout-pin" ]; then
  read -r -p "  Choose a PIN for the lights page (staff only), then Enter: " P
  [ -n "$P" ] && printf '%s' "$P" > "$HOME/.hideout-pin"
fi
chmod 600 "$HOME/.govee-key" "$HOME/.hideout-pin" 2>/dev/null

# start at login, restart if it stops, keep the Mac awake while it runs
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PL" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>mt.hideout.lights</string>
  <key>ProgramArguments</key><array><string>/usr/bin/caffeinate</string><string>-is</string><string>/bin/sh</string><string>$DEST/start.sh</string></array>
  <key>WorkingDirectory</key><string>$DEST</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$(dirname "$NODE"):/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$DEST/lights.log</string>
  <key>StandardErrorPath</key><string>$DEST/lights.log</string>
</dict></plist>
EOF
launchctl bootstrap "gui/$(id -u)" "$PL"
sleep 5

if curl -s -m 3 -o /dev/null http://localhost:8080/api/info; then
  echo ""
  echo "  Done. The lights program now runs by itself, also after a restart."
  echo "  On this Mac:   http://localhost:8080"
  echo "  On phones (HIDEOUT Wi-Fi):  http://$(scutil --get LocalHostName 2>/dev/null || hostname -s).local:8080"
  IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)"; [ -n "$IP" ] && echo "                 or http://$IP:8080"
  echo "  If macOS asks whether node may find devices on your local network, click Allow."
  open "http://localhost:8080"
else
  echo "  It didn't start. The last lines of the log:"; tail -n 15 "$DEST/lights.log"
fi
echo ""
read -r -p "  Press Enter to close this window. " _
