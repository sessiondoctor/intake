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
Dry run: VITE_CONTACT_EMAIL=hello@sessiondoctor.com sh deploy/release.sh HOST /opt/sessiondoctor-intake   (add --go to transmit, --rollback to go back)

## Local staging (branch feature/staging)
The staging harness lives in the SessionDoctor website repository (stage/ folder). It builds this app with VITE_BASE=/interview/ and VITE_CONTACT_EMAIL, runs `bun --no-install serve.ts` on a free loopback port with the production environment (ALLOWED_HOSTS, TRUST_PROXY=1, SCAN_ALLOW_LOOPBACK absent, DATA_DIR in stage/.run/data), and puts a proxy that follows deploy/nginx/*.conf in front.
In the website repository: bun run stage          (start, Ctrl-C stops)
In the website repository: bun run stage:verify   (start, run stage/check.ts, stop; exit 1 on any failure)
Checks here before a release: bun test, bun x tsc --noEmit, bun audit (needs the network; run it on release day from your machine).
Go-live runbook: deploy/PRODUCTION-RUNBOOK.md in the website repository.

## Rename to SessionDoctor (branch feature/rename-sessiondoctor)
Product name: SessionDoctor, a service by Devan Penner-Woelk. Website host sessiondoctor.com (interview at /interview/), future hosted API host mcp.sessiondoctor.com. Name lives in src/copy.ts PRODUCT_NAME; EARLY_ACCESS (first line of every export), consentText, and the page title use it.
Ops names: package sessiondoctor-intake, system user and group sessiondoctor-intake, /opt/sessiondoctor-intake, /var/lib/sessiondoctor-intake, /etc/sessiondoctor-intake, sessiondoctor-intake.service, nft table sessiondoctor_intake_egress, iptables chain SD_INTAKE_OUT. The service file was renamed with git mv.
The git remote is git@github.com:sessiondoctor/intake.git (GitHub org sessiondoctor, repos doctor, intake, website). No old name survives.
Scanner user agent is now SessionDoctorSiteScan/0.1 (sites that allow or block the previous token in robots.txt are not matched any more).
Consent version is now 2026-12-04-v4. The wording changed only by the product name. The consent wording needs owner approval.
Effect on stored data: submissions.jsonl lines keep their old consentVersion value (history, never rewritten). A browser that loaded the old page and submits sends the old version; the server answers 400 "the consent wording has changed; reload the page and agree again" and stores nothing. After reload the new version is sent. No migration needed.
Storage keys (intake-v1, intake-v1-<pack>, own) and event names carry no old name, so they are unchanged and drafts survive. events.jsonl and submissions.jsonl are unchanged.
On an existing server: create user/group sessiondoctor-intake, move the old /var/lib directory to /var/lib/sessiondoctor-intake with chown, copy the old /etc directory to /etc/sessiondoctor-intake, install deploy/sessiondoctor-intake.service, reload the nft table (rename), systemctl daemon-reload, enable the new unit, remove the old one.
The SessionDoctor repositories are doctor, intake (this repo), website, and api (control plane). In printed clone instructions the directory is the repo name (cd doctor, cd intake).
Test src/name.test.ts builds the UI into a temp folder (NODE_ENV=production) and asserts no "hoodwink" in any case in the bundle and in the exports. Test src/oldnames.test.ts fails when a retired product name or a stale repo or folder name appears in any tracked file (bun.lock and PEM fixtures skipped).


Rename run (SessionDoctor): bun test twice in the worktree, 292 pass 0 fail both times (35 s, 20 s); bun x tsc --noEmit clean. No flaky failure seen.

Control plane handoff (SessionDoctor):
- Off unless both SESSIONDOCTOR_API_URL and SESSIONDOCTOR_SERVICE_KEY_FILE are set (see .env.example). A missing or unreadable key file turns it off with one log line.
- Service key: in the sessiondoctor-api repo run `bun scripts/add-service-key.ts --name intake --keys .keys --apply`; point SESSIONDOCTOR_SERVICE_KEY_FILE at `.keys/intake-service.json`. The key is never printed or logged.
- /submit writes the row to data/submissions.jsonl, then (after answering) calls POST /v1/onboard. The visitor always sees received. Submission id = `sub_` plus a hash of session and email; the owner name is the optional "Your name" field, else the email local part; the business name is the profile name; no operator.
- Outcomes append to data/onboarded.jsonl: done, skipped (no profile name or an unknown pack), failed (the API refused: 400 or 409, with its code). A transient failure (API down, 401, timeout) records nothing, so the row stays pending.
- Retry: `bun run onboard-pending -- --data data` counts pending rows (dry run, ids only). Add `--apply` to send them. `--api-url` and `--key-file` override the env.
- Tests start the real control plane (test-support/api.ts). Set SESSIONDOCTOR_API_DIR to the folder of the control plane checkout.
- Consent: the stored wording covers contact about the waitlist. It does not yet say an account is created and a sign-in link emailed. The wording and CONSENT_VERSION are the owner's decision before the handoff is switched on.

Skip and conditional questions (branch feature/skip-and-conditional):
- Logic: src/logic/visibility.ts (showIf, skip state, navigation, progress), src/logic/saved.ts (storage shape, old shape loads), src/packs/compile.ts (compileFor, profileFor, skippedFor used by the page), src/packs/rulemap.ts (rule ids each question feeds).
- To gate another question: add showIf to it in its pack and add it to GATES in src/packs/conditions.test.ts. To add a question that feeds a rule: add it to src/packs/rulemap.ts; src/packs/rulemap.test.ts fails until you do.
- Control plane: an omitted rule is simply not sent; sessiondoctor-api mapRules only maps the rules it receives, so nothing is re-added.
- Verify: bun test (14 known failures need Postgres or a control plane), bun run build. Not run in a browser.


Doctor gap review, interview side (branch feature/doctor-gaps):
- Link shape from the doctor: /interview/?pack=<id>&gaps=<id,id>. Ten gap ids, listed in src/packs/gapmap.ts (GAP_IDS, GAP_LABELS, GAPS_OF).
- src/logic/gaps.ts: parseGaps (pure; unknown ids, repeats and junk dropped, ten at most), orderForGaps (gap questions first, nothing removed or changed), missingGaps and missingLine (plain line when a pack has no question for a gap), step translation helpers, packHref, GAP_BANNER (owner-approved copy, exact).
- src/components/GapBanner.tsx: banner above the questions, rendered by App.tsx. Not dismissible: one short line, theme colours (var(--ink), var(--card), var(--accent)), wraps on small screens.
- Nothing stored or sent: the gaps are read from the address once, kept in memory, and used only to order questions and to build the pack picker links. Saved progress stays {answers, step, skipped}; the step is saved in the pack's own order (translated back from the shown order), so a reload without the link resumes at the same question. src/logic/gaps.test.ts fails if any other source file mentions gaps.
- No pack param (and no VITE_PACK): the gaps are not applied; the pack picker links on the landing page carry the known gap ids (?pack=x&gaps=...), so they apply after the pick.
- To cover a gap with another question: add its id to GAPS_OF for that pack. Conditional questions (showIf) are left out on purpose; src/packs/gapmap.test.ts checks the table against the real packs.
- Gaps with no question yet: rule_changes (every pack), undo (every pack), records (all but software), handoff (all but software), escalation, voice_brand, legal_text in several packs; see the table in the merge notes.
- Verify: bun test (14 known failures need Postgres or a control plane), bun run build. Not run in a browser.

Shared interview questions (branch feature/shared-questions):
- One block, src/packs/shared.ts: SHARED_QUESTIONS (undo, rule_changes, rule_changes_name, records, handoff, handoff_contact; section "control", heading "How you stay in control"), withShared (places the block before the first scenario of a pack), sharedRules (the one compile function every pack calls), detail (owner text: markup characters and quotes removed, whitespace flattened, 200 characters).
- Each pack renames its own array to OWN_QUESTIONS, sets QUESTIONS = withShared(OWN_QUESTIONS) and calls ...sharedRules(a) in compileRules. A pack never rewords the block.
- Rule ids: undo_first, rules_locked, keep_record, handoff_plan. All are humanRule (carry the not enforced note). The control plane needs no change: an id with no builder becomes a human rule with its text.
- src/packs/rulemap.ts and src/packs/gapmap.ts add the shared rows to every pack (SHARED_RULES_OF, SHARED_GAPS_OF). The two detail questions feed no rule: skipping one drops the detail, not the rule.
- To add a gap area: add the question to SHARED_QUESTIONS, a rule to sharedRules, a row in both shared tables.
- src/packs/gapstep.test.ts: every doctor gap id needs a mapped question in every pack, unless the one EXCEPTIONS table lists that pack with a reason. A stale exception also fails.
- Verify: bun test (14 known failures need Postgres or a control plane), bun run build. Not run in a browser.

Dark-mode pack links (branch fix/dark-pack-links):
- Cause: src/index.css had no rule for a, so the pack picker links on the landing page used browser default blue (#0000EE) and visited purple (#551A8B): 1.66:1 and 1.42:1 on the dark card (#1E242E).
- Fix: a, a:visited use var(--accent) underlined; a:hover uses var(--ink) with a thicker underline. Accent on card is 5.72:1 light, 7.45:1 dark. Test in src/theme.test.tsx (links). Not run in a browser.

Gap content pass (branch feature/gap-content-pass):
- One file, src/packs/gapcontent.ts: five question definitions with their pure rule functions. escalation (unsure, unsure_name, rule unsure_ask), voice (voice, voice_avoid, rule voice_style), claims (terms, rule terms_wording, per-pack TERMS topic), customer data (never_user_data, rule user_data), site spending (site_spend, site_spend_amount, rule site_spend). All are human rules, skippable, never conditional. Owner text goes through detail() and is quoted with a data sentence.
- Placement: beforeId and afterId (pure) put voice and terms before never_text, user data after never_customer_message (software), site spending after price_pct (site). Escalation joins the control block after handoff: withShared(own, ESCALATION_QUESTIONS).
- Packs: escalation in restaurant, contractor, agency, shop, property, appointments; voice in restaurant, contractor, shop, bookkeeping, property, appointments; terms in software, agency, shop, bookkeeping, appointments; user data in software; site spending in site.
- Tables: src/packs/rulemap.ts (CONTENT_RULES_OF, CONTENT_PACKS, DETAILS_OF) and src/packs/gapmap.ts (CONTENT_GAPS). voice_avoid shapes voice_style without owning it (skipping the words keeps the tone rule).
- src/packs/gapstep.test.ts: the exceptions table is empty. A new gap id fails the test until every pack has a question.
- To add a pack to a question: add the pack to its row in rulemap.ts and gapmap.ts, and place the question in the pack file; src/packs/gapcontent.test.tsx PLACEMENT fails until the tests agree.
- src/packs/wording.test.ts pins the claims question (terms) as approved wording its two guards would flag.
- Verify: bun test (14 known failures need Postgres or a control plane), bun run build. Not run in a browser.

## Claims question reworded

The claims question no longer asks "without checking": the prompt is "Before your agent publishes or sends TOPIC, what should it do?" with choices ask me first, reuse approved wording, go ahead without asking. One rule sentence template for all packs. The wording guard exemption is gone, so a backwards yes or no now fails the test.

## Shaman: merge main and business type (branch site-shaman)
- Merge: git merge main in the worktree (clean). Suite: SESSIONDOCTOR_API_DIR=D:/projects/sessiondoctor-api bun test gives 781 pass, 14 known failures (Postgres or control plane) before the fix, 790 pass after.
- Business type: Status gains not-applicable (src/audit/types.ts). siteKind in src/audit/page.ts reads structured data only: a software type (SoftwareApplication, WebApplication, MobileApplication, SoftwareSourceCode) and no business place type other than Organization gives software; everything else stays unclear. For software, fact-hours, fact-phone and fact-address that are MISSING report not-applicable with a plain sentence (COPY, src/audit/copy.ts); a fact that is present still passes with evidence. Shell pages stay could-not-check. notApplicable in src/audit/finding.ts refuses ids with no sentence.
- Fixtures: src/audit/fixtures/software.html, shop.html, restaurant.html, consultant.html. Tests: describe "kind of site" in src/audit/index.test.ts. bun test src/audit --coverage keeps 100 percent on the src/audit files.
- bun run lint has 12 errors that exist without this change (src/shaman/fetch.test.ts and others); none in src/audit.

Business picker and workspace wording (branch feature/business-picker):
- No valid ?pack=, no VITE_PACK default, no ?kiosk=1: the page shows src/components/Picker.tsx (heading, nine links, Not sure) instead of the restaurant landing page. Decision is the pure needsPicker/pickerFor in src/packs/picker.ts. selectPack is unchanged (still falls back to restaurant for kiosk and tests).
- Labels and the Not sure note live in PICKER_CHOICES (src/packs/picker.ts); a test checks every pack id appears once. Each choice is a plain link built by packHref, so the doctor gap ids ride along in memory only.
- The doctor banner shows on the picker when the link had gap ids. Landing lost its pack list; it shows "Not your kind of business? Choose again" only when chooseAgainHref returns a link (no kiosk, no build default).
- Exit screen: WORKSPACE_EXPLAINER paragraph under "Create your workspace (optional)". Consent text and version untouched.
- Tests changed: render.test.tsx and gapbanner.test.tsx (landing pack list gone), gaps.test.ts (allowed files list gains Picker.tsx, picker.ts). New: src/components/picker.test.tsx.
- Verify: bun test (14 known failures need Postgres or a control plane), bun run build. Not run in a browser.
## Printable rulebook (branch feature/printable-rulebook)

- Button "Print or save as PDF" on the rules review screen and on the Exit screen (after the Markdown download). It calls window.print(); no library, no request, no event.
- src/logic/rulebook.ts: pure groups (confirmed, adjusted, not reviewed yet; discarded left out), formatDate (browser clock), cleanPreparedFor, the exact closing and footer text.
- src/components/Rulebook.tsx: Rulebook (pure view, hidden on screen) and PrintControl (button, optional Prepared for field in component state only: never stored, sent, saved or in the handoff).
- src/index.css: .rulebook is display none on screen; @media print hides everything else in the page and the card, forces black on white (so dark mode prints light), 11.5pt, break-inside avoid on rules and the closing box.
- src/theme.test.tsx: #fff and #000 allowed, and only inside the print block.
- Spec: sessiondoctor-website docs/superpowers/specs/2026-12-22-printable-rulebook-design.md.
- Verify: bun test (14 known failures need Postgres or a control plane), bun run build. Not run in a browser: check Chrome print preview (margins, page breaks, rule near a page edge, dark mode).

## Site Shaman funnel (branch feature/shaman-funnel)

Spec and plan: sessiondoctor-website docs/superpowers/specs/2026-12-23-shaman-funnel-design.md, docs/plan-shaman-funnel.md.
- Route: POST /audit `{url}` answers the first result: `{report, counts, hidden, checks, cached, ageSeconds, nextAllowedAt?}`. report.findings holds one failed item for each group and all that passed, could not be checked or does not apply; hidden counts the other failed and the optional items. A site limit is 429 with `{error, nextAllowedAt, site, checks}`.
- POST /audit `{url, email, want: "full"}` emails the full report and answers `{sent}`. It uses the latest report when that is under a day old or no new check is allowed. sent is also true when a mail limit or a stop held the mail back; it is false when mail is off, failing or at the daily total.
- src/shaman/advice.ts: order, effort, instruction for each item. first.ts: the cut. email.ts: the texts and the price (also in site.config.ts of the website: change both). funnel.ts: limits, claims, follow-up. stops.ts: stop list. src/mail.ts: Resend, files or off.
- Data files: audit-requests.jsonl (full report requests with the consent wording version, 30 days), audit-mail.jsonl (each email, claimed before it is sent, 30 days), audit-stop-codes.jsonl (code and address hash, 90 days), audit-stopped.jsonl (address hash, kept). Limit hits no longer hold an email.
- Delete a person: stop the server, remove their lines from audit-requests.jsonl and audit-mail.jsonl, start it. Leave audit-stopped.jsonl.
- Someone who stopped and wants mail again: remove the line with their hash (sha256 of the lowercase address) from audit-stopped.jsonl and their code from the unsubscribe list, then restart.
- Weekly counts: `bun run shaman:week [--data <dir>] [--days <n>]`.
- Dry run on this PC: set SCAN_ALLOW_LOOPBACK=1, MAIL_OUTBOX_DIR=<folder> and UNSUBSCRIBES_FILE=<file in an existing folder>, then bun run start.
- Tests: bun test --parallel=3 (14 known failures need Postgres). The 200 ms parse test (src/scan/parse.test.ts) measures CPU time, so a busy PC does not fail it.
