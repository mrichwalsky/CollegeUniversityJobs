import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { loadEnv } from './importer/env.ts';

loadEnv(new URL('./.env', import.meta.url));

// Static output: every page is rendered at build time from MariaDB.
// SITE_URL must be the public address (used for canonical URLs, sitemap, JSON-LD).
export default defineConfig({
  site: process.env.SITE_URL ?? 'http://localhost:4321',
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [sitemap()],
});
