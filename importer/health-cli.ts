// npm run health               print current feed health (sends nothing)
// npm run health -- --test     send a test alert through the configured channels
import { createPool } from './db.ts';
import { alertChannels, checkHealth, formatReport, sendAlert, totals } from './health.ts';

const pool = createPool();
try {
  const t = await totals(pool);
  if (process.argv.includes('--test')) {
    const ch = alertChannels();
    if (!ch.email && !ch.webhook) {
      console.log('No alert channel configured. Set ALERT_EMAIL_TO + SMTP_HOST (and SMTP_USER/SMTP_PASSWORD), or ALERT_WEBHOOK_URL, in .env.');
      process.exitCode = 1;
    } else {
      const sent = await sendAlert('CollegeJobs: test alert', `This is a test.\n\n${formatReport(await checkHealth(pool), t)}`);
      console.log(`Test alert sent by ${sent.join(' and ')}.`);
    }
  } else {
    console.log(formatReport(await checkHealth(pool), t));
  }
} finally {
  await pool.end();
}
