# Site Shaman step 1: audit checks (do it again)

Branch `site-shaman`, worktree `../sessiondoctor-intake-wt-shaman`. Plan: `crm/docs/superpowers/plans/plan-site-shaman.md`.

## What was built
- `src/audit/` pure module. `auditSite(input)` returns `{ site, takenAt, findings, notChecked }`. No fetching, no clock; `takenAt` is passed in.
- `types.ts` input and output types. `copy.ts` owner sentences per finding id and status, plus the `notChecked` list. `finding.ts` builders (a pass without evidence throws). `files.ts` file checks (robots, AI crawlers, sitemap, llms.txt, ard.json, ard pointer, MCP card). `page.ts` home page checks. `index.ts` ties them together.
- `src/scan/parse.ts` `parsePage` gained fields: text, headingLevels, metas, canonical, jsonLd, images, scripts, telLinks, mailLinks. `src/scan/robots.ts` gained `robotsCoverage`.
- Fixtures in `src/audit/fixtures/`.

## Rules
- null input means could not fetch: could-not-check. A 404 or 410 file: fail. A web page answering for a text file: fail. Other statuses: could-not-check.
- A home page of under 200 text characters with scripts present is a shell: fact checks and contact route are could-not-check.

## Run tests
- `bun test src/audit src/scan`
- `bun test src/audit --coverage`
- whole suite: `bun test` (14 failures need Postgres via TEST_DATABASE_URL; they are not from this change)
