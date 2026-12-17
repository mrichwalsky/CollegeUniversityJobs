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

Requires Node 20.12+ and a MariaDB or MySQL database.

```bash
cp .env.example .env     # fill in DB_* and SITE_URL
npm install
npm run db:schema        # create tables
npm run import           # fetch feeds (or: npm run import -- <school-slug>)
npm run build            # dist/ = the whole site
npm run preview          # http://localhost:4321
```

## Deploying to Cloudways

1. **Create an app** (PHP / Custom PHP). Note its folder name, shown in the app's details.
2. **Create the database.** The app comes with one; take the credentials from *Application > Access Details > MySQL*.
3. **Check Node** over SSH (master credentials): `node -v` must be 20.12 or newer.
4. **Put the code in `private_html`** (not web-accessible):
   ```bash
   cd ~/applications/APPFOLDER/private_html
   git clone https://github.com/mrichwalsky/CollegeUniversityJobs.git collegejobs
   cd collegejobs
   cp .env.example .env   # set DB_HOST=localhost, DB_NAME/USER/PASSWORD, SITE_URL
   npm ci
   npm run db:schema
   ./scripts/refresh.sh   # import + build + publish to ../../public_html
   ```
5. **Schedule it** with Cloudways *Cron Job Management* (Advanced tab) or `crontab -e`:
   ```
   0 */6 * * * /home/master/applications/APPFOLDER/private_html/collegejobs/scripts/refresh.sh >> /home/master/applications/APPFOLDER/private_html/refresh.log 2>&1
   ```
6. **Purge Varnish** after the first deploy if pages look stale (*Application > Manage Services*).

`scripts/refresh.sh` uses a lock so cron runs never overlap. It keeps going if a school fails, never publishes a failed build, and syncs with `rsync --delete-delay` so the live site is never half-empty.

## Checking feed health

```sql
-- Latest run per school, problems first
SELECT s.name, r.status, r.items_found, r.created, r.expired, r.error, r.started_at
FROM ingest_runs r
JOIN schools s ON s.id = r.school_id
WHERE r.id IN (SELECT MAX(id) FROM ingest_runs GROUP BY school_id)
ORDER BY r.status = 'ok', s.name;
```
