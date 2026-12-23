// Workday career sites (*.myworkdayjobs.com), through the same JSON API the
// site's own job search uses. robots.txt allows the career site paths.
//
// feed_url is the career site's URL, as you'd browse it:
//   https://onu.wd501.myworkdayjobs.com/ONU
// A shared portal (one Workday site for several campuses) is narrowed with the
// same query parameters the site's own filters put in the URL:
//   https://wisconsin.wd1.myworkdayjobs.com/UW_Comprehensives?Institution=<id>
//
// The job list gives titles and links only, so each job's details are fetched
// once, when it first appears. Requests are paced and back off on HTTP 429.
// Workday sits behind Cloudflare, which sometimes answers 429 with a bot check
// we can't (and shouldn't) pass. After a few 429s, or when the time budget runs
// out, we leave that host alone until the next run and keep what we have.
import type { FetchingParser, ParsedJob, School } from './types.ts';

const PAGE_SIZE = 20;               // Workday's maximum
const PACE_MS = 2_000;              // between requests to the same host (1s draws 429s)
const MAX_PACE_MS = 10_000;         // pacing slows down to this after 429s
const BACKOFF_MS = 30_000;          // wait after a 429 when no Retry-After
const MAX_DETAILS_PER_RUN = 400;    // the rest are picked up next run
const TIMEOUT_MS = 30_000;
const MAX_WAIT_MS = 60_000;         // longest Retry-After we sit through
const MAX_THROTTLES = 3;            // 429s per host per run before giving up on it
const HOST_BUDGET_MS = 10 * 60_000; // per host per run, for fetching job details
const MAX_DETAIL_ERRORS = 3;        // in a row, before leaving the rest for next run

const lastRequest = new Map<string, number>();
// Per host: slows down after each 429 and stays slower for the rest of the run.
const pace = new Map<string, number>();
export const throttleStats = { hits: 0 };
const throttles = new Map<string, number>();
const deadline = new Map<string, number>();
const blocked = (origin: string) => (throttles.get(origin) ?? 0) >= MAX_THROTTLES;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Site {
  origin: string;
  tenant: string;
  site: string;
  facets: Record<string, string[]>;
}

export function parseSiteUrl(feedUrl: string): Site {
  const u = new URL(feedUrl);
  const parts = u.pathname.split('/').filter(Boolean);
  // Skip a locale segment such as en-US.
  const site = /^[a-z]{2}-[A-Z]{2}$/.test(parts[0] ?? '') ? parts[1] : parts[0];
  if (!site) throw new Error(`Workday URL has no site name: ${feedUrl}`);
  const facets: Record<string, string[]> = {};
  for (const [k, v] of u.searchParams) (facets[k] ??= []).push(v);
  return { origin: u.origin, tenant: u.hostname.split('.')[0], site, facets };
}

async function request<T>(site: Site, path: string, ua: string, body?: unknown): Promise<T> {
  const url = `${site.origin}/wday/cxs/${site.tenant}/${site.site}${path}`;
  if (!deadline.has(site.origin)) deadline.set(site.origin, Date.now() + HOST_BUDGET_MS);
  for (;;) {
    if (blocked(site.origin)) {
      throw new Error(`${new URL(site.origin).hostname} is refusing automated requests (HTTP 429); will try again next run`);
    }
    const gap = pace.get(site.origin) ?? PACE_MS;
    const wait = (lastRequest.get(site.origin) ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest.set(site.origin, Date.now());

    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        'User-Agent': ua,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 429) {
      await res.body?.cancel();
      throttleStats.hits++;
      throttles.set(site.origin, (throttles.get(site.origin) ?? 0) + 1);
      if (blocked(site.origin)) continue; // throws above, without waiting
      pace.set(site.origin, Math.min(gap * 2, MAX_PACE_MS));
      const after = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1_000, MAX_WAIT_MS) : BACKOFF_MS);
      lastRequest.set(site.origin, Date.now());
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('json')) throw new Error(`Not a Workday API response (${type}) from ${url}`);
    return (await res.json()) as T;
  }
}

