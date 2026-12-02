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
