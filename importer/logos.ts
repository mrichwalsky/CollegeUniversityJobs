// Downloads each school's icon into public/logos/<slug>.<ext>, so the site
// serves logos from its own domain and doesn't break when a school redesigns.
// Tries the favicon_url from schools.json first, then the icons declared on
// the school's homepage, then /favicon.ico. Re-checks every 30 days.
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Resolved from the project root (npm scripts and refresh.sh run there), not
// from this file: Astro bundles this module elsewhere during the build.
export const LOGO_DIR = new URL('public/logos/', pathToFileURL(`${process.cwd()}/`));
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const UA = 'Mozilla/5.0 (compatible; CollegeJobsBot/1.0; +https://www.collegeanduniversity.careers)';

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/ico': 'ico',
  'image/svg+xml': 'svg',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export interface LogoSchool {
  slug: string;
  website?: string | null;
  favicon_url?: string | null;
  feed_url: string;
}

function existing(slug: string): string | null {
  if (!existsSync(LOGO_DIR)) return null;
  return readdirSync(LOGO_DIR).find((f) => f.startsWith(`${slug}.`)) ?? null;
}

/** Best guess at the school's homepage. */
function homepage(s: LogoSchool): string | null {
  if (s.website) return s.website;
  const host = new URL(s.feed_url).hostname;
  // jobs.uri.edu -> uri.edu. Vendor-hosted feeds (peopleadmin.com,
  // interviewexchange.com) don't reveal the school's domain.
  if (host.endsWith('.edu')) return `https://${host.split('.').slice(-2).join('.')}/`;
  if (s.favicon_url) {
    const fh = new URL(s.favicon_url).hostname;
    if (fh.endsWith('.edu')) return `https://${fh.split('.').slice(-2).join('.')}/`;
  }
  return null;
}

async function fetchImage(url: string): Promise<{ ext: string; data: Buffer } | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const ext = EXT[type];
    if (!ext) return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length < 100 || data.length > 500_000) return null;
    return { ext, data };
  } catch {
    return null;
  }
}

/** Icon URLs declared in a homepage's <head>, best first. */
async function declaredIcons(page: string): Promise<string[]> {
  try {
    const res = await fetch(page, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return [];
    const html = (await res.text()).slice(0, 200_000);
    const found: { href: string; score: number }[] = [];
    for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
      const rel = tag.match(/\brel\s*=\s*["']([^"']+)["']/i)?.[1].toLowerCase() ?? '';
      const href = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
      if (!href || !/\bicon\b/.test(rel)) continue;
      // Prefer apple-touch-icon (square, decent size), then sized PNGs.
      const score = rel.includes('apple-touch-icon') ? 3 : /\.png/i.test(href) ? 2 : 1;
      found.push({ href: new URL(href.replace(/&amp;/g, '&'), res.url).href, score });
    }
    return found.sort((a, b) => b.score - a.score).map((f) => f.href);
  } catch {
    return [];
  }
}

async function findLogo(s: LogoSchool) {
  const tried = new Set<string>();
  const attempt = async (url: string | null | undefined) => {
    if (!url || tried.has(url)) return null;
    tried.add(url);
    return fetchImage(url);
  };

  let img = await attempt(s.favicon_url);
  const home = homepage(s);
  if (!img && home) {
    for (const url of await declaredIcons(home)) {
      if ((img = await attempt(url))) break;
    }
    img ??= await attempt(new URL('/favicon.ico', home).href);
  }
  return img;
}

/** Fetches missing or stale logos. Returns counts for the log. */
export async function syncLogos(schools: LogoSchool[], concurrency = 6) {
  mkdirSync(LOGO_DIR, { recursive: true });
  const stats = { fresh: 0, fetched: 0, missing: [] as string[] };
  const queue = [...schools];

  await Promise.all(Array.from({ length: concurrency }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const have = existing(s.slug);
      if (have && Date.now() - statSync(new URL(have, LOGO_DIR)).mtimeMs < MAX_AGE_MS) {
        stats.fresh++;
        continue;
      }
      const img = await findLogo(s);
      if (img) {
        if (have) rmSync(new URL(have, LOGO_DIR));
        writeFileSync(new URL(`${s.slug}.${img.ext}`, LOGO_DIR), img.data);
        stats.fetched++;
      } else if (!have) {
        stats.missing.push(s.slug);
      }
      // If a refresh fails we keep the old file rather than losing the logo.
    }
  }));
  return stats;
}

/** slug -> "/logos/<file>", for the build. */
export function logoMap(): Map<string, string> {
  const map = new Map<string, string>();
  if (!existsSync(LOGO_DIR)) return map;
  for (const f of readdirSync(LOGO_DIR)) {
    const slug = f.slice(0, f.lastIndexOf('.'));
    map.set(slug, `/logos/${f}`);
  }
  return map;
}
