# College & University Careers

A higher-ed job board built from schools' own hiring-system feeds.

- **Importer** (`importer/`): reads `data/schools.json`, fetches each school's feed, upserts jobs into MariaDB, expires jobs that drop out of the feed or pass their close date, and logs every run to `ingest_runs`.
- **Site** (`src/`): Astro, fully static. Pages are rendered from MariaDB at build time; the live site is plain HTML and never touches the database.
- **Search**: [Pagefind](https://pagefind.app), indexed at build time and run in the browser. Filters for state, school, job type and category. `src/pages/search.astro` draws the results; the details it shows come from each job page (`src/pages/jobs/[slug].astro`). Feed labels are tidied in `src/lib/normalize.ts` (`npm test` checks it).
- **Styles**: one stylesheet, `src/styles/site.css`, from the Claude Design file. Colors, type sizes and spacing are CSS variables at the top.
- **SEO**: `JobPosting` JSON-LD on every job page (Google for Jobs), a sitemap, and school and state landing pages.

## Supported hiring systems

| `ats_type` | Feed URL pattern | Notes |
|---|---|---|
| `peopleadmin` | `https://<host>/postings/all_jobs.atom` | Title, link, date, HTML description. Location comes from the school record. |
| `interviewexchange` | `https://<sub>.interviewexchange.com/jobsrss.jsp?COMPANYID=N` | Adds job type, category, salary, location and close date. Title has " - School" appended (stripped). Description is truncated by the feed. |
| `workday` | `https://<tenant>.<wdN>.myworkdayjobs.com/<Site>` | Uses the JSON API behind the career site. A shared portal is narrowed with the site's own filter parameters, e.g. `.../UW_Comprehensives?Institution=<id>`. Each job's details are fetched once, when it first appears; requests are 2 s apart and slow down further if Workday returns 429. After three 429s (often Cloudflare's bot check) or 10 minutes, the rest of that host's new jobs wait for the next run, so a large school can take a few runs to fill in. |

Add a school: add an entry to `data/schools.json` and run the importer. To pause one, add `"active": false`; its jobs leave the site at the next import and return once it is switched back on and imports. All Workday schools are paused for now, because Workday is refusing our requests. Add a hiring system: write a parser in `importer/parsers/` and register it in `PARSERS` in `importer/import.ts`.

## Local development

Requires Node 20.5+ and a MariaDB or MySQL database.

```bash
cp .env.example .env     # fill in DB_* and SITE_URL
npm install
npm run db:schema        # create tables
npm run import           # fetch feeds (or: npm run import -- <school-slug>)
npm run build            # dist/ = the whole site
npm run preview          # http://localhost:4321
```

## Deploying to Cloudways

Tested on Node 20.5.1. SSH in as the **app user** (it owns `public_html`). Paths below use the form `/home/SERVER.cloudwaysapps.com/APP/`.

1. **Create an app** (Custom PHP). Its database credentials are under *Application > Access Details > MySQL*.
2. **Put the code in `private_html`** (not web-accessible) and configure it:
   ```bash
   cd /home/SERVER.cloudwaysapps.com/APP/private_html
   git clone https://github.com/mrichwalsky/CollegeUniversityJobs.git collegejobs
   cd collegejobs
   cp .env.example .env   # DB_HOST=127.0.0.1, DB_NAME/USER/PASSWORD, SITE_URL
   ```
3. **Install and run:**
   ```bash
   ./scripts/refresh.sh --install   # npm packages + database tables
   ./scripts/refresh.sh             # import + build + publish to ../../public_html
   ```
   Always go through the script rather than calling `npm` directly. The app user's home folder isn't writable, so the script keeps npm's cache and Astro's settings inside the project and turns off Astro telemetry.
4. **Schedule it** in *Application > Cron Job Management*:
   ```
   0 */6 * * * /home/SERVER.cloudwaysapps.com/APP/private_html/collegejobs/scripts/refresh.sh >> /home/SERVER.cloudwaysapps.com/APP/private_html/refresh.log 2>&1
   ```
5. **Purge Varnish** after the first deploy if pages look stale (*Application > Manage Services*).

### Updating the live site

Merging to `main` updates it: the **Deploy** action (`.github/workflows/deploy.yml`) signs in to the server, gets the new code, installs packages if they changed, then rebuilds and publishes. You can also start it by hand under *Actions > Deploy > Run workflow*. Changes to documentation alone don't deploy.

The server must be set up first (steps 1-3 above). Then, on GitHub, create an environment named `live` (*Settings > Environments*), limit it to the `main` branch, and add these secrets from *Application > Access Details* in Cloudways:

| Secret | Value |
|---|---|
| `SSH_HOST` | Server's public IP |
| `SSH_USERNAME` | Application username (not the master user) |
| `SSH_PASSWORD` | Application password |

Optional environment *variables*: `APP_DIR`, the project's full path on the server if it isn't `private_html/collegejobs`; and `SSH_KNOWN_HOSTS`, the output of `ssh-keyscan <server IP>`, so the action refuses to send the password to any other server.

A deploy doesn't fetch job feeds; cron does. Files changed by hand on the server are set aside with `git stash`, not deleted. This repo is public, so its action logs are too.

To update by hand instead: `git pull`, then `./scripts/refresh.sh --install` if `package.json` changed, then `./scripts/refresh.sh` (or `--build` to skip fetching feeds).

`scripts/refresh.sh` uses a lock so cron runs never overlap. The importer fetches up to 6 hosts at once, so a stuck school doesn't hold up the rest, and stops after 45 minutes at most. If some schools fail it keeps going; if the import crashes (for example, bad database settings) or the build fails, it stops and leaves the live site as it was. It syncs with `rsync --delete-delay` so the live site is never half-empty.

## Feed health alerts

After every full import the importer checks each school's recent runs and flags:

| Problem | Meaning |
|---|---|
| Failing | The latest fetch errored (dead URL, moved hiring system, broken HTTPS). Says how long it's been failing. |
| Returned no jobs | A feed that normally has jobs came back empty, so its jobs were kept (outage guard). |
| Big drop | Jobs fell below 40% of the recent average (schools averaging 10+). |
| Not checked | An active school hasn't been fetched in 24 hours. |

An alert goes out when the set of problems **changes**, as a weekly reminder while anything is unresolved, and once when everything is healthy again. It doesn't repeat every 6 hours.

Set any of these in `.env` (see `.env.example`):

- **Email:** `ALERT_EMAIL_TO`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, optionally `ALERT_EMAIL_FROM`. Any SMTP service works (Postmark, Mailgun, SendGrid, SES...).
- **Chat webhook:** `ALERT_WEBHOOK_URL` (Slack, Discord, Google Chat...).
- **Cron monitor:** `HEALTHCHECK_URL`, e.g. a free [healthchecks.io](https://healthchecks.io) check. `refresh.sh` pings it at the start and end of each run (`/fail` if the run fails), so you hear about it if cron stops running entirely, which in-app alerts can't catch. Set the check's period to 6 hours.

On the server:

```bash
./scripts/refresh.sh --health        # current status, sends nothing
./scripts/refresh.sh --health-test   # send a test alert through the configured channels
```

Run history is in the `ingest_runs` table; sent alerts are in `health_alerts`.
