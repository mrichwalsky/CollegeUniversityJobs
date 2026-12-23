// PeopleAdmin: https://<host>/postings/all_jobs.atom
// Atom feed with id, title, link, published and HTML content. No location,
// salary or job type, so those come from the school record.
// Virginia's community colleges share one feed that names the college in
// pa:agency, so that becomes the location.
import type { Parser } from './types.ts';
import { xml, text, date, decodeEntities } from './util.ts';

/** "Blue Ridge Community College (Div)" or "NV280-Provost Loudoun" to a college name. */
export function college(agency: string | null): string | null {
  if (agency?.startsWith('NV280-')) return 'Northern Virginia Community College';
  return agency?.replace(/\s*\(Div\)$/, '').replace(/\bVa\b/, 'Virginia') ?? null;
}

export const peopleadmin: Parser = (body, school) => {
  const doc = xml.parse(body);
  const entries: any[] = doc?.feed?.entry ?? [];

  // A school with no openings gets one placeholder entry titled "No Positions
  // Currently Open" that links to the search page. It isn't a job.
  const real = entries.filter((e) => {
    const title = text(e.title) ?? '';
    const href = JSON.stringify(e.link ?? '');
    return !/^no positions currently open/i.test(title) && !href.includes('/postings/search');
  });

  return real.map((e) => {
    const links = Array.isArray(e.link) ? e.link : [e.link];
    const alt = links.find((l: any) => l?.['@rel'] === 'alternate') ?? links[0];
    const url = alt?.['@href'] ?? text(e.id) ?? '';
    const content = text(e.content);

    return {
      externalId: text(e.id) ?? url,
      title: decodeEntities(text(e.title) ?? 'Untitled'),
      url,
      descriptionHtml: content ? decodeEntities(content) : null,
      location: [college(text(e['pa:agency'])) ?? school.city, school.state].filter(Boolean).join(', ') || null,
      jobType: null,
      category: null,
      salaryMin: null,
      salaryMax: null,
      salaryPeriod: null,
      postedAt: date(e.published) ?? date(e.updated),
      closesAt: null,
    };
  });
};
