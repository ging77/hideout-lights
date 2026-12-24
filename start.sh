#!/bin/sh
# Hideout Lights — start script. After running install.command once, the Mac starts this by itself.
# To run it by hand instead:   sh ~/HideoutLights/start.sh
# The Govee key is read from the file ~/.govee-key (one line, just the key), unless GOVEE_API_KEY is already set.

cd "$(dirname "$0")" || exit 1
# when started by the Mac at login, Terminal's PATH isn't there: add the usual places Node is installed
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
# keep the log from growing forever
[ -f lights.log ] && [ "$(wc -c < lights.log)" -gt 5000000 ] && tail -c 1000000 lights.log > lights.log.tmp && mv lights.log.tmp lights.log

if [ -z "$GOVEE_API_KEY" ] && [ -f "$HOME/.govee-key" ]; then
  GOVEE_API_KEY=$(tr -d ' \r\n' < "$HOME/.govee-key")
fi
if [ -z "$GOVEE_API_KEY" ]; then
  echo "No Govee key found. Save it once with:"
  echo "  printf 'YOUR-KEY' > ~/.govee-key"
  echo "(starting anyway — only lights found on the local network will show)"
fi
export GOVEE_API_KEY

# PIN for the control page (the Wi-Fi is shared with guests). Save it once with:  printf '1234' > ~/.hideout-pin
if [ -z "$HIDEOUT_PIN" ] && [ -f "$HOME/.hideout-pin" ]; then
  HIDEOUT_PIN=$(tr -d ' \r\n' < "$HOME/.hideout-pin")
fi
if [ -z "$HIDEOUT_PIN" ]; then
  echo "No PIN set. Guests on the Wi-Fi could control the lights. Set one with:"
  echo "  printf 'YOUR-PIN' > ~/.hideout-pin"
fi
export HIDEOUT_PIN

# Only these Hideout lights (names as in the Govee app)
export ONLY="BlueHut L flood,BlueHut R flood,Projector Light,LED Bulb String Lights,Ceiling Light A,Ceiling Light B,Ceiling Light C,Ceiling Light D,Ceiling Light 4,Ceiling Light 6,Outdoor Neon Light,Flood Lights live stag"

# Keeps running; restarts by itself after an update. Ctrl+C stops it.
trap 'exit 0' INT TERM
while true; do
  node server.js
  code=$?
  [ $code -eq 75 ] || { echo "stopped (code $code) — restarting in 3s, Ctrl+C to quit"; sleep 3; }
done
