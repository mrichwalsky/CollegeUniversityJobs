# College & University Careers

A higher-ed job board built from schools' own hiring-system feeds.

- **Importer** (`importer/`): reads `data/schools.json`, fetches each school's feed, upserts jobs into MariaDB, expires jobs that drop out of the feed or pass their close date, and logs every run to `ingest_runs`.
- **Site** (`src/`): Astro, fully static. Pages are rendered from MariaDB at build time; the live site is plain HTML and never touches the database.
- **Search**: [Pagefind](https://pagefind.app), indexed at build time and run in the browser. Filters for school, state, job type and category.
- **SEO**: `JobPosting` JSON-LD on every job page (Google for Jobs), a sitemap, and school and state landing pages.

## Supported hiring systems

| `ats_type` | Feed URL pattern | Notes |
|---|---|---|
| `peopleadmin` | `https://<host>/postings/all_jobs.atom` | Title, link, date, HTML description. Location comes from the school record. |
| `interviewexchange` | `https://<sub>.interviewexchange.com/jobsrss.jsp?COMPANYID=N` | Adds job type, category, salary, location and close date. Title has " - School" appended (stripped). Description is truncated by the feed. |

Add a school: add an entry to `data/schools.json` and run the importer. Add a hiring system: write a parser in `importer/parsers/` and register it in `PARSERS` in `importer/import.ts`.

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

To update: `git pull`, then `./scripts/refresh.sh --install` if `package.json` changed, then `./scripts/refresh.sh`.

`scripts/refresh.sh` uses a lock so cron runs never overlap. If some schools fail it keeps going; if the import crashes (for example, bad database settings) or the build fails, it stops and leaves the live site as it was. It syncs with `rsync --delete-delay` so the live site is never half-empty.

## Checking feed health

```sql
-- Latest run per school, problems first
SELECT s.name, r.status, r.items_found, r.created, r.expired, r.error, r.started_at
FROM ingest_runs r
JOIN schools s ON s.id = r.school_id
WHERE r.id IN (SELECT MAX(id) FROM ingest_runs GROUP BY school_id)
ORDER BY r.status = 'ok', s.name;
```
