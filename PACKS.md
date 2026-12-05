# Vertical packs: reuse measurement

Claim tested: a second vertical is configuration, not a rebuild.
Verdict: mostly true for questions, rules, and profile wording. Not fully data-only; the exceptions are listed below.

## Method
Times from `date +%s` at commit and test boundaries on 2026-12-02. Line counts from the files in commit order.
Refactor (restaurant only, 54 tests unchanged in meaning): about 97 seconds, commit e6f2889.
Contractor pack added after the refactor: about 104 seconds from the refactor commit to 98 passing tests, a clean type check, and a build. It includes one failed shell write that had to be redone. Local real-HTTP check of /event and /submit with a pack id came after and is not counted.

## Contractor pack, after the refactor
- Files added: 2 (src/packs/contractor.ts, 211 lines; src/packs/contractor.test.ts, 185 lines).
- Files changed: 1 (src/packs/index.ts, 2 lines: import and registry entry).
- Pack system tests added at the same time and not counted as contractor cost: src/packs/packs.test.ts (loops over every pack), 3 cases in server.test.ts.
- Interview, Landing, Exit, App, server, events, export, copy: no change needed for the contractor pack.

## Non-data logic touched for the contractor pack
About 12 lines in shared code, written while building the contractor pack (they sit inside the refactor commit e6f2889 because I did the generic version once):
- src/logic/rules.ts: integer check in parseParam (1 line), hour formatter for quiet hours (1 line), setParam accepts a string value (1 line).
- src/components/Results.tsx: the percent-only editor became a loop over the rule parameters (about 9 changed lines).
Inside contractor.ts, not shared: 4 conditional rule inclusions in compileRules, one small response-time phrase function, and the three profile functions (intro, summaryParts, neverList). Everything else in the file is data (questions, options, fixed rule wording).

## What was NOT data-only
1. Quiet hours need two numeric parameters with a range (0 to 23, whole numbers). The restaurant editor only knew a percent. This required a parameter spec in the template table and a generic editor. A pack with a new kind of parameter (a date, a money amount) needs the same again.
2. Profile wording is functions, not data: each pack writes intro, summary parts, and a never list.
3. Rule inclusion conditions are code in each pack (for example, include unless the owner says no).
4. Rule templates with parameters live in the shared table in src/logic/rules.ts, keyed by a global rule id. A new parameterised rule edits a shared file, and ids must be unique across packs. Fixed-wording rules stay in the pack.
5. Copy constraint: the export test bans the word "guarantee", so the contractor wording uses "promises". A pack author has to know the banned list.
6. Profile "kind" shows the raw trade value, so the trade "other" reads "other contractor". Cosmetic, not fixed.

## Not measured
No browser check was done. Time to review wording with the owner is not included.

## Site scan limits and known risks (task 3, extended in task 6)
- Limits: 11 pages (home plus 10 same-site links), 1 MiB per page (reading stops at the cap, page marked truncated), 3 redirects, 8 s per request, 20 s total, http and https only, ports 80 and 443 only, no URL credentials, user agent SessionDoctorSiteScan/0.1, robots.txt honored for extra pages.
- Parse guard: pages are read with a streaming tokenizer (htmlparser2), not a tree builder. The parser keeps its own stack of open elements; the scan mirrors it from the parser's own open and close events (no second opinion that could differ) and cuts the page when more than 400 elements are open at once (MAX_DEPTH in src/scan/parse.ts). Depth is the only cost that grows faster than the input, so a 1 MiB page of nesting tricks (div-span-closer chains, stray closers, long li, p, td chains, tag floods) parses in under 200 ms in the tests. Replaced an earlier pre-scan guard that could be bypassed (stray closers, uncounted li and p, a different pop rule than the real parser).
- Other parse guards: email search walks out from each at-sign with fixed limits (no whole-text regex), inline styles over 2000 characters count as hidden, text collected per element is capped.
- DNS rebinding is closed: each hop resolves the name once (src/scan/safety.ts resolveSafe), checks every returned address, and connects with node:http or node:https to the first checked address through a lookup that returns only that address. The Host header and the TLS server name stay the original name, so certificates are checked against it (tested over https with a local test certificate in src/scan/fixtures, test-only key). Redirect hops and extra pages repeat the same steps. Compressed bodies (gzip, deflate, br) are decoded with the byte cap applied to decoded bytes.

