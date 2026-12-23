// Tidies up what the feeds send, at build time. The database keeps the
// original values. No database access here, so it can be tested on its own.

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

export type JobType = 'Full-time' | 'Part-time' | 'Adjunct' | 'Temporary/Contract';

/**
 * Feeds label the same thing many ways ("Full Time Exempt", "Full-time
 * Non-Exempt"...). Labels that only describe pay status ("Exempt", "Hourly")
 * say nothing about the type, so they give null. Many adjunct jobs are labeled
 * "Part-time" or not at all, so a title starting with "Adjunct" counts too.
 */
export function groupJobType(raw: string | null, title: string): JobType | null {
  const t = raw ?? '';
  if (/adjunct/i.test(t) || /^adjunct\b/i.test(title.trim())) return 'Adjunct';
  if (/temp|contract|seasonal|casual/i.test(t)) return 'Temporary/Contract';
  if (/part[\s-]*time/i.test(t)) return 'Part-time';
  if (/full[\s-]*time/i.test(t)) return 'Full-time';
  return null;
}

/**
 * Where the job is, always with a state. Some feeds only say "Main Campus",
 * so add the school's own city and state when the location has no state.
 */
export function jobPlace(
  location: string | null,
  school: { city: string | null; state: string | null },
): string | null {
  const home = [school.city, school.state].filter(Boolean).join(', ') || null;
  if (!location) return home;
  const hasState = /,\s*[A-Z]{2}\b/.test(location)
    || Object.values(STATE_NAMES).some((n) => new RegExp(`\\b${n}\\b`, 'i').test(location));
  return hasState || !home ? location : `${location} (${home})`;
}

export function initials(name: string): string {
  return name
    .replace(/^(The|University of|College of)\s+/i, '')
    .split(/\s+/)
    .filter((w) => /^[A-Z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('');
}

/**
 * Schools' category labels rarely match each other, so the search filter only
 * tells teaching jobs from the rest. Vague labels ("Other", "Education") and
 * pay classes ("Contract/Hourly") give null. The job page shows the original.
 */
export function groupCategory(raw: string | null): 'Faculty' | 'Staff' | null {
  if (!raw) return null;
  if (/faculty|adjunct/i.test(raw)) return 'Faculty';
  if (/student (?!services|affairs)|graduate assistant/i.test(raw)) return null;
  if (/staff|professional|administrative|classified|clerical|management|maintenance|services|affairs|finance|technology|healthcare/i.test(raw)) return 'Staff';
  return null;
}

/** Titles typed in all capitals are shown slightly smaller. */
export const isCaps = (title: string) => /[A-Z]{2}/.test(title) && title === title.toUpperCase();

/** Some feeds cut descriptions short and end them with "...". */
export const isCutOff = (html: string) => /(\.\.\.|…)\s*$/.test(html.replace(/<[^>]+>/g, ''));

/** Makes a school's (already sanitized) description HTML presentable. */
export function tidyHtml(html: string): string {
  const br = '(?:<br\\s*/?>|&nbsp;|\\s)*';
  let depth = 0;
  return html
    .replace(new RegExp(`${br}</(p|div|li)>`, 'g'), '</$1>') // trailing line breaks
    .replace(/<(p|div)>(?:<br\s*\/?>|&nbsp;|\s)*<\/\1>/g, '') // empty paragraphs
    .replace(/(?:<br\s*\/?>(?:&nbsp;|\s)*){3,}/g, '<br><br>')
    // A paragraph holding only bold text is a heading in disguise.
    .replace(/<(p|div)>(\s*<(strong|b)>[^<]{1,80}<\/\3>[\s:]*<\/\1>)/g, '<$1 class="as-heading">$2')
    // Wide tables scroll sideways. Tables inside tables scroll with the outer one.
    .replace(/<(\/?)table\b[^>]*>/g, (tag, close) => {
      if (!close) return depth++ === 0 ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Table">${tag}` : tag;
      return --depth === 0 ? `${tag}</div>` : tag;
    });
}
