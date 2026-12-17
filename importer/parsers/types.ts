export interface School {
  id: number;
  slug: string;
  name: string;
  city: string | null;
  state: string | null;
  ats_type: string;
  feed_url: string;
}

/** One job as read from a feed, before it touches the database. */
export interface ParsedJob {
  externalId: string;
  title: string;
  url: string;
  descriptionHtml: string | null;
  location: string | null;
  jobType: string | null;
  category: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryPeriod: string | null;
  postedAt: Date | null;
  closesAt: Date | null;
  /** Only title, url and last-seen are current; keep the stored details. */
  partial?: boolean;
}

/** A parser turns a feed body into jobs. One per applicant tracking system. */
export type Parser = (body: string, school: School) => ParsedJob[];

/**
 * For systems with an API instead of a feed (Workday): the parser fetches
 * jobs itself. `knownIds` are the school's jobs already in the database, so
 * it can skip re-fetching their details; it marks those jobs `partial`.
 */
export interface FetchContext {
  knownIds: Set<string>;
  userAgent: string;
}
export interface FetchingParser {
  fetchJobs: (school: School, ctx: FetchContext) => Promise<ParsedJob[]>;
}
