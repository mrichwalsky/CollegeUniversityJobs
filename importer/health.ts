// Feed health: finds schools whose feeds are failing, empty, shrinking or not
// being checked, and sends an alert by email and/or webhook when the set of
// problems changes (plus a weekly reminder while anything is still wrong).
import { createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { Pool, RowDataPacket } from 'mysql2/promise';

export type ProblemKind = 'failing' | 'empty' | 'dropped' | 'not-checked';

export interface Problem {
  slug: string;
  name: string;
  kind: ProblemKind;
  detail: string;
}

const LABEL: Record<ProblemKind, string> = {
  failing: 'Failing',
  empty: 'Returned no jobs (kept existing ones)',
  dropped: 'Big drop in jobs',
  'not-checked': 'Not checked in 24 hours',
};

const DROP_RATIO = 0.4;          // below 40% of the recent average
const DROP_MIN_AVERAGE = 10;     // ignore small schools, where swings are normal
const REMIND_AFTER_DAYS = 7;     // re-send an unchanged alert after this long

function ago(d: Date): string {
  const h = Math.round((Date.now() - d.getTime()) / 3_600_000);
  if (h < 1) return 'less than an hour';
  if (h === 1) return '1 hour';
  return h < 48 ? `${h} hours` : `${Math.round(h / 24)} days`;
}

export async function checkHealth(pool: Pool): Promise<Problem[]> {
  const [schools] = await pool.query<RowDataPacket[]>(
    'SELECT id, slug, name FROM schools WHERE active = 1 ORDER BY name');
  const problems: Problem[] = [];

  for (const s of schools) {
    // Last 10 runs, newest first.
    const [runs] = await pool.query<RowDataPacket[]>(
      `SELECT started_at, status, items_found, error FROM ingest_runs
       WHERE school_id = ? ORDER BY id DESC LIMIT 10`, [s.id]);
    const add = (kind: ProblemKind, detail: string) =>
      problems.push({ slug: s.slug, name: s.name, kind, detail });

    const latest = runs[0];
    if (!latest || Date.now() - new Date(latest.started_at).getTime() > 24 * 3_600_000) {
      add('not-checked', latest ? `last checked ${ago(new Date(latest.started_at))} ago` : 'never checked');
      continue;
    }

    if (latest.status === 'error') {
      const streak = runs.findIndex((r) => r.status !== 'error');
      const lastGood = streak === -1 ? null : runs[streak];
      const since = lastGood
        ? `failing for ${ago(new Date(lastGood.started_at))}`
        : `failed the last ${runs.length} checks`;
      add('failing', `${since}: ${latest.error}`);
      continue;
    }

    if (latest.status === 'empty' && latest.error) {
      add('empty', latest.error);
      continue;
    }

    const previous = runs.slice(1, 6).filter((r) => r.status === 'ok');
    if (latest.status === 'ok' && previous.length >= 2) {
      const avg = previous.reduce((n, r) => n + r.items_found, 0) / previous.length;
      if (avg >= DROP_MIN_AVERAGE && latest.items_found < avg * DROP_RATIO) {
        add('dropped', `${latest.items_found} jobs now, ${Math.round(avg)} on average before`);
      }
    }
  }
  return problems;
}

export function formatReport(problems: Problem[], totals: { activeJobs: number; schools: number }): string {
  const head = `College & University Careers: ${totals.activeJobs.toLocaleString()} active jobs from ${totals.schools} schools.`;
  if (!problems.length) return `${head}\n\nAll feeds are healthy.`;

  const lines = [head, '', `${problems.length} feed problem${problems.length === 1 ? '' : 's'}:`];
  for (const kind of Object.keys(LABEL) as ProblemKind[]) {
    const group = problems.filter((p) => p.kind === kind);
    if (!group.length) continue;
    lines.push('', `${LABEL[kind]} (${group.length})`);
    for (const p of group) lines.push(`- ${p.name}: ${p.detail}`);
  }
  lines.push('', 'Feed URLs are in data/schools.json. Run `npm run health` on the server for the current status.');
  return lines.join('\n');
}

/** Same problems (ignoring details like hour counts) give the same fingerprint. */
function fingerprint(problems: Problem[]): string {
  const keys = problems.map((p) => `${p.slug}:${p.kind}`).sort().join('\n');
  return createHash('sha1').update(keys).digest('hex');
}

export function alertChannels() {
  const env = process.env;
  return {
    email: Boolean(env.ALERT_EMAIL_TO && env.SMTP_HOST),
    webhook: Boolean(env.ALERT_WEBHOOK_URL),
  };
}

async function send(subject: string, body: string): Promise<string[]> {
  const env = process.env;
  const sent: string[] = [];
  const channels = alertChannels();

  if (channels.email) {
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT ?? 587),
      secure: Number(env.SMTP_PORT ?? 587) === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } : undefined,
    });
    await transport.sendMail({
      from: env.ALERT_EMAIL_FROM || env.SMTP_USER || env.ALERT_EMAIL_TO,
      to: env.ALERT_EMAIL_TO,
      subject,
      text: body,
    });
    sent.push('email');
  }

  if (channels.webhook) {
    // "text" is what Slack and most chat tools read; "content" is Discord's.
    const message = `*${subject}*\n${body}`;
    const res = await fetch(env.ALERT_WEBHOOK_URL!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: message, content: message.slice(0, 1900) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Webhook returned HTTP ${res.status}`);
    sent.push('webhook');
  }
  return sent;
}

/**
 * Sends an alert if the problems differ from the last alert, if they're
 * unchanged but a week old, or to say everything recovered.
 * Returns a line for the log.
 */
export async function maybeAlert(
  pool: Pool,
  problems: Problem[],
  totals: { activeJobs: number; schools: number },
): Promise<string> {
  const fp = fingerprint(problems);
  const [[last]] = await pool.query<RowDataPacket[]>(
    'SELECT fingerprint, problems, sent_at FROM health_alerts ORDER BY id DESC LIMIT 1');

  const changed = last ? last.fingerprint !== fp : problems.length > 0;
  const stale = last && problems.length > 0
    && Date.now() - new Date(last.sent_at).getTime() > REMIND_AFTER_DAYS * 86_400_000;
  if (!changed && !stale) return problems.length ? 'Health: problems unchanged since last alert; not re-sending.' : 'Health: all feeds healthy.';

  const channels = alertChannels();
  if (!channels.email && !channels.webhook) {
    return `Health: ${problems.length} problem(s); alerts not configured (set ALERT_EMAIL_TO + SMTP_HOST, or ALERT_WEBHOOK_URL).`;
  }

  const subject = problems.length
    ? `CollegeJobs: ${problems.length} feed problem${problems.length === 1 ? '' : 's'}${stale && !changed ? ' (reminder)' : ''}`
    : 'CollegeJobs: all feeds healthy again';
  const body = formatReport(problems, totals);
  const sent = await send(subject, body);
  await pool.execute('INSERT INTO health_alerts (fingerprint, problems, body) VALUES (?, ?, ?)', [fp, problems.length, body]);
  return `Health: ${problems.length} problem(s); alert sent by ${sent.join(' and ')}.`;
}

export async function totals(pool: Pool) {
  const [[row]] = await pool.query<RowDataPacket[]>(
    `SELECT (SELECT COUNT(*) FROM jobs WHERE expired_at IS NULL) activeJobs,
            (SELECT COUNT(*) FROM schools WHERE active = 1) schools`);
  return { activeJobs: Number(row.activeJobs), schools: Number(row.schools) };
}

export { send as sendAlert };
