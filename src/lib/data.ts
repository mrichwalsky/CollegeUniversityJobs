// Build-time data access. Runs only during `astro build` / `astro dev`;
// the deployed site is plain HTML and never touches the database.
import type { RowDataPacket } from 'mysql2';
import { createPool } from '../../importer/db.ts';
import { logoMap } from '../../importer/logos.ts';

export interface School {
  id: number;
  slug: string;
  name: string;
  city: string | null;
  state: string | null;
  website: string | null;
  favicon_url: string | null;
  jobCount: number;
}

export interface Job {
  id: number;
  slug: string;
  title: string;
  url: string;
  description_html: string | null;
  location: string | null;
  job_type: string | null;
  category: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_period: string | null;
  posted_at: Date | null;
  closes_at: Date | null;
  first_seen_at: Date;
  school: School;
}

export const STATE_NAMES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
  LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
  VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico',
  VI: 'U.S. Virgin Islands',
};

interface Dataset {
  jobs: Job[];
  schools: School[];
  states: { code: string; name: string; slug: string; jobCount: number }[];
}

let cache: Promise<Dataset> | null = null;

/** Loads everything once per build; every page reuses the same result. */
export function getData(): Promise<Dataset> {
  cache ??= load();
  return cache;
}

async function load(): Promise<Dataset> {
  const pool = createPool();
  try {
    const [schoolRows] = await pool.query<RowDataPacket[]>(
      `SELECT s.id, s.slug, s.name, s.city, s.state, s.website, s.favicon_url,
              COUNT(j.id) AS jobCount
       FROM schools s
       LEFT JOIN jobs j ON j.school_id = s.id AND j.expired_at IS NULL
       GROUP BY s.id
       HAVING jobCount > 0
       ORDER BY s.name`);
    // Logos are downloaded by the importer into public/logos/. Only use a
    // logo we actually have; otherwise the page shows an initials badge.
    const logos = logoMap();
    const schools = schoolRows.map((r) => ({
      ...r,
      favicon_url: logos.get(r.slug) ?? null,
      jobCount: Number(r.jobCount),
    }) as School);
    const byId = new Map(schools.map((s) => [s.id, s]));

    const [jobRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, school_id, slug, title, url, description_html, location, job_type, category,
              salary_min, salary_max, salary_period, posted_at, closes_at, first_seen_at
       FROM jobs
       WHERE expired_at IS NULL
       ORDER BY COALESCE(posted_at, first_seen_at) DESC`);
    const jobs = jobRows.map((r) => ({
      ...r,
      salary_min: r.salary_min == null ? null : Number(r.salary_min),
      salary_max: r.salary_max == null ? null : Number(r.salary_max),
      school: byId.get(r.school_id)!,
    }) as Job);

    const stateCounts = new Map<string, number>();
    for (const j of jobs) {
      const st = j.school.state;
      if (st) stateCounts.set(st, (stateCounts.get(st) ?? 0) + 1);
    }
    const states = [...stateCounts]
      .map(([code, jobCount]) => {
        const name = STATE_NAMES[code] ?? code;
        return { code, name, slug: name.toLowerCase().replace(/[^a-z]+/g, '-'), jobCount };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return { jobs, schools, states };
  } finally {
    await pool.end();
  }
}

export function stateSlug(code: string | null): string | null {
  if (!code) return null;
  const name = STATE_NAMES[code] ?? code;
  return name.toLowerCase().replace(/[^a-z]+/g, '-');
}

export function formatSalary(j: Pick<Job, 'salary_min' | 'salary_max' | 'salary_period'>): string | null {
  if (j.salary_min == null && j.salary_max == null) return null;
  const fmt = (n: number) =>
    n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1000 ? 2 : 0 });
  const per = { HOUR: '/hr', DAY: '/day', WEEK: '/wk', MONTH: '/mo', YEAR: '/yr' }[j.salary_period ?? ''] ?? '';
  const lo = j.salary_min ?? j.salary_max!;
  const hi = j.salary_max ?? j.salary_min!;
  return (lo === hi ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`) + per;
}

export function formatDate(d: Date | null): string | null {
  return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null;
}
