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

## Shared tablet (kiosk) mode

Open the interview with `?kiosk=1` (for example `/interview/?pack=site&kiosk=1`) on a shared device. Kiosk mode wipes the saved answers after 2 minutes without any tap, key press or scroll, and shows a Next customer button. Without `?kiosk=1` nothing is wiped: answers stay in this browser until the person uses Start over.
