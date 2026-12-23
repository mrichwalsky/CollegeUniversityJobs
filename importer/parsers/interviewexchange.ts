// InterviewExchange: https://<sub>.interviewexchange.com/jobsrss.jsp?COMPANYID=N
// RSS 2.0 with extra elements: category, maincategory, jobtype, salary
// (salaryType/payFrom/payTo), location and endDate. The description is
// truncated by the feed and ends with a "more..." link.
import type { Parser } from './types.ts';
import { xml, text, date, money } from './util.ts';

const PERIODS: Record<string, string> = {
  hourly: 'HOUR',
  daily: 'DAY',
  weekly: 'WEEK',
  monthly: 'MONTH',
  annual: 'YEAR',
  annually: 'YEAR',
  yearly: 'YEAR',
  salary: 'YEAR',
};

/** IE titles end in " - School Name". Strip it (the old implodeTitle trick). */
function cleanTitle(title: string, schoolName: string): string {
  const suffix = ` - ${schoolName}`;
  if (title.endsWith(suffix)) return title.slice(0, -suffix.length).trim();
  const i = title.lastIndexOf(' - ');
  return i > 0 ? title.slice(0, i).trim() : title.trim();
}

/**
 * "Open until filled" jobs get a far-off placeholder close date (1 Jan 2050).
 * Treat anything more than five years out as no close date.
 */
export function closeDate(value: unknown): Date | null {
  const d = date(value);
  return d && d.getTime() < Date.now() + 5 * 365 * 24 * 60 * 60 * 1000 ? d : null;
}

/** Drop the "Location / Category / Posted On" header and the "more..." link. */
function cleanDescription(html: string): string {
  let out = html;
  const marker = out.search(/Job Description:\s*<\/B>/i);
  if (marker >= 0) out = out.slice(out.indexOf('>', marker) + 1);
  out = out.replace(/^\s*<br\s*\/?>/i, '');
  out = out.replace(/<a [^>]*>\s*more\.\.\.\s*<\/a>\s*$/i, '');
  return out.trim();
}

export const interviewexchange: Parser = (body, school) => {
  const doc = xml.parse(body);
  const items: any[] = doc?.rss?.channel?.item ?? [];

  return items.map((it) => {
    const url = (text(it.link) ?? '').replace(/^http:/, 'https:');
    const guid = text(it.guid) ?? url;
    const period = text(it.salary?.salaryType)?.toLowerCase() ?? '';
    const desc = text(it.description);

    return {
      externalId: guid,
      title: cleanTitle(text(it.title) ?? 'Untitled', school.name),
      url,
      descriptionHtml: desc ? cleanDescription(desc) : null,
      location: text(it.location) ?? ([school.city, school.state].filter(Boolean).join(', ') || null),
      jobType: text(it.jobtype),
      category: text(it.maincategory) ?? text(it.category),
      salaryMin: money(it.salary?.payFrom),
      salaryMax: money(it.salary?.payTo),
      salaryPeriod: PERIODS[period] ?? null,
      postedAt: date(it.pubDate),
      closesAt: closeDate(it.endDate),
    };
  });
};
