#!/usr/bin/env bash
# Runs on the server, sent over SSH by .github/workflows/deploy.yml.
# Gets the new code, then rebuilds and publishes the site. Job feeds are not
# fetched here; cron does that every 6 hours.
#
# The repo is public, so its Actions logs are too: don't print server paths.
set -euo pipefail

main() {
  local dir="" d before
  for d in "${APP_DIR:-}" "$PWD/private_html/collegejobs" "$HOME/private_html/collegejobs"; do
    if [ -n "$d" ] && [ -f "$d/scripts/refresh.sh" ]; then dir="$d"; break; fi
  done
  if [ -z "$dir" ]; then
    echo "Project folder not found. Set the APP_DIR variable in the live environment to its full path."
    exit 1
  fi
  cd "$dir"
  if [ ! -e .git ]; then
    echo "The project folder isn't a git clone. Set it up as described in the README."
    exit 1
  fi
  if [ ! -f .env ]; then
    echo "The project folder has no .env file. Set it up as described in the README."
    exit 1
  fi

  # Don't change the code under a running refresh (cron). A lock older than
  # 2 hours is from a crash; refresh.sh clears it.
  local waited=0
  while [ -n "$(find .refresh.lock -maxdepth 0 -mmin -120 2>/dev/null)" ]; do
    [ "$waited" -gt 0 ] || echo "A refresh is running; waiting for it to finish"
    if [ "$waited" -ge 2700 ]; then echo "Gave up after 45 minutes"; exit 1; fi
    sleep "${WAIT_STEP:-15}"; waited=$((waited + 15))
  done

  before="$(git rev-parse HEAD)"
  # Files edited or uploaded by hand would block the update. Keep a copy.
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    echo "Setting aside changes made on the server (see them with: git stash list)"
    git -c user.name=deploy -c user.email=deploy@localhost stash push --quiet -m "before deploy $COMMIT"
  fi
  git fetch --quiet origin main
  git checkout --quiet main
  git merge --ff-only --quiet origin/main
  git merge-base --is-ancestor "$COMMIT" HEAD || { echo "The server doesn't have commit $COMMIT"; exit 1; }
  echo "Code: ${before:0:7} -> $(git rev-parse --short=7 HEAD)"

  if [ ! -x node_modules/.bin/astro ] || ! git diff --quiet "$before" HEAD -- package-lock.json; then
    ./scripts/refresh.sh --install
  fi
  ./scripts/refresh.sh --build
}

# Read the whole script before running it, and give commands no input, so
# none of them can swallow the rest of it.
main < /dev/null 2>&1 | sed -u "s|$HOME|~|g; s|/home/[^/ ]*/[^/ ]*|~|g"
