// Importer: syncs data/schools.json into the database, fetches every active
// school's feed, upserts its jobs, and expires jobs that left the feed.
//
//   npm run import                 # all schools
//   npm run import -- fashion-institute-of-technology   # one school by slug
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sanitizeHtml from 'sanitize-html';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import { createPool } from './db.ts';
import type { FetchingParser, Parser, School, ParsedJob } from './parsers/types.ts';
import { peopleadmin } from './parsers/peopleadmin.ts';
import { interviewexchange } from './parsers/interviewexchange.ts';
import { workday, throttleStats } from './parsers/workday.ts';
import { syncLogos, type LogoSchool } from './logos.ts';
import { checkHealth, maybeAlert, totals as healthTotals } from './health.ts';

const PARSERS: Record<string, Parser | FetchingParser> = { peopleadmin, interviewexchange, workday };

const USER_AGENT = 'CollegeJobsBot/1.0 (+https://www.collegeanduniversity.careers)';
const FETCH_TIMEOUT_MS = 30_000;
// If a feed that normally has jobs suddenly returns none, treat it as an
// outage and keep the existing jobs instead of expiring them all.
const EMPTY_FEED_GUARD = 3;
// Schools on different hosts are fetched at the same time, so a slow or stuck
// one only holds up others on its own host.
const CONCURRENCY = 6;
// Backstop: whatever goes wrong, stop here so refresh.sh can publish what was
// saved. Must stay under refresh.sh's 2-hour stale lock.
const MAX_RUN_MS = 45 * 60_000;

const pool = createPool();
const onlySlug = process.argv[2];

function slugify(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90)
    .replace(/-+$/, '');
}

function jobSlug(job: ParsedJob, school: School): string {
  const h = createHash('sha1').update(`${school.id}:${job.externalId}`).digest('hex').slice(0, 8);
  return `${slugify(job.title)}-${h}`;
}

function clean(html: string | null): string | null {
  if (!html) return null;
  return sanitizeHtml(html, {
    allowedTags: ['p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'h2', 'h3', 'h4', 'a', 'div', 'span', 'table', 'tr', 'td', 'th', 'tbody', 'thead'],
    allowedAttributes: { a: ['href'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: 'nofollow noopener', target: '_blank' }) },
  }).trim() || null;
}

async function syncSchools(): Promise<LogoSchool[]> {
  const list = JSON.parse(readFileSync(new URL('../data/schools.json', import.meta.url), 'utf8'));
  for (const s of list) {
    await pool.execute(
      `INSERT INTO schools (slug, name, city, state, website, favicon_url, ats_type, feed_url, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), city=VALUES(city), state=VALUES(state),
         website=VALUES(website), favicon_url=VALUES(favicon_url), ats_type=VALUES(ats_type),
         feed_url=VALUES(feed_url), active=VALUES(active)`,
      [s.slug, s.name, s.city ?? null, s.state ?? null, s.website ?? null, s.favicon_url ?? null,
       s.ats_type, s.feed_url, s.active === false ? 0 : 1],
    );
  }
  // Schools removed from the JSON file stop importing (their jobs expire below).
  const slugs = list.map((s: { slug: string }) => s.slug);
  await pool.query('UPDATE schools SET active = 0 WHERE slug NOT IN (?)', [slugs]);
  return list.filter((s: { active?: boolean }) => s.active !== false);
}

