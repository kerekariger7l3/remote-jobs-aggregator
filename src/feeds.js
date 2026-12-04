// Feed definitions, salary/scope parsers and per-board normalisers.
// Exported separately from main.js so the local fixture test can verify
// normalisation without running the full Actor.

import * as cheerio from 'cheerio';

export const FEEDS = {
    remoteok: { label: 'RemoteOK', url: 'https://remoteok.com/api' },
    remotive: { label: 'Remotive', url: 'https://remotive.com/api/remote-jobs?limit=250' },
    himalayas: { label: 'Himalayas', url: 'https://himalayas.app/jobs/api?limit=100' },
    jobicy: { label: 'Jobicy', url: 'https://jobicy.com/api/v2/remote-jobs?count=100' },
    arbeitnow: { label: 'Arbeitnow', url: 'https://www.arbeitnow.com/api/job-board-api?page=1' },
    weworkremotely: { label: 'We Work Remotely', url: 'https://weworkremotely.com/remote-jobs.rss' },
};

// Rough FX used ONLY for the minSalaryUsd filter. Stored salary fields
// always keep the board's original currency.
export const TO_USD = { USD: 1, EUR: 1.08, GBP: 1.27 };

export const stripHtml = (html, maxLen = 4000) => {
    if (!html) return null;
    const text = cheerio.load(`<body>${html}</body>`)('body').text().replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, maxLen) : null;
};

export const parseScope = (locationText) => {
    if (!locationText) return 'unknown';
    const t = String(locationText).trim();
    if (!t) return 'unknown';
    if (/worldwide|anywhere|global|all countries/i.test(t)) return 'worldwide';
    return 'restricted';
};

// Parse Remotive-style free-text salaries: "$40k - $60k", "€50,000", "$30/hr"…
export const parseSalaryText = (raw) => {
    const out = { min: null, max: null, currency: null, period: 'year' };
    if (!raw) return out;
    const s = String(raw);
    if (/\$|USD/i.test(s)) out.currency = 'USD';
    else if (/€|EUR/i.test(s)) out.currency = 'EUR';
    else if (/£|GBP/i.test(s)) out.currency = 'GBP';
    if (/hour|\/hr/i.test(s)) out.period = 'hour';
    else if (/month|\/mo/i.test(s)) out.period = 'month';
    const nums = [...s.replace(/[$€£,]/g, '').matchAll(/(\d+(?:\.\d+)?)\s*(k)?/gi)]
        .map((m) => parseFloat(m[1]) * (m[2] ? 1000 : 1))
        .filter((n) => n > 0);
    if (nums.length === 1) { out.min = nums[0]; out.max = nums[0]; }
    if (nums.length >= 2) { out.min = Math.min(nums[0], nums[1]); out.max = Math.max(nums[0], nums[1]); }
    return out;
};

export const toYearly = (amount, period) => {
    if (amount == null) return null;
    if (period === 'hour') return amount * 2080;
    if (period === 'month') return amount * 12;
    return amount;
};

export const approxUsdYearly = (salary) => {
    if (!salary || salary.max == null) return null;
    const fx = TO_USD[salary.currency || 'USD'] ?? 1;
    return toYearly(salary.max, salary.period || 'year') * fx;
};

