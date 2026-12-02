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
- Limits: 11 pages (home plus 10 same-site links), 1 MiB per page (reading stops at the cap, page marked truncated), 3 redirects, 8 s per request, 20 s total, http and https only, ports 80 and 443 only, no URL credentials, user agent HoodwinkSiteScan/0.1, robots.txt honored for extra pages.
- Parse guard: pages are read with a streaming tokenizer (htmlparser2), not a tree builder. The parser keeps its own stack of open elements; the scan mirrors it from the parser's own open and close events (no second opinion that could differ) and cuts the page when more than 400 elements are open at once (MAX_DEPTH in src/scan/parse.ts). Depth is the only cost that grows faster than the input, so a 1 MiB page of nesting tricks (div-span-closer chains, stray closers, long li, p, td chains, tag floods) parses in under 200 ms in the tests. Replaced an earlier pre-scan guard that could be bypassed (stray closers, uncounted li and p, a different pop rule than the real parser).
- Other parse guards: email search walks out from each at-sign with fixed limits (no whole-text regex), inline styles over 2000 characters count as hidden, text collected per element is capped.
- DNS rebinding is closed: each hop resolves the name once (src/scan/safety.ts resolveSafe), checks every returned address, and connects with node:http or node:https to the first checked address through a lookup that returns only that address. The Host header and the TLS server name stay the original name, so certificates are checked against it (tested over https with a local test certificate in src/scan/fixtures, test-only key). Redirect hops and extra pages repeat the same steps. Compressed bodies (gzip, deflate, br) are decoded with the byte cap applied to decoded bytes.
