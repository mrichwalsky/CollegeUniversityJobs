import { existsSync, readFileSync } from 'node:fs';

/**
 * Loads KEY=value lines from the project's .env into process.env.
 * Variables already set in the environment win, so cron or the shell can
 * override. (Node's own process.loadEnvFile needs 20.12+, and some servers
 * run older Node 20 releases.)
 */
export function loadEnv(path: string | URL = new URL('../.env', import.meta.url)): void {
  if (!existsSync(path)) return;
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    let value = line.slice(eq + 1).trim();
    const quoted = value.match(/^(['"])(.*)\1$/);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, '');
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
