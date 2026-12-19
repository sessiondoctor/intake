# SessionDoctor intake

The SessionDoctor interview service. A short guided interview in the browser (React, built with Vite) and a small Bun server that serves it, accepts submissions, and scans a public website the visitor names. Part of SessionDoctor: https://sessiondoctor.com

## Run

Requires Bun. Node and npm are not used.

```
bun install
bun run build
bun run start
```

Tests and type check:

```
bun test
bun x tsc --noEmit
```

Some tests need a running PostgreSQL and a control plane checkout; they skip when those are missing.

## Environment

Set by name; values are never committed. See `.env.example` and `deploy/intake.env.example`.

- PORT
- DATA_DIR
- STATIC_DIR
- ALLOWED_HOSTS
- ORIGIN_SCHEME
- TRUST_PROXY
- SCAN_ALLOW_LOOPBACK (local testing only; leave unset in production)
- SESSIONDOCTOR_API_URL
- SESSIONDOCTOR_SERVICE_KEY_FILE
- VITE_BASE, VITE_CONTACT_EMAIL, VITE_CALL_URL, VITE_PACK (build time)

## Docs

- [deploy/README.md](deploy/README.md): server setup, release, egress filter
- [do-it-again.md](do-it-again.md): how this repository was built and run
- [PACKS.md](PACKS.md): interview packs
- [SECURITY.md](SECURITY.md): reporting a vulnerability

## License

PolyForm Shield 1.0.0. Use it freely, including in a business. Do not use it to build a product that competes with SessionDoctor. See [LICENSE](LICENSE).

## Skipped and conditional questions

Every question except business_name has a "Skip, this does not apply" button. A skipped question gives no rule and no default; the owner can undo it with "Answer it instead". A blank question that is shown still uses its default (for example 10 percent).

A question can carry `showIf` in its pack: `{ question, includes }` for a multi answer or `{ question, equals }` for a single one. Today the price percent question in the restaurant, site and shop packs shows only when Prices was picked in weekly_tasks. Hidden questions behave as skipped, but their answers stay in this browser so a changed mind brings them back. The counter, Back and Next, the review screen and Continue all use the same list of visible questions.

The rules a question feeds are listed in src/packs/rulemap.ts (a test checks it against the packs). Saved progress is `{ answers, step, skipped }`; the older shape without `skipped` loads as it was. The review screen lists skipped questions. Design: [docs/skip-and-conditional-design.md](docs/skip-and-conditional-design.md).

## Shared tablet (kiosk) mode

Open the interview with `?kiosk=1` (for example `/interview/?pack=site&kiosk=1`) on a shared device. Kiosk mode wipes the saved answers after 2 minutes without any tap, key press or scroll, and shows a Next customer button. Without `?kiosk=1` nothing is wiped: answers stay in this browser until the person uses Start over.
