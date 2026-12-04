// Local live test: runs the Actor with the Apify SDK's local storage
// against a small input (2 boards, max 10 jobs) and exports the dataset
// to test/sample-output.json and test/sample-output.csv.
//
// Usage: node test/run-local.mjs
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const storageDir = join(root, 'storage');
const kvDir = join(storageDir, 'key_value_stores', 'default');
const datasetDir = join(storageDir, 'datasets', 'default');

rmSync(datasetDir, { recursive: true, force: true });
mkdirSync(kvDir, { recursive: true });

const input = {
    sources: ['remoteok', 'remotive'],
    keywords: [],
    categories: [],
    postedWithinDays: 30,
    minSalaryUsd: 0,
    worldwideOnly: false,
    onlyNew: false,
    maxItems: 10,
    includeDescription: true,
};
writeFileSync(join(kvDir, 'INPUT.json'), JSON.stringify(input, null, 2));
console.log('Wrote local INPUT.json:', JSON.stringify(input));

const run = spawnSync('node', ['src/main.js'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, APIFY_LOCAL_STORAGE_DIR: storageDir },
});
if (run.status !== 0) {
    console.error(`Actor exited with code ${run.status}`);
    process.exit(run.status ?? 1);
}

let items = [];
if (existsSync(datasetDir)) {
    for (const f of readdirSync(datasetDir).filter((f) => f.endsWith('.json')).sort()) {
        items.push(JSON.parse(readFileSync(join(datasetDir, f), 'utf8')));
    }
}
console.log(`\nDataset rows: ${items.length}`);
for (const it of items.slice(0, 3)) {
    console.log(' -', JSON.stringify({ title: it.title, company: it.company, sources: it.sources, salaryMax: it.salaryMax, remoteScope: it.remoteScope, postedAt: it.postedAt }));
}

writeFileSync(join(root, 'test', 'sample-output.json'), JSON.stringify(items, null, 2));
const cols = ['jobId', 'title', 'company', 'sources', 'url', 'applyUrl', 'category', 'jobType', 'location', 'remoteScope', 'salaryMin', 'salaryMax', 'salaryCurrency', 'salaryPeriod', 'postedAt', 'isNew'];
const esc = (v) => {
    if (v == null) return '';
    const s = Array.isArray(v) ? v.join(';') : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = [cols.join(','), ...items.map((it) => cols.map((c) => esc(it[c])).join(','))].join('\n');
writeFileSync(join(root, 'test', 'sample-output.csv'), csv);
console.log('Wrote test/sample-output.json and test/sample-output.csv');
if (items.length === 0) {
    console.log('NOTE: 0 rows — the live feeds may be unreachable from this machine. Run `node test/fixture-test.mjs` to verify the normalisation pipeline offline.');
}
