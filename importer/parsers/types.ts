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
}

/** A parser turns a feed body into jobs. One per applicant tracking system. */
export type Parser = (body: string, school: School) => ParsedJob[];