export const iso = (v) => {
    if (!v) return null;
    const d = typeof v === 'number' ? new Date(v * (v < 1e12 ? 1000 : 1)) : new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const fromRemoteOk = (j) => {
    if (!j || !j.position || !j.company) return null;
    return {
        jobId: `remoteok:${j.id}`,
        source: 'remoteok',
        title: j.position,
        company: j.company,
        companyLogo: j.logo || null,
        url: j.url || `https://remoteok.com/remote-jobs/${j.slug || j.id}`,
        applyUrl: j.apply_url || j.url || null,
        category: Array.isArray(j.tags) && j.tags.length ? j.tags[0] : null,
        tags: j.tags || [],
        jobType: null,
        location: j.location || null,
        remoteScope: parseScope(j.location),
        salaryMin: j.salary_min || null,
        salaryMax: j.salary_max || null,
        salaryCurrency: (j.salary_min || j.salary_max) ? 'USD' : null,
        salaryPeriod: (j.salary_min || j.salary_max) ? 'year' : null,
        postedAt: iso(j.date) || iso(j.epoch),
        descriptionText: null,
        _descriptionHtml: j.description || null,
    };
};

const fromRemotive = (j) => {
    if (!j || !j.title || !j.company_name) return null;
    const sal = parseSalaryText(j.salary);
    return {
        jobId: `remotive:${j.id}`,
        source: 'remotive',
        title: j.title,
        company: j.company_name,
        companyLogo: j.company_logo_url || j.company_logo || null,
        url: j.url,
        applyUrl: j.url,
        category: j.category || null,
        tags: j.tags || [],
        jobType: j.job_type || null,
        location: j.candidate_required_location || null,
        remoteScope: parseScope(j.candidate_required_location),
        salaryMin: sal.min,
        salaryMax: sal.max,
        salaryCurrency: sal.currency,
        salaryPeriod: sal.min != null ? sal.period : null,
        postedAt: iso(j.publication_date),
        descriptionText: null,
        _descriptionHtml: j.description || null,
    };
};

const fromHimalayas = (j) => {
    if (!j || !j.title || !j.companyName) return null;
    const restrictions = Array.isArray(j.locationRestrictions)
        ? j.locationRestrictions.map((r) => (typeof r === 'string' ? r : r.name)).filter(Boolean)
        : [];
    return {
        jobId: `himalayas:${j.guid || j.applicationLink || `${j.companyName}-${j.title}`}`,
        source: 'himalayas',
        title: j.title,
        company: j.companyName,
        companyLogo: j.companyLogo || null,
        url: j.applicationLink || 'https://himalayas.app/jobs',
        applyUrl: j.applicationLink || null,
        category: Array.isArray(j.categories) && j.categories.length ? j.categories[0] : null,
        tags: j.categories || [],
        jobType: j.employmentType || null,
        location: restrictions.length ? restrictions.join(', ') : 'Worldwide',
        remoteScope: restrictions.length ? 'restricted' : 'worldwide',
        salaryMin: j.minSalary ?? null,
        salaryMax: j.maxSalary ?? null,
        salaryCurrency: j.currency || null,
        salaryPeriod: (j.minSalary || j.maxSalary)
            ? (/hour/i.test(j.salaryPeriod || '') ? 'hour' : /month/i.test(j.salaryPeriod || '') ? 'month' : 'year')
            : null,
        postedAt: iso(j.pubDate),
        descriptionText: null,
        _descriptionHtml: j.description || j.excerpt || null,
    };
};

const fromJobicy = (j) => {
    if (!j || !j.jobTitle || !j.companyName) return null;
    return {
        jobId: `jobicy:${j.id}`,
        source: 'jobicy',
        title: j.jobTitle,
        company: j.companyName,
        companyLogo: j.companyLogo || null,
        url: j.url,
        applyUrl: j.url,
        category: Array.isArray(j.jobIndustry) ? j.jobIndustry[0] || null : (j.jobIndustry || null),
        tags: Array.isArray(j.jobIndustry) ? j.jobIndustry : [],
        jobType: Array.isArray(j.jobType) ? j.jobType[0] || null : (j.jobType || null),
        location: j.jobGeo || null,
        remoteScope: parseScope(j.jobGeo),
        salaryMin: j.annualSalaryMin ? Number(j.annualSalaryMin) || null : null,
        salaryMax: j.annualSalaryMax ? Number(j.annualSalaryMax) || null : null,
        salaryCurrency: j.salaryCurrency || null,
        salaryPeriod: (j.annualSalaryMin || j.annualSalaryMax) ? 'year' : null,
        postedAt: iso(j.pubDate),
        descriptionText: null,
        _descriptionHtml: j.jobDescription || j.jobExcerpt || null,
    };
};

const fromArbeitnow = (j) => {
    if (!j || !j.title || !j.company_name) return null;
    // Arbeitnow's feed mixes on-site and remote roles; this Actor is a
    // remote-jobs product, so only remote roles are delivered.
    const isRemote = j.remote === true || (j.job_types || []).some((t) => /remote/i.test(t));
    if (!isRemote) return null;
    return {
        jobId: `arbeitnow:${j.slug}`,
        source: 'arbeitnow',
        title: j.title,
        company: j.company_name,
        companyLogo: null,
        url: j.url,
        applyUrl: j.url,
        category: Array.isArray(j.tags) && j.tags.length ? j.tags[0] : null,
        tags: j.tags || [],
        jobType: Array.isArray(j.job_types) ? j.job_types[0] || null : null,
        location: j.location || null,
        remoteScope: parseScope(j.location) === 'worldwide' ? 'worldwide' : 'restricted',
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: null,
        salaryPeriod: null,
        postedAt: iso(j.created_at),
        descriptionText: null,
        _descriptionHtml: j.description || null,
    };
};

export const NORMALISERS = {
    remoteok: (body) => (Array.isArray(body) ? body : []).map(fromRemoteOk),
    remotive: (body) => (body.jobs || []).map(fromRemotive),
    himalayas: (body) => (body.jobs || []).map(fromHimalayas),
    jobicy: (body) => (body.jobs || []).map(fromJobicy),
    arbeitnow: (body) => (body.data || []).map(fromArbeitnow),
};

export const parseWwrRss = (xml) => {
    const $ = cheerio.load(xml, { xml: true });
    const rows = [];
    $('item').each((_, el) => {
        const item = $(el);
        const rawTitle = item.find('title').first().text().trim();
        const link = item.find('link').first().text().trim();
        if (!rawTitle || !link) return;
        // WWR titles look like "Company Name: Job Title".
        const sep = rawTitle.indexOf(': ');
        const company = sep > 0 ? rawTitle.slice(0, sep) : 'Unknown';
        const title = sep > 0 ? rawTitle.slice(sep + 2) : rawTitle;
        const region = item.find('region').first().text().trim();
        rows.push({
            jobId: `weworkremotely:${link}`,
            source: 'weworkremotely',
            title,
            company,
            companyLogo: null,
            url: link,
            applyUrl: link,
            category: item.find('category').first().text().trim() || null,
            tags: [],
            jobType: null,
            location: region || null,
            remoteScope: parseScope(region),
            salaryMin: null,
            salaryMax: null,
            salaryCurrency: null,
            salaryPeriod: null,
            postedAt: iso(item.find('pubDate').first().text().trim()),
            descriptionText: null,
            _descriptionHtml: item.find('description').first().text() || null,
        });
    });
    return rows;
};
