#!/usr/bin/env bash
# Import feeds, rebuild the static site, publish it to public_html.
# Run from cron on the Cloudways server, e.g. every 6 hours:
#   0 */6 * * * /home/master/applications/APPFOLDER/private_html/collegejobs/scripts/refresh.sh >> /home/master/applications/APPFOLDER/private_html/refresh.log 2>&1
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
# Default: public_html next to private_html (Cloudways layout). Override with PUBLIC_DIR.
PUBLIC_DIR="${PUBLIC_DIR:-$(cd "$APP_DIR/../.." && pwd)/public_html}"
LOCK="$APP_DIR/.refresh.lock"

cd "$APP_DIR"

# Never run two refreshes at once (a slow feed shouldn't stack up cron runs).
# mkdir is atomic everywhere; a lock older than 2 hours is from a crashed run.
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then
    echo "$(date "+%Y-%m-%d %H:%M:%S") removing stale lock"
    rm -rf "$LOCK" && mkdir "$LOCK"
  else
    echo "$(date "+%Y-%m-%d %H:%M:%S") refresh already running, skipping"
    exit 0
  fi
fi
trap 'rm -rf "$LOCK"' EXIT

echo "$(date "+%Y-%m-%d %H:%M:%S") === refresh start"

# One failing school shouldn't block the rest of the site from updating:
# the importer exits 1 when any school fails, so report it and carry on.
if ! npm run --silent import; then
  echo "$(date "+%Y-%m-%d %H:%M:%S") some schools failed to import (see ingest_runs); continuing"
fi

# A failed build stops here, so the live site keeps its last good version.
npm run --silent build

# Publish. Copy new and changed files first, delete stale ones last, so
# visitors never see a half-empty site.
rsync -a --delete-delay "$APP_DIR/dist/" "$PUBLIC_DIR/"

echo "$(date "+%Y-%m-%d %H:%M:%S") === refresh done ($(find "$APP_DIR/dist/jobs" -name index.html | wc -l | tr -d ' ') job pages)"
