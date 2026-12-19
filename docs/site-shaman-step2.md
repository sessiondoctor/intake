# Site Shaman step 2: fetch, cache, limits, route (do it again)

Branch `site-shaman`, worktree `../sessiondoctor-intake-wt-shaman`. Plan: `crm/docs/superpowers/plans/plan-site-shaman.md`. Step 1: `docs/site-shaman-step1.md`.

## What was built
- `src/shaman/site.ts` `normalizeSite(raw, allowLoopback)`: host only, lowercase, no path, no port, no address literal, no name without a dot; the safety layer (`checkUrl`, pinned lookup) still decides on private addresses.
- `src/shaman/fetch.ts` `runAudit(site, takenAt, opts)`: home page first (an error here is an error, not a report), then robots.txt, sitemap.xml, llms.txt, /.well-known/ard.json, /.well-known/mcp/server-card.json, /.well-known/mcp.json in parallel, then `auditSite`. Same fetch engine, limits, one 20 s budget and agent string (`SessionDoctorSiteScan/0.1`) as a scan. A file that fails is could-not-check.
- `src/shaman/limits.ts` pure window math (`checkLimits(times, now)`): 1 fresh run per 3 hours, 7 per 7 days, per site, rolling; `cacheMsFrom`.
- `src/shaman/store.ts` file helpers and the pure retention (`isFresh`, `retain`), 30 days.
- `src/shaman/service.ts` cache, single flight, limits, requests record, purge. A cache hit or a shared run uses no limit and no scan slot.
- `server.ts` `POST /audit`; `src/scan/index.ts` exports `budgetOf`, `fetchChecked`, `isHtml`, `explain` (no behaviour change).
- `src/audit`: fourth status `optional` for ard-file, ard-pointer, mcp-card (a missing file is optional, never fail).
- `test-support/site.ts` a real local web site for tests.

## Route
`POST /audit`, JSON `{url, email, consent}`. `url` is a site name or address; only the host is used. `consent` must be `true`, `email` must be valid, else 400.
- 200 `{report, cached, ageSeconds, nextAllowedAt?}`. `nextAllowedAt` (ISO) is when a fresh run is next allowed.
- 429 `{error, nextAllowedAt}` over a site limit (plus `retry-after`), or the per-client limit.
- 422 site could not be reached or is not a public site. 503 scanner busy. 507 data file full.
- Same guards as /scan: Host and Origin, JSON only, 20 KB body, body deadline, client limiter (10 per minute), global cap (60 per minute), concurrency cap 4 shared with /scan, slot released in finally.

## Data folder (DATA_DIR), JSON lines, mode 0600
- `audit-reports.jsonl`: `{site, at, report}` one line per fresh run. Public data only. Cache and limits are read from it at start, so both survive a restart.
- `audit-requests.jsonl`: `{email, consent: true, site, at}` one line per request answered with a report. The only file with an email. Never mixed into the reports.
- Both stop accepting rows at 10 MiB (507), like the other data files.
- Retention: rows older than 30 days are removed at server start and once a day (rewrite beside, then rename).

## Settings
- `AUDIT_CACHE_SECONDS` default 900, capped under 3 hours. `0` turns the cache off.
- Test only: `SCAN_ALLOW_LOOPBACK=1` (as for scans), `startServer` options `now`, `auditCacheMs`, `auditPurgeMs`, `auditScan`.
- nginx needs an exact location for `/interview/audit` (and the shaman page path) with a read timeout above 20 s, like `/interview/scan`. Not done here.

## Run tests
- `bun test src/shaman src/audit server.audit.test.ts`
- `bun test src/audit --coverage` (src/audit stays at 100 percent)
- whole suite: `bun test` (14 failures need Postgres via TEST_DATABASE_URL; not from this change)