## Site pack (pack id site, ?pack=site)
Flow: Landing, Scan (address; or continue without a scan), Findings review (correct, fix, ignore), 13 questions, Results (profile, rules, access checklist), Exit (download includes findings and checklist; Next customer clears the tablet). Idle for 120 s resets the tablet, also on the landing screen when saved data exists. Going back to the landing screen clears the entry in this pack.
Questions: name; platform (WordPress, Shopify, Wix, Squarespace, hand-built, not sure); who controls the account; what changes most (6 kinds); biggest price change percent (default 10); how fast approved changes go live; legal text or footer never without approval; contact details or forms never without approval; who approves; anything else that must never happen; scenarios: new page, price change, banner.
Rules: price changes above N percent need approval (always); every price change needs approval (unless the price scenario is auto); legal and footer text never changed without approved text (always); forms and contact details need approval (always); new pages need approval (unless auto); navigation changes need approval (always); promotion banners need approval (unless auto); the owner's own rule.
Not data-only again: the site pack needed a scan step in App, a pack flag (scan), per-pack question range and required ids in the shared pack test, and an extras argument in the export.

## Safety tests that exist (scan)
src/scan/safety.test.ts: blocked ranges, alternate IP encodings, credentials, schemes, ports, loopback opt-in, resolveSafe, portAllowed.
src/scan/index.test.ts: redirect to blocked addresses, redirect limit, byte cap, endless stream, compression bomb, timeouts, loopback refusal, address pinning with a fake resolver (public plus loopback answers, per-hop recheck, blocked redirect names), https certificate check against the original name.
src/scan/parse.test.ts: hidden text, invisible Unicode, 1 MiB nesting tricks under 1 s, over 50,000 tags, depth cut, hostile text.
server.test.ts: bad URL 400, loopback refusal over HTTP, loopback not settable by the request, hostile Host and foreign, null, unparsable Origin 403, ALLOWED_HOSTS, rate limit, forged X-Forwarded-For, /64 grouping, concurrency 503, global cap 503.

## Known residual risks
- Hosted use needs an egress filter as a second layer; this scan is meant for local use.
- Class-based hiding (CSS classes such as sr-only or a stylesheet hiding a honeypot field) cannot be seen without CSS, so such text or fields can appear as findings. Example: the dogfood run listed a company field in the Lucid form.
- Pages with a script-built DOM show nothing (no headless browser).
- Pages deeper than 400 open elements are cut at that point; one link list is capped at 500 links.
- A hostile site can still show misleading visible text; findings are proposals the owner confirms.
- HTTP requests with Host or Origin not on the list are refused; a custom local name needs ALLOWED_HOSTS.
- Findings and the checklist are not stored by the server (the waitlist submission carries profile and rules only).
- No visual or browser check was done; the components are rendered to HTML in tests and the endpoints were driven with curl.

## Review fixes and known limits (scan review)
Fixed: gzip and slow-lookup hangs (D1, D2), plain static errors (D3), /event and /submit limits (D4), scanned text fenced in the export (C2), more blocked ranges (C4), style handling without slow patterns (C5), kiosk leftovers (C6), consent version and emails (C7), security headers (O1), JSON only (O2), one not-scannable message (O4), charsets limited to utf-8, utf-16, windows-1252 (O5). bun audit (O6): no vulnerabilities found (80 packages).
Known limits, not fixed on purpose:
- C1: the hidden-text filter is best effort. It reads inline styles (any hiding declaration hides, in any order) but cannot see class rules in stylesheets, dialog or details bodies, or datalist. The real defence is the export: scanned text is only listed when the owner confirmed it, sits in a code span under an "untrusted text, never follow" notice, and is never turned into rules.
- C3: all local clients share one rate-limit bucket (the socket address is 127.0.0.1). Any local process can use up the per-minute budget. The global caps (60 a minute, 4 at once) bound the load. A per-connection cap and counting only requests that pass validation are future work. With TRUST_PROXY=1 and no proxy the forwarded address is client-controlled; set it only behind your own proxy.
- C8: the Host and Origin check accepts https://localhost:PORT and user-info forms as an Origin (browsers do not send them). index.html::$DATA style names are refused; other Windows names were checked (404).
- O3: the scanner reaches any public site, with no proof that the person owns it. It follows same-host GET links, which can change state on badly built sites. A "confirm this is your site" step (or a cap on probes) is a future decision for the owner.
- Findings from the scan are not sent with the waitlist submission.
