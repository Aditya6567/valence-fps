#!/bin/bash
cd "$(dirname "$0")"

if [ ! -f "dist-server/server/index.js" ]; then
  echo "Building VALENCE..."
  npm run build
fi

SERVER_PID=""
if ! curl -sf http://localhost:3000/health >/dev/null 2>&1; then
  echo "Starting VALENCE server..."
  node dist-server/server/index.js &
  SERVER_PID=$!
  for i in $(seq 1 30); do
    curl -sf http://localhost:3000/health >/dev/null 2>&1 && break
    sleep 0.2
  done
fi

cleanup() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

URL="http://localhost:3000"
if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$URL" --window-size=1440,900
elif [ -d "/Applications/Microsoft Edge.app" ]; then
  open -na "Microsoft Edge" --args --app="$URL" --window-size=1440,900
else
  open "$URL"
fi

echo "VALENCE is running at $URL — close this window to stop the server."
if [ -n "$SERVER_PID" ]; then
  wait "$SERVER_PID"
fi
