# Site Shaman step 2: fetch, cache, limits, route (do it again)

The route and the files with an email changed later: see "Site Shaman funnel" in do-it-again.md.

Branch `site-shaman`, worktree `../sessiondoctor-intake-wt-shaman`. Plan: `crm/docs/superpowers/plans/plan-site-shaman.md`. Step 1: `docs/site-shaman-step1.md`.

## What was built
- `src/shaman/site.ts` `normalizeSite(raw, allowLoopback)`: host only, lowercase, one leading `www.` dropped, no path, no port, no address literal, no name without a dot; the safety layer (`checkUrl`, pinned lookup) still decides on private addresses.
- `src/shaman/fetch.ts` `runAudit(site, takenAt, opts)`: home page first (an error here is an error, not a report), then robots.txt, sitemap.xml, llms.txt, /.well-known/ard.json, /.well-known/mcp/server-card.json, /.well-known/mcp.json in parallel, then `auditSite`. Same fetch engine, limits and one 20 s budget as a scan. A file that fails is could-not-check. See Follow-up below for the agent, robots.txt and www.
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
- 422 site could not be reached, is not a public site, or its robots.txt asks Site Shaman not to audit it. 503 scanner busy. 507 data file full.
- Same guards as /scan: Host and Origin, JSON only, 20 KB body, body deadline, client limiter (10 per minute), global cap (60 per minute), concurrency cap 4 shared with /scan, slot released in finally.

## Data folder (DATA_DIR), JSON lines, mode 0600
- `audit-reports.jsonl`: `{site, at, report}` one line per fresh run. Public data only. Cache and limits are read from it at start, so both survive a restart.
- `audit-requests.jsonl`: `{email, consent: true, site, at}` one line per request answered with a report. The only file with an email. Never mixed into the reports.
- `audit-limit-hits.jsonl`: `{email, consent: true, site, at, outcome: "limit-hit", limit: "3h"|"7d"}` one line per request refused by a per-site limit (429), written only after email and consent passed. Demand signal for a possible larger tier; kept apart from the requests file, which stays "answered with a report". Not written for the per-client limiter (that is not a site limit), a cache hit or a shared run.
- All three stop accepting rows at 10 MiB (507), like the other data files.
- Retention: rows older than 30 days (all three files) are removed at server start and once a day (rewrite beside, then rename).

## Settings
- `AUDIT_CACHE_SECONDS` default 900, capped under 3 hours. `0` turns the cache off.
- Test only: `SCAN_ALLOW_LOOPBACK=1` (as for scans), `startServer` options `now`, `auditCacheMs`, `auditPurgeMs`, `auditScan`.
- nginx needs an exact location for `/interview/audit` (and the shaman page path) with a read timeout above 20 s, like `/interview/scan`. Not done here.

## Follow-up
### Agent and robots.txt
- Audit fetches send `SessionDoctorSiteShaman/0.1 (+https://sessiondoctor.com/shaman/)` (`SHAMAN_AGENT` in `src/shaman/fetch.ts`). The scanner keeps `SessionDoctorSiteScan/0.1`. `Budget.agent` (optional) carries the string; absent means the scanner agent.
- `parseRobots` already reads the token before the slash, so robots.txt is evaluated for `SessionDoctorSiteShaman` and falls back to the `*` group; a group for `SessionDoctorSiteScan` does not apply to Site Shaman and the reverse. `src/scan/robots.ts` is unchanged.
- robots.txt is fetched first. If it closes `/` to Site Shaman, nothing else is fetched and the answer is 422 "This site's robots.txt asks Site Shaman not to audit it, so nothing was read beyond robots.txt." Not cached, not counted against the limits. A file path closed to Site Shaman is not fetched and shows as could-not-check. A missing, 4xx/5xx or unreadable robots.txt asks for nothing.
### www
- `www.example.com` and `example.com` are one site for cache, limits and reports: the key drops one leading `www.`, and only when a name with a dot remains (`www.com` stays, `www.www.example.com` becomes `www.example.com`). `Site.alternate` is the www origin, absent for address literals and names that already start with www.
- The plain name is fetched first. If it does not resolve, cannot be reached, or answers 400 or above, the www name is tried once. If the plain name is closed by robots.txt there is no fallback. If both answer badly, a page that answered is reported before an error. The report carries `fetchedAs`, the host name the pages were read from.
- Old rows stored under a www key before this change are not merged; they age out in 30 days.
### Demand signal
- `bun run shaman:demand [--data <dir>] [--days <n>]` reads `audit-limit-hits.jsonl` in DATA_DIR (default `data`) and prints, per site, the limit hits and distinct emails in the last n days (default 30). Counts only, no email is printed, nothing is written. Pure part: `summarizeDemand`, `renderDemand` in `src/shaman/demand.ts`.
### nginx: www to non-www (not in this repo)
The nginx files for sessiondoctor.com live in the site repository (`deploy/nginx/`, for example `sd-proxy.conf`), not here. Add a block like this there, copying the `ssl_certificate` and `ssl_certificate_key` lines from the existing sessiondoctor.com server block (the certificate must name www.sessiondoctor.com too, and DNS for www must point at the server):
```
server {
	listen 80;
	listen [::]:80;
	server_name www.sessiondoctor.com;
	return 301 https://sessiondoctor.com$request_uri;
}
server {
	listen 443 ssl;
	listen [::]:443 ssl;
	server_name www.sessiondoctor.com;
	ssl_certificate     <same as the sessiondoctor.com block>;
	ssl_certificate_key <same as the sessiondoctor.com block>;
	return 301 https://sessiondoctor.com$request_uri;
}
```
Check the existing listen lines (http2, ipv6) and match them. Not applied anywhere.

## Run tests
- `bun test src/shaman src/scan src/audit server.audit.test.ts server.test.ts`
- `bun test src/audit --coverage` (src/audit stays at 100 percent)
- whole suite: `bun test` (14 failures need Postgres via TEST_DATABASE_URL; not from this change)
