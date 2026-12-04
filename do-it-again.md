# Do it again: hoodwink-intake

Local only. No deploy, no analytics, no third-party scripts.

## Install
bun install

## Build
bun run build        (creates dist/)

## Run
bun run start        (serves dist on http://localhost:3000)
PORT=3111 DATA_DIR=data bun run start   (optional overrides: PORT, DATA_DIR, STATIC_DIR)
Book-a-call link: set VITE_CALL_URL before bun run build. If unset, a visible placeholder shows.
Pack: ?pack=restaurant or ?pack=contractor in the URL. Build default: set VITE_PACK before bun run build (default restaurant). Unknown values fall back to the default.
See PACKS.md for the reuse measurement.

## Test
bun test
bun x tsc --noEmit

## Data
data/events.jsonl        funnel events (started, completed, rule_*, email_given, call_clicked), each with pack id
data/submissions.jsonl   consented email submissions with pack id, profile and rules
data/ is gitignored. Own sessions: open the page with ?own=1 or set localStorage own=1; no events are sent.

## Site onboarding (scan)
Open ?pack=site. The scan runs on the server: POST /scan with the url in a JSON body (content-type application/json).
Limits: 11 pages, 1 MiB per page, 3 redirects, 8 s per request, 20 s total, http and https on ports 80 and 443, 10 scans per minute per client, 4 scans at once, 60 per minute overall.
Env: SCAN_ALLOW_LOOPBACK=1 allows loopback targets (dogfood only, never a request setting); ALLOWED_HOSTS=name1,name2:port adds Host values (the server answers only to localhost, 127.0.0.1, [::1] with its port otherwise); TRUST_PROXY=1 reads the client from the last X-Forwarded-For entry (only behind your own proxy).
Dogfood a local site:
  bun run build
  bun run C:/path/to/a/static-server.ts <folder> 4555     (any static server on 127.0.0.1:4555, for example Bun.serve over a folder)
  SCAN_ALLOW_LOOPBACK=1 PORT=3111 bun run start
  curl -X POST http://localhost:3111/scan -H "content-type: application/json" -d '{"url":"http://127.0.0.1:4555/"}'
  open http://localhost:3111/?pack=site and scan http://127.0.0.1:4555/
Tablet: idle 120 s resets everything; the Next customer button clears answers, findings, and stored data.
bun test, bun x tsc --noEmit, bun run build must all pass.

## Contact for deletion requests, and deleting a person's data by hand
Build with VITE_CONTACT_EMAIL=name@example.com. Until it is set the Exit screen shows a PLACEHOLDER and the Send button is off, because the consent wording promises deletion by writing to that address.
Each submission stores consentVersion (src/copy.ts CONSENT_VERSION); the wording for a version is in git history for src/copy.ts.
To delete a person: stop the server, open data/submissions.jsonl, remove every line whose email matches, then remove the lines in data/events.jsonl whose session matches the session value of those submissions, and start the server again. Each data file stops accepting rows at 10 MiB (507); archive or trim it then. Keep a note of the request date. The duplicate list is rebuilt from the file at start.
Other env: ALLOWED_HOSTS, TRUST_PROXY, SCAN_ALLOW_LOOPBACK (see Site onboarding above). Limits: 120 events and 10 submissions a minute per client.

## Deploy (hr.tranzium.com)
Files and steps are in deploy/ (README.md there; the one-time server setup is in the site repository deploy/README.md).
Build for a sub path: VITE_BASE=/interview/ bun run build (release.sh sets it). Default base is /.
Dry run: VITE_CONTACT_EMAIL=hello@tranzium.com sh deploy/release.sh HOST /opt/hoodwink-intake   (add --go to transmit, --rollback to go back)

## Local staging (branch feature/staging)
The staging harness lives in the hoodwink-site worktree (../hoodwink-site-staging, stage/). It builds this app with VITE_BASE=/interview/ and VITE_CONTACT_EMAIL, runs `bun --no-install serve.ts` on a free loopback port with the production environment (ALLOWED_HOSTS, TRUST_PROXY=1, SCAN_ALLOW_LOOPBACK absent, DATA_DIR in stage/.run/data), and puts a proxy that follows deploy/nginx/*.conf in front.
cd ../hoodwink-site-staging && bun run stage          (start, Ctrl-C stops)
cd ../hoodwink-site-staging && bun run stage:verify   (start, run stage/check.ts, stop; exit 1 on any failure)
Checks here before a release: bun test, bun x tsc --noEmit, bun audit (needs the network; run it on release day from your machine).
Go-live runbook: ../hoodwink-site-staging/deploy/PRODUCTION-RUNBOOK.md.