interface ListResponse {
  total: number;
  jobPostings: { title: string; externalPath: string; locationsText?: string }[];
}

interface DetailResponse {
  jobPostingInfo: {
    title: string;
    jobDescription?: string;
    location?: string;
    additionalLocations?: string[];
    startDate?: string;
    endDate?: string;
    timeType?: string;
    jobReqId?: string;
  };
}

/** The requisition ID at the end of the path (…/Title_JR10017538), else the path. */
function externalId(path: string): string {
  const last = path.split('/').pop() ?? path;
  const m = last.match(/_([A-Za-z]*\d[\w-]*)$/);
  return m ? m[1] : path;
}

/** Workday dates are plain YYYY-MM-DD. Read them as noon UTC so they don't shift a day. */
function day(s: string | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return new Date(`${s}T12:00:00Z`);
}

export const workday: FetchingParser = {
  async fetchJobs(school: School, ctx) {
    const site = parseSiteUrl(school.feed_url);
    const appliedFacets = site.facets;

    // 1. The full list, 20 at a time.
    const listed: ListResponse['jobPostings'] = [];
    let total = Infinity;
    for (let offset = 0; offset < total; offset += PAGE_SIZE) {
      const page = await request<ListResponse>(site, '/jobs', ctx.userAgent,
        { appliedFacets, limit: PAGE_SIZE, offset, searchText: '' });
      // Workday reports the total on the first page only.
      if (offset === 0) total = page.total ?? 0;
      if (!page.jobPostings?.length) break;
      listed.push(...page.jobPostings);
      if (offset > 5_000) break; // safety net
    }

    // 2. Details for jobs we haven't stored yet.
    const jobs: ParsedJob[] = [];
    const seen = new Set<string>();
    let detailsFetched = 0;
    let errorsInARow = 0;
    let postponed = 0;
    for (const item of listed) {
      const id = externalId(item.externalPath);
      if (seen.has(id)) continue; // one job listed under several locations
      seen.add(id);
      const url = `${site.origin}/${site.site}${item.externalPath}`;
      const base: ParsedJob = {
        externalId: id, title: item.title, url, descriptionHtml: null, location: null,
        jobType: null, category: null, salaryMin: null, salaryMax: null, salaryPeriod: null,
        postedAt: null, closesAt: null,
      };

      if (ctx.knownIds.has(id)) {
        // Already stored: keep it listed and alive.
        jobs.push({ ...base, partial: true });
        continue;
      }
      // Over this run's budget: not stored yet, so the next run picks it up.
      if (detailsFetched >= MAX_DETAILS_PER_RUN || errorsInARow >= MAX_DETAIL_ERRORS
        || blocked(site.origin) || Date.now() > deadline.get(site.origin)!) {
        postponed++;
        continue;
      }

      let d: DetailResponse['jobPostingInfo'];
      try {
        d = (await request<DetailResponse>(site, item.externalPath, ctx.userAgent)).jobPostingInfo;
        if (!d) throw new Error('no job details in the response');
      } catch (e) {
        // Don't lose the jobs already fetched because one couldn't be.
        errorsInARow++;
        postponed++;
        console.log(`  ${school.name}: ${item.title}: ${e instanceof Error ? e.message : e}`);
        continue;
      }
      errorsInARow = 0;
      detailsFetched++;
      if (detailsFetched % 25 === 0) console.log(`  ${school.name}: ${detailsFetched} new jobs fetched so far`);
      const locations = [d.location, ...(d.additionalLocations ?? [])].filter(Boolean);
      jobs.push({
        ...base,
        title: d.title || item.title,
        descriptionHtml: d.jobDescription ?? null,
        location: locations.length ? locations.join('; ') : (school.city && school.state ? `${school.city}, ${school.state}` : null),
        jobType: d.timeType ?? null,
        postedAt: day(d.startDate),
        closesAt: day(d.endDate),
      });
    }
    if (postponed) console.log(`  ${school.name}: ${postponed} new job(s) left for the next run`);
    return jobs;
  },
};
