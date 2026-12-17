import { existsSync } from 'node:fs';
import mysql from 'mysql2/promise';

// Load .env from the project root if present (Node 20.12+). Real environment
// variables win, so cron or the shell can still override.
const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Shared by the importer and the Astro build. Reads DB_* from the environment
// (Node's --env-file, or the shell). Defaults suit a local MariaDB.
export function createPool() {
  return mysql.createPool({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'collegejobs',
    socketPath: process.env.DB_SOCKET || undefined,
    charset: 'utf8mb4',
    connectionLimit: 5,
    multipleStatements: true,
    dateStrings: false,
  });
}
