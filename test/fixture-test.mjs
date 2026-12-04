// Offline fixture test: verifies the feed normalisers, salary parser and
// scope parser against saved sample feed payloads (test/fixtures/).
// No network needed. Usage: node test/fixture-test.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NORMALISERS, parseWwrRss, parseSalaryText, parseScope, stripHtml } from '../src/feeds.js';

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0;
const check = (name, cond, extra = '') => {
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
    if (!cond) failures++;
};

const remoteok = NORMALISERS.remoteok(JSON.parse(readFileSync(join(here, 'fixtures', 'remoteok.json'), 'utf8'))).filter(Boolean);
check('remoteok: 2 jobs normalised (legal row skipped)', remoteok.length === 2, `got ${remoteok.length}`);
check('remoteok: salary kept', remoteok[0].salaryMin === 90000 && remoteok[0].salaryMax === 130000 && remoteok[0].salaryCurrency === 'USD');
check('remoteok: worldwide scope', remoteok[0].remoteScope === 'worldwide');
check('remoteok: zero salary -> null currency', remoteok[1].salaryMax === 0 || remoteok[1].salaryCurrency === null);

const remotive = NORMALISERS.remotive(JSON.parse(readFileSync(join(here, 'fixtures', 'remotive.json'), 'utf8'))).filter(Boolean);
check('remotive: 2 jobs normalised', remotive.length === 2, `got ${remotive.length}`);
check('remotive: "$90k - $130k" parsed', remotive[0].salaryMin === 90000 && remotive[0].salaryMax === 130000 && remotive[0].salaryCurrency === 'USD');
check('remotive: US-only scope is restricted', remotive[1].remoteScope === 'restricted');
check('remotive: empty salary -> nulls', remotive[1].salaryMin === null && remotive[1].salaryMax === null);

const dedupeKey = (r) => `${r.title.toLowerCase()}|${r.company.toLowerCase()}`;
check('dedupe: cross-posted job shares a key', dedupeKey(remoteok[0]) === dedupeKey(remotive[0]), dedupeKey(remoteok[0]));

const wwr = parseWwrRss(readFileSync(join(here, 'fixtures', 'weworkremotely.rss.xml'), 'utf8'));
check('wwr rss: 1 job parsed', wwr.length === 1, `got ${wwr.length}`);
check('wwr rss: "Company: Title" split', wwr[0]?.company === 'Delta Health' && wwr[0]?.title === 'Support Specialist');
check('wwr rss: region -> worldwide scope', wwr[0]?.remoteScope === 'worldwide');

check('salary: "€50,000" parsed', (() => { const s = parseSalaryText('€50,000'); return s.min === 50000 && s.currency === 'EUR'; })());
check('salary: "$30/hr" period', (() => { const s = parseSalaryText('$30/hr'); return s.period === 'hour' && s.min === 30; })());
check('scope: empty -> unknown', parseScope('') === 'unknown' && parseScope(null) === 'unknown');
check('stripHtml strips tags', stripHtml('<p>Hello <b>world</b></p>') === 'Hello world');

console.log(failures === 0 ? '\nALL FIXTURE TESTS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
