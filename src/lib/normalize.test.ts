// Run: npm test
import assert from 'node:assert/strict';
import { closeDate } from '../../importer/parsers/interviewexchange.ts';
import { groupCategory, groupJobType, isCaps, isCutOff, jobPlace, tidyHtml } from './normalize.ts';
import { college } from '../../importer/parsers/peopleadmin.ts';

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

for (const [raw, want] of [
  ['Academic / Faculty', 'Faculty'],
  ['Administrative and Professional', 'Staff'],
  ['Student Services', 'Staff'],
  ['Graduate Assistant', null],
  ['CSEA', null],
  ['Education', null],
  [null, null],
] as const) assert.equal(groupCategory(raw), want, String(raw));

assert.equal(isCaps('ASSOCIATE VICE PRESIDENT/CMU ONLINE'), true);
assert.equal(isCaps('Bursar'), false);
assert.equal(isCutOff('<p>providing educati...</p> '), true);
assert.equal(isCutOff('<p>Apply by May 1.</p>'), false);

assert.equal(tidyHtml('<div>Hi<br /><br /></div><div><br /></div><p>&nbsp;</p>'), '<div>Hi</div>');
assert.equal(tidyHtml('a<br><br /> <br>b'), 'a<br><br>b');
assert.equal(tidyHtml('<p><strong>Duties</strong></p>'), '<p class="as-heading"><strong>Duties</strong></p>');
assert.equal(tidyHtml('<p><strong>Note</strong> text</p>'), '<p><strong>Note</strong> text</p>');
const nested = tidyHtml('<table><tr><td><table></table></td></tr></table>');
assert.equal(nested.match(/table-scroll/g)?.length, 1);
assert.ok(nested.endsWith('</table></div>'));
console.log('ok');
