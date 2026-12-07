# Do it again: sessiondoctor-intake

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

## Deploy (sessiondoctor.com)
Files and steps are in deploy/ (README.md there; the one-time server setup is in the site repository deploy/README.md).
Build for a sub path: VITE_BASE=/interview/ bun run build (release.sh sets it). Default base is /.
Dry run: VITE_CONTACT_EMAIL=hello@tranzium.com sh deploy/release.sh HOST /opt/sessiondoctor-intake   (add --go to transmit, --rollback to go back)

## Local staging (branch feature/staging)
The staging harness lives in the website repo (local folder ../sessiondoctor-website, stage/). It builds this app with VITE_BASE=/interview/ and VITE_CONTACT_EMAIL, runs `bun --no-install serve.ts` on a free loopback port with the production environment (ALLOWED_HOSTS, TRUST_PROXY=1, SCAN_ALLOW_LOOPBACK absent, DATA_DIR in stage/.run/data), and puts a proxy that follows deploy/nginx/*.conf in front.
cd ../sessiondoctor-website && bun run stage          (start, Ctrl-C stops)
cd ../sessiondoctor-website && bun run stage:verify   (start, run stage/check.ts, stop; exit 1 on any failure)
Checks here before a release: bun test, bun x tsc --noEmit, bun audit (needs the network; run it on release day from your machine).
Go-live runbook: ../sessiondoctor-website/deploy/PRODUCTION-RUNBOOK.md.

## Rename to SessionDoctor (branch feature/rename-sessiondoctor)
Product name: SessionDoctor, company Tranzium Inc. Website host sessiondoctor.com (interview at /interview/), future hosted API host mcp.sessiondoctor.com. Name lives in src/copy.ts PRODUCT_NAME; EARLY_ACCESS (first line of every export), consentText, and the page title use it.
Ops names: package sessiondoctor-intake, system user and group sessiondoctor-intake, /opt/sessiondoctor-intake, /var/lib/sessiondoctor-intake, /etc/sessiondoctor-intake, sessiondoctor-intake.service, nft table sessiondoctor_intake_egress, iptables chain SD_INTAKE_OUT. The service file was renamed with git mv.
The git remote is git@github.com:sessiondoctor/intake.git (GitHub org sessiondoctor, repos doctor, intake, website). No old name survives.
Scanner user agent is now SessionDoctorSiteScan/0.1 (sites that allow or block the previous token in robots.txt are not matched any more).
Consent version is now 2026-12-04-v4. The wording changed only by the product name. The consent wording needs owner approval.
Effect on stored data: submissions.jsonl lines keep their old consentVersion value (history, never rewritten). A browser that loaded the old page and submits sends the old version; the server answers 400 "the consent wording has changed; reload the page and agree again" and stores nothing. After reload the new version is sent. No migration needed.
Storage keys (intake-v1, intake-v1-<pack>, own) and event names carry no old name, so they are unchanged and drafts survive. events.jsonl and submissions.jsonl are unchanged.
On an existing server: create user/group sessiondoctor-intake, move the old /var/lib directory to /var/lib/sessiondoctor-intake with chown, copy the old /etc directory to /etc/sessiondoctor-intake, install deploy/sessiondoctor-intake.service, reload the nft table (rename), systemctl daemon-reload, enable the new unit, remove the old one.
Local folders are flat siblings under D:/projects: sessiondoctor-doctor, sessiondoctor-intake (this repo), sessiondoctor-website, sessiondoctor-api (control plane). In printed clone instructions the directory is the repo name (cd doctor, cd intake).
Test src/name.test.ts builds the UI into a temp folder (NODE_ENV=production) and asserts no "hoodwink" in any case in the bundle and in the exports. Test src/oldnames.test.ts fails when a retired product name or a stale repo or folder name appears in any tracked file (bun.lock and PEM fixtures skipped).


Rename run (SessionDoctor): bun test twice in the worktree, 292 pass 0 fail both times (35 s, 20 s); bun x tsc --noEmit clean. No flaky failure seen.

Control plane handoff (SessionDoctor):
- Off unless both SESSIONDOCTOR_API_URL and SESSIONDOCTOR_SERVICE_KEY_FILE are set (see .env.example). A missing or unreadable key file turns it off with one log line.
- Service key: in the sessiondoctor-api repo run `bun scripts/add-service-key.ts --name intake --keys .keys --apply`; point SESSIONDOCTOR_SERVICE_KEY_FILE at `.keys/intake-service.json`. The key is never printed or logged.
- /submit writes the row to data/submissions.jsonl, then (after answering) calls POST /v1/onboard. The visitor always sees received. Submission id = `sub_` plus a hash of session and email; the owner name is the optional "Your name" field, else the email local part; the business name is the profile name; no operator.
- Outcomes append to data/onboarded.jsonl: done, skipped (no profile name or an unknown pack), failed (the API refused: 400 or 409, with its code). A transient failure (API down, 401, timeout) records nothing, so the row stays pending.
- Retry: `bun run onboard-pending -- --data data` counts pending rows (dry run, ids only). Add `--apply` to send them. `--api-url` and `--key-file` override the env.
- Tests start the real sibling control plane (test-support/api.ts). Set SESSIONDOCTOR_API_DIR if the API repo is not a sibling folder.
- Consent: the stored wording covers contact about the waitlist. It does not yet say an account is created and a sign-in link emailed. The wording and CONSENT_VERSION are the owner's decision before the handoff is switched on.
