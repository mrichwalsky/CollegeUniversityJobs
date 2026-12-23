#!/usr/bin/env bash
# Import feeds, rebuild the static site, publish it to public_html.
#
# One-time setup (and after pulling changes to package.json):
#   ./scripts/refresh.sh --install
# Rebuild and publish without fetching feeds (used by deploys):
#   ./scripts/refresh.sh --build
# Feed health report / send a test alert:
#   ./scripts/refresh.sh --health
#   ./scripts/refresh.sh --health-test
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

# Feed health report (--health) or a test alert (--health-test). Read-only
# apart from sending the test; doesn't touch the site.
if [ "${1:-}" = "--health" ]; then exec npm run --silent health; fi
if [ "${1:-}" = "--health-test" ]; then exec npm run --silent health -- --test; fi

# Never run two refreshes at once (a slow feed shouldn't stack up cron runs).
# mkdir is atomic everywhere; a lock older than 2 hours is from a crashed run.
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then
    log "removing stale lock"
    rm -rf "$LOCK" && mkdir "$LOCK"
  else
    log "refresh already running, skipping"
    # Fine for cron, but a deploy must not look like it worked.
    if [ "${1:-}" = "--build" ]; then exit 1; fi
    exit 0
  fi
fi
# Optional "dead man's switch": an outside monitor (e.g. healthchecks.io)
# that emails you if these pings stop, which catches cron itself dying.
# Set HEALTHCHECK_URL in .env to turn it on.
# Not for --build: the monitor watches the cron imports.
HEALTHCHECK_URL="$(grep -E '^HEALTHCHECK_URL=' .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'"'"' ' || true)"
if [ "${1:-}" = "--build" ]; then HEALTHCHECK_URL=""; fi
ping_monitor() {
  [ -n "$HEALTHCHECK_URL" ] && curl -fsS -m 10 --retry 3 -o /dev/null "${HEALTHCHECK_URL}$1" || true
}
finish() {
  status=$?
  rm -rf "$LOCK"
  if [ "$status" -eq 0 ]; then ping_monitor ""; else ping_monitor "/fail"; fi
}
trap finish EXIT

log "=== refresh start"
ping_monitor "/start"

# The importer exits 2 when some schools failed but the rest imported: keep
# going so one dead feed doesn't freeze the site. Any other failure (bad
# database settings, a crash) stops here and leaves the live site alone.
status=0
if [ "${1:-}" != "--build" ]; then
  npm run --silent import || status=$?
fi
if [ "$status" -eq 2 ]; then
  log "some schools failed to import (see ingest_runs); continuing"
elif [ "$status" -ne 0 ]; then
  log "import failed (exit $status); live site left unchanged"
  exit "$status"
fi

# A failed build stops here, so the live site keeps its last good version.
npm run --silent build

# Publishing deletes pages that are no longer in the build, so a build from an
# empty database would wipe every job.
if [ ! -d dist/jobs ]; then
  log "the build has no jobs (empty database?); live site left unchanged"
  exit 1
fi

# Publish. Copy new and changed files first, delete stale ones last, so
# visitors never see a half-empty site. No owner/group/permission copying:
# on Cloudways public_html belongs to the app user.
rsync -rlt --omit-dir-times --delete-delay "$APP_DIR/dist/" "$PUBLIC_DIR/"

log "=== refresh done ($(find "$APP_DIR/dist/jobs" -name index.html | wc -l | tr -d ' ') job pages)"