async function fetchFeed(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/atom+xml, application/rss+xml, application/xml, text/xml, */*' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  const body = await res.text();
  // When a school changes hiring systems, the old feed URL usually redirects
  // to an HTML page. Say so plainly instead of failing inside the XML parser.
  if (!/<(rss|feed)[\s>]/.test(body.slice(0, 2000))) {
    const moved = res.url !== url ? ` (redirected to ${res.url})` : '';
    throw new Error(`Not a feed: got ${res.headers.get('content-type') ?? 'unknown content'}${moved}. The school may have changed hiring systems.`);
  }
  return body;
}

// Database writes go one school at a time: they're quick, and parallel
// upserts into the same table can deadlock.
let lastSave: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = lastSave.then(work);
  lastSave = run.catch(() => {});
  return run;
}

async function importSchool(school: School) {
  const startedAt = new Date();
  let jobs: ParsedJob[] | Error;
  try {
    jobs = await fetchJobs(school);
  } catch (e) {
    jobs = e instanceof Error ? e : new Error(String(e));
  }
  return oneAtATime(() => saveSchool(school, startedAt, jobs));
}

async function fetchJobs(school: School): Promise<ParsedJob[]> {
  const parse = PARSERS[school.ats_type];
  if (!parse) throw new Error(`No parser for ats_type "${school.ats_type}"`);

  let jobs: ParsedJob[];
  if (typeof parse === 'function') {
    jobs = parse(await fetchFeed(school.feed_url), school);
  } else {
    const [known] = await pool.query<RowDataPacket[]>(
      'SELECT external_id FROM jobs WHERE school_id = ?', [school.id]);
    jobs = await parse.fetchJobs(school, {
      knownIds: new Set(known.map((r) => r.external_id as string)),
      userAgent: USER_AGENT,
    });
  }
  return jobs.filter((j) => j.url && j.externalId);
}

async function saveSchool(school: School, startedAt: Date, jobs: ParsedJob[] | Error) {
  const stats = { found: 0, created: 0, updated: 0, expired: 0 };
  let status = 'ok';
  let error: string | null = null;

  try {
    if (jobs instanceof Error) throw jobs;
    stats.found = jobs.length;

    if (jobs.length === 0) {
      const [[{ n }]] = await pool.query<RowDataPacket[]>(
        'SELECT COUNT(*) n FROM jobs WHERE school_id = ? AND expired_at IS NULL', [school.id]);
      status = 'empty';
      if (n >= EMPTY_FEED_GUARD) {
        error = `Feed returned 0 jobs but ${n} are active; kept them (possible outage).`;
        return;
      }
    }

    const seenIds: string[] = [];
    for (const job of jobs) {
      seenIds.push(job.externalId);
      if (job.partial) {
        // Details were stored when the job first appeared; just mark it seen.
        await pool.execute(
          `UPDATE jobs SET title = ?, url = ?, last_seen_at = NOW(), expired_at = NULL
           WHERE school_id = ? AND external_id = ?`,
          [job.title.slice(0, 300), job.url, school.id, job.externalId]);
        continue;
      }
      const [res] = await pool.execute<ResultSetHeader>(
        `INSERT INTO jobs (school_id, external_id, slug, title, url, description_html, location, job_type,
           category, salary_min, salary_max, salary_period, posted_at, closes_at, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
         ON DUPLICATE KEY UPDATE title=VALUES(title), url=VALUES(url), description_html=VALUES(description_html),
           location=VALUES(location), job_type=VALUES(job_type), category=VALUES(category),
           salary_min=VALUES(salary_min), salary_max=VALUES(salary_max), salary_period=VALUES(salary_period),
           posted_at=COALESCE(VALUES(posted_at), posted_at), closes_at=VALUES(closes_at),
           last_seen_at=NOW(), expired_at=NULL`,
        [school.id, job.externalId, jobSlug(job, school), job.title.slice(0, 300), job.url,
         clean(job.descriptionHtml), job.location, job.jobType, job.category, job.salaryMin,
         job.salaryMax, job.salaryPeriod, job.postedAt, job.closesAt],
      );
      // MariaDB: 1 = inserted, 2 = updated, 0 = unchanged.
      if (res.affectedRows === 1) stats.created++;
      else if (res.affectedRows === 2) stats.updated++;
    }

    // Anything for this school that wasn't in the feed this time has closed.
    const [exp] = await pool.query<ResultSetHeader>(
      `UPDATE jobs SET expired_at = NOW()
       WHERE school_id = ? AND expired_at IS NULL ${seenIds.length ? 'AND external_id NOT IN (?)' : ''}`,
      seenIds.length ? [school.id, seenIds] : [school.id]);
    stats.expired = exp.affectedRows;
  } catch (e) {
    status = 'error';
    error = e instanceof Error ? e.message : String(e);
  } finally {
    await pool.execute(
      `INSERT INTO ingest_runs (school_id, started_at, finished_at, status, items_found, created, updated, expired, error)
       VALUES (?, ?, NOW(), ?, ?, ?, ?, ?, ?)`,
      [school.id, startedAt, status, stats.found, stats.created, stats.updated, stats.expired, error]);
    const flag = status === 'ok' ? '✓' : status === 'empty' ? '∅' : '✗';
    console.log(`${flag} ${school.name.padEnd(42)} found ${String(stats.found).padStart(4)}  +${stats.created} ~${stats.updated} -${stats.expired}${error ? `  ${error}` : ''}`);
  }
  return status;
}

setTimeout(() => {
  console.log(`Import stopped after ${MAX_RUN_MS / 60_000} minutes; unfinished schools will be tried next run.`);
  process.exit(2);
}, MAX_RUN_MS).unref();

// Create any missing tables (cheap and idempotent), so new tables from a
// `git pull` exist without re-running the install step.
await pool.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));

const schoolList = await syncSchools();

const [schools] = await pool.query<(School & RowDataPacket)[]>(
  `SELECT id, slug, name, city, state, ats_type, feed_url FROM schools WHERE active = 1 ${onlySlug ? 'AND slug = ?' : ''} ORDER BY name`,
  onlySlug ? [onlySlug] : []);

// Logos: only missing or month-old ones are fetched, so this is quick after
// the first run. Skipped when importing a single school.
if (!onlySlug) {
  const logos = await syncLogos(schoolList);
  console.log(`Logos: ${logos.fresh} current, ${logos.fetched} fetched, ${logos.missing.length} not found${logos.missing.length ? ` (${logos.missing.join(', ')})` : ''}\n`);
}

let failures = 0;
// One queue per host (its schools run in order, so pacing holds), longest first.
const byHost = new Map<string, School[]>();
for (const school of schools) {
  const host = URL.canParse(school.feed_url) ? new URL(school.feed_url).hostname : school.feed_url;
  byHost.set(host, [...(byHost.get(host) ?? []), school]);
}
const queues = [...byHost.values()].sort((a, b) => b.length - a.length);
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  for (let queue = queues.shift(); queue; queue = queues.shift()) {
    for (const school of queue) {
      if ((await importSchool(school)) === 'error') failures++;
    }
  }
}));

// Jobs past their closing date, and jobs of schools no longer listed.
const [closed] = await pool.query<ResultSetHeader>(
  `UPDATE jobs j JOIN schools s ON s.id = j.school_id SET j.expired_at = NOW()
   WHERE j.expired_at IS NULL AND (j.closes_at < NOW() OR s.active = 0)`);

const [[totals]] = await pool.query<RowDataPacket[]>(
  'SELECT SUM(expired_at IS NULL) active, SUM(expired_at IS NOT NULL) expired FROM jobs');
console.log(`\nClosed or delisted: ${closed.affectedRows}. Active jobs: ${totals.active ?? 0}, expired: ${totals.expired ?? 0}.`);
if (failures) console.log(`${failures} school(s) failed. See ingest_runs.`);
if (throttleStats.hits) console.log(`Workday asked us to slow down ${throttleStats.hits} time(s); pacing was reduced.`);

// Feed health and alerts, after full imports only. An alert that can't be
// sent is logged but doesn't fail the import.
if (!onlySlug) {
  try {
    const problems = await checkHealth(pool);
    console.log(await maybeAlert(pool, problems, await healthTotals(pool)));
  } catch (e) {
    console.log(`Health: could not send alert: ${e instanceof Error ? e.message : e}`);
  }
}

await pool.end();
// 2 = some schools failed (refresh.sh keeps going); a crash exits 1.
process.exitCode = failures ? 2 : 0;
