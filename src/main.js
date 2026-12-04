// Remote Jobs Aggregator — main Actor script.
//
// Reads the OFFICIAL public feeds published by six remote-job boards
// (RemoteOK, Remotive, Himalayas, Jobicy, Arbeitnow, We Work Remotely),
// normalises them into one schema, merges cross-posted duplicates,
// parses salary ranges and applicant eligibility, and writes clean rows
// to the default dataset. No HTML scraping of the boards' websites,
// no login, no proxies — only the JSON/RSS feeds the boards publish
// for exactly this kind of reuse (listings link back to the board,
// as RemoteOK and Remotive require).

import { Actor, log } from 'apify';
import { HttpCrawler, ProxyConfiguration } from 'crawlee';
import { FEEDS, NORMALISERS, parseWwrRss, stripHtml, approxUsdYearly } from './feeds.js';

const normKey = (title, company) => `${(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${(company || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;

await Actor.init();

const input = (await Actor.getInput()) || {};
const {
    sources = Object.keys(FEEDS),
    keywords = [],
    categories = [],
    postedWithinDays = 30,
    minSalaryUsd = 0,
    worldwideOnly = false,
    onlyNew = false,
    stateStoreName = 'remote-jobs-aggregator-state',
    maxItems = 200,
    includeDescription = true,
} = input;

const wantedSources = sources.filter((s) => FEEDS[s]);
if (!wantedSources.length) {
    log.error('No valid sources selected. Valid sources: ' + Object.keys(FEEDS).join(', '));
    await Actor.exit({ exitCode: 1 });
}

const cutoff = Date.now() - postedWithinDays * 24 * 3600 * 1000;
const kw = keywords.map((k) => String(k).toLowerCase()).filter(Boolean);
const cats = categories.map((c) => String(c).toLowerCase()).filter(Boolean);

const matchesFilters = (row) => {
    if (row.postedAt && new Date(row.postedAt).getTime() < cutoff) return false;
    if (kw.length) {
        const hay = `${row.title} ${row.company} ${(row.tags || []).join(' ')}`.toLowerCase();
        if (!kw.some((k) => hay.includes(k))) return false;
    }
    if (cats.length) {
        const hay = `${row.category || ''} ${(row.tags || []).join(' ')}`.toLowerCase();
        if (!cats.some((c) => hay.includes(c))) return false;
    }
    if (worldwideOnly && row.remoteScope !== 'worldwide') return false;
    if (minSalaryUsd > 0) {
        const usd = approxUsdYearly(row);
        if (usd == null || usd < minSalaryUsd) return false;
    }
    return true;
};

// Monitor-mode state: jobIds delivered by earlier runs of this Actor.
let seen = {};
let stateStore = null;
if (onlyNew) {
    stateStore = await Actor.openKeyValueStore(stateStoreName);
    seen = (await stateStore.getValue('seen-jobs')) || {};
}

const byDedupeKey = new Map();
const stats = { fetched: 0, failedBoards: [] };

// Honor a standard HTTPS_PROXY env var when one is set (e.g. sandboxed
// local development). On the Apify platform no such variable is set and
// requests go direct, so this does not change production behaviour.
const envProxy = process.env.HTTPS_PROXY || process.env.https_proxy || null;
const proxyConfiguration = envProxy ? new ProxyConfiguration({ proxyUrls: [envProxy] }) : undefined;

const crawler = new HttpCrawler({
    ...(proxyConfiguration ? { proxyConfiguration } : {}),
    maxRequestsPerCrawl: wantedSources.length,
    maxConcurrency: 3,
    // We Work Remotely serves its RSS as application/rss+xml, which
    // HttpCrawler would otherwise reject.
    additionalMimeTypes: ['application/rss+xml'],
    requestHandlerTimeoutSecs: 60,
    maxRequestRetries: 2,
    async requestHandler({ request, body }) {
        const source = request.userData.source;
        try {
            let rows;
            if (source === 'weworkremotely') {
                rows = parseWwrRss(body.toString());
            } else {
                const parsed = JSON.parse(body.toString());
                rows = NORMALISERS[source](parsed);
            }
            let kept = 0;
            for (const row of rows) {
                if (!row || !row.title || !row.url) continue;
                stats.fetched++;
                const key = normKey(row.title, row.company);
                const existing = byDedupeKey.get(key);
                if (existing) {
                    if (!existing.sources.includes(row.source)) existing.sources.push(row.source);
                    if (!existing.allUrls.includes(row.url)) existing.allUrls.push(row.url);
                    // Prefer the copy that carries salary data.
                    if (existing.salaryMax == null && row.salaryMax != null) {
                        existing.salaryMin = row.salaryMin;
                        existing.salaryMax = row.salaryMax;
                        existing.salaryCurrency = row.salaryCurrency;
                        existing.salaryPeriod = row.salaryPeriod;
                    }
                    continue;
                }
                row.sources = [row.source];
                row.allUrls = [row.url];
                byDedupeKey.set(key, row);
                kept++;
            }
            log.info(`${FEEDS[source].label}: ${rows.filter(Boolean).length} rows read, ${kept} new unique jobs.`);
        } catch (err) {
            stats.failedBoards.push(source);
            log.warning(`${FEEDS[source].label} feed failed and was skipped (not charged): ${err.message}`);
        }
    },
});

await crawler.run(wantedSources.map((s) => ({ url: FEEDS[s].url, userData: { source: s } })));

// Newest first, then filter, dedupe-state, cap, and deliver.
const candidates = [...byDedupeKey.values()]
    .sort((a, b) => (b.postedAt || '').localeCompare(a.postedAt || ''))
    .filter(matchesFilters);

let delivered = 0;
const deliveredIds = { ...seen };
for (const row of candidates) {
    if (delivered >= maxItems) break;
    const isNew = !seen[row.jobId];
    if (onlyNew && !isNew) continue;
    const { _descriptionHtml, ...clean } = row;
    clean.isNew = isNew;
    clean.descriptionText = includeDescription ? stripHtml(_descriptionHtml) : null;
    await Actor.pushData(clean);
    try {
        await Actor.charge({ eventName: 'job', count: 1 });
    } catch {
        // Charging is a no-op in local runs; never fail the run over it.
    }
    deliveredIds[row.jobId] = new Date().toISOString();
    delivered++;
}

if (onlyNew && stateStore) {
    await stateStore.setValue('seen-jobs', deliveredIds);
}

log.info(`Done. Fetched ${stats.fetched} rows from ${wantedSources.length - stats.failedBoards.length}/${wantedSources.length} boards, delivered ${delivered} unique jobs.`);
if (stats.failedBoards.length) log.warning(`Boards skipped this run: ${stats.failedBoards.join(', ')}`);

await Actor.exit();
