#!/bin/bash
set -u

APP_DIR="/home/centurye/isaiahnailbar.com/backend"
PHP_BIN="/usr/local/bin/php"
PID_FILE="/tmp/isaiah-backend-8000.pid"
LOCK_FILE="/tmp/isaiah-backend-8000.lock"
LOG_FILE="$APP_DIR/storage/logs/laravel-server.log"
HEALTH_URL="http://127.0.0.1:8000/api/v1/categories"

# Exit immediately when the local Laravel server already responds normally.
if /usr/bin/curl -fsS --max-time 4 "$HEALTH_URL" >/dev/null 2>&1; then
  exit 0
fi

# Prevent overlapping cron ticks from racing while restarting.
exec 9>"$LOCK_FILE"
if ! /usr/bin/flock -n 9; then
  exit 0
fi

if /usr/bin/curl -fsS --max-time 4 "$HEALTH_URL" >/dev/null 2>&1; then
  exit 0
fi

cd "$APP_DIR" || exit 1
mkdir -p storage/framework/views storage/framework/sessions storage/framework/cache/data storage/logs

# Terminate only stale/frozen processes from our previous backend PID, never cron's shell.
if [ -f "$PID_FILE" ]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    kill "$OLD_PID" 2>/dev/null || true
    sleep 1
    kill -9 "$OLD_PID" 2>/dev/null || true
  fi
fi

/usr/bin/pkill -u centurye -f "isaiahnailbar\.com/backend.*resources/server[.]php" 2>/dev/null || true
/usr/bin/pkill -u centurye -f "[a]rtisan serve --host=127\.0\.0\.1 --port=8000" 2>/dev/null || true

# Release the flock fd before spawning the detached daemon.
exec 9>&-

if [ -f "$LOG_FILE" ] && [ "$(wc -c < "$LOG_FILE" 2>/dev/null || echo 0)" -gt 10485760 ]; then
  mv -f "$LOG_FILE" "$LOG_FILE.1" 2>/dev/null || true
fi

printf '[%s] Starting Laravel backend on 127.0.0.1:8000...\n' "$(date -u '+%Y-%m-%d %H:%M:%S')" >> "$LOG_FILE"
PHP_CLI_SERVER_WORKERS=4 /usr/bin/setsid "$PHP_BIN" artisan serve --host=127.0.0.1 --port=8000 --no-reload </dev/null >> "$LOG_FILE" 2>&1 &
NEW_PID=$!
echo "$NEW_PID" > "$PID_FILE"
