# Remote Jobs Aggregator — 6 Boards, Salaries & Eligibility

One run pulls the newest remote jobs from **six job boards** into a single clean dataset — deduplicated across boards, with **salary ranges normalised into numbers** and **applicant eligibility parsed** (worldwide vs region-restricted), so you can build a job board, an alert bot, or a salary dataset without writing six parsers.

## Sources (official public feeds only)

This Actor reads only the feeds the boards themselves publish for reuse — no HTML scraping of board websites, no login, no proxies:

| Board | Feed | Strong for |
|---|---|---|
| RemoteOK | Official JSON API | Tech & startup roles, tags, USD salaries |
| Remotive | Official JSON API | Curated roles, categories, required location |
| Himalayas | Official JSON API | Salary ranges, location restrictions |
| Jobicy | Official JSON API | Salary bands, job geo |
| Arbeitnow | Official JSON API | European / visa-friendly roles (remote only) |
| We Work Remotely | Official RSS | The largest remote-only board |

Every row keeps `url` pointing at the board's own listing page, as RemoteOK and Remotive require when their jobs are displayed.

## What you get per job

`jobId`, `title`, `company`, `companyLogo`, `sources` (every board the job appeared on), `url`, `applyUrl`, `allUrls`, `category`, `tags`, `jobType`, `location`, `remoteScope` (`worldwide` / `restricted` / `unknown`), `salaryMin`, `salaryMax`, `salaryCurrency`, `salaryPeriod`, `postedAt`, `descriptionText` (plain text), `isNew`.

## Filters (all free — you only pay for rows delivered)

- **Keywords** and **Categories/tags** — matched against title, company, tags.
- **Posted within (days)** — use 1–2 for daily alert runs.
- **Minimum salary (USD/year)** — salaries are compared on an approximate yearly-USD basis; the row still stores the board's original currency.
- **Worldwide-eligible jobs only** — drops region-restricted listings.
- **Max jobs to deliver** — a hard cap on billed rows.

## Monitor mode (alerts)

Turn on **Only new jobs since last run** and schedule the Actor (e.g. daily). Delivered job IDs are remembered in a named key-value store in *your* account; repeat jobs are skipped **and not charged**. Each row is flagged `isNew`.

## Pricing

**Pay per event: $0.003 per deduplicated job delivered ($3.00 per 1,000 jobs)** — no run-start fee. Filtering, cross-board deduplication, monitor-mode skips and failed boards are free. A typical full run (all six boards, last 30 days) delivers a few hundred unique jobs and costs roughly $1–2.

## Example input

```json
{
  "sources": ["remoteok", "remotive", "himalayas", "jobicy", "arbeitnow", "weworkremotely"],
  "keywords": ["python"],
  "postedWithinDays": 7,
  "minSalaryUsd": 60000,
  "maxItems": 200
}
```

## Example output row

```json
{
  "jobId": "remotive:2001",
  "title": "Senior Python Developer",
  "company": "Acme Cloud",
  "sources": ["remotive", "remoteok"],
  "url": "https://remotive.com/remote-jobs/software-development/senior-python-developer-2001",
  "category": "Software Development",
  "tags": ["python", "django"],
  "location": "Worldwide",
  "remoteScope": "worldwide",
  "salaryMin": 90000,
  "salaryMax": 130000,
  "salaryCurrency": "USD",
  "salaryPeriod": "year",
  "postedAt": "2026-12-03T09:30:00.000Z",
  "isNew": true
}
```

## Notes & limits

- Each run reads each board's *latest* feed (boards publish a rolling window, roughly the last days–weeks); it is not a full historical archive.
- Salary parsing of free-text ranges (Remotive) is best-effort; unparseable salaries stay `null` rather than guessed.
- Eligibility (`remoteScope`) is parsed from the location text each board publishes; `unknown` means the listing named no location.
- Data belongs to the boards and the hiring companies; respect their terms if you republish listings (attribution + link back are required by RemoteOK/Remotive).

## Local development

```bash
npm install
npm run test:local        # live small run (2 boards, 10 jobs) -> test/sample-output.{json,csv}
node test/fixture-test.mjs  # offline normalisation tests
```
