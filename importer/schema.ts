// Creates the tables if they don't exist. Safe to run repeatedly.
import { readFileSync } from 'node:fs';
import { createPool } from './db.ts';

const sql = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
const pool = createPool();
await pool.query(sql);
await pool.end();
console.log('Schema is up to date.');
