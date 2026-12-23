// Run: npm test
import assert from 'node:assert/strict';
import { closeDate } from '../../importer/parsers/interviewexchange.ts';
import { college } from '../../importer/parsers/peopleadmin.ts';
import { groupJobType, jobPlace } from './normalize.ts';

for (const [agency, want] of [
  ['Blue Ridge Community College (Div)', 'Blue Ridge Community College'],
  ['Southside Va Community College (Div)', 'Southside Virginia Community College'],
  ['NV280-Provost Loudoun', 'Northern Virginia Community College'],
  [null, null],
] as const) assert.equal(college(agency), want);

for (const [raw, title, want] of [
  ['Full Time Exempt', 'Bursar', 'Full-time'],
  ['Full-time Non-Exempt', 'Bursar', 'Full-time'],
  ['Full time', 'Bursar', 'Full-time'],
  ['Part-time', 'Tutor', 'Part-time'],
  ['Part-time', 'Adjunct Faculty - Biology', 'Adjunct'],
  ['Adjunct \u00a0', 'Biology', 'Adjunct'],
  ['Part-time Temporary', 'Clerk', 'Temporary/Contract'],
  ['Contract', 'Clerk', 'Temporary/Contract'],
  ['Exempt', 'Dean', null],
  ['Hourly', 'Clerk', null],
  [null, 'Dean', null],
  [null, 'Coordinator, Adjunct Support', null],
] as const) assert.equal(groupJobType(raw, title), want, `${raw} / ${title}`);

const ada = { city: 'Ada', state: 'OH' };
assert.equal(jobPlace('Ruskin, FL', ada), 'Ruskin, FL');
assert.equal(jobPlace('Columbus, Ohio', ada), 'Columbus, Ohio');
assert.equal(jobPlace('Main Campus', ada), 'Main Campus (Ada, OH)');
assert.equal(jobPlace(null, ada), 'Ada, OH');

const soon = new Date(Date.now() + 30 * 864e5);
assert.equal(closeDate('Sat, 01 Jan 2050 23:59:59 -0500'), null);
assert.equal(closeDate(soon.toUTCString())?.toUTCString(), soon.toUTCString());
assert.equal(closeDate(undefined), null);
console.log('ok');
