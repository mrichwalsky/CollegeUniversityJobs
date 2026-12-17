#!/usr/bin/env bash
# Import feeds, rebuild the static site, publish it to public_html.
#
# One-time setup (and after pulling changes to package.json):
#   ./scripts/refresh.sh --install
#
# Cron, every 6 hours (Cloudways: Application > Cron Job Management):
#   0 */6 * * * /home/SERVER.cloudwaysapps.com/APP/private_html/collegejobs/scripts/refresh.sh >> /home/SERVER.cloudwaysapps.com/APP/private_html/refresh.log 2>&1
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
# Default: public_html next to private_html (Cloudways layout). Override with PUBLIC_DIR.
PUBLIC_DIR="${PUBLIC_DIR:-$(cd "$APP_DIR/../.." && pwd)/public_html}"
LOCK="$APP_DIR/.refresh.lock"

# On Cloudways the app user's home folder isn't writable, so npm can't use
# its default ~/.npm cache. Keep the cache inside the project instead.
export npm_config_cache="$APP_DIR/.npm-cache"
export npm_config_update_notifier=false
# Same reason: Astro's telemetry and other tools write settings under the
# home folder. Turn telemetry off and send any other config writes here.
export ASTRO_TELEMETRY_DISABLED=1
export XDG_CONFIG_HOME="$APP_DIR/.config"
export XDG_CACHE_HOME="$APP_DIR/.npm-cache"

log() { echo "$(date "+%Y-%m-%d %H:%M:%S") $*"; }

cd "$APP_DIR"

if [ "${1:-}" = "--install" ]; then
  log "installing packages"
  npm ci --no-audit --no-fund
  log "creating database tables"
  npm run --silent db:schema
  log "install done; now run ./scripts/refresh.sh"
  exit 0
fi

if [ ! -x node_modules/.bin/astro ] || [ ! -x node_modules/.bin/tsx ]; then
  log "packages are not installed. Run: ./scripts/refresh.sh --install"
  exit 1
fi

# Never run two refreshes at once (a slow feed shouldn't stack up cron runs).
# mkdir is atomic everywhere; a lock older than 2 hours is from a crashed run.
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then
    log "removing stale lock"
    rm -rf "$LOCK" && mkdir "$LOCK"
  else
    log "refresh already running, skipping"
    exit 0
  fi
fi
trap 'rm -rf "$LOCK"' EXIT

log "=== refresh start"

# The importer exits 2 when some schools failed but the rest imported: keep
# going so one dead feed doesn't freeze the site. Any other failure (bad
# database settings, a crash) stops here and leaves the live site alone.
set +e
npm run --silent import
status=$?
set -e
if [ "$status" -eq 2 ]; then
  log "some schools failed to import (see ingest_runs); continuing"
elif [ "$status" -ne 0 ]; then
  log "import failed (exit $status); live site left unchanged"
  exit "$status"
fi

# A failed build stops here, so the live site keeps its last good version.
npm run --silent build

# Publish. Copy new and changed files first, delete stale ones last, so
# visitors never see a half-empty site. No owner/group/permission copying:
# on Cloudways public_html belongs to the app user.
rsync -rlt --omit-dir-times --delete-delay "$APP_DIR/dist/" "$PUBLIC_DIR/"

log "=== refresh done ($(find "$APP_DIR/dist/jobs" -name index.html | wc -l | tr -d ' ') job pages)"
